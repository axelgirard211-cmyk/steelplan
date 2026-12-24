import type { Bom } from '../bom/index';
import { POSTES, type Valorisation } from '../bom/valorisation';
import type { GabaritLibre } from '../build/gabarit';
import type { StructuralModel } from '../build/types';
import type { ResumeDesVerifications } from '../checks/types';
import { LOTS, type DevisParams, type Lot } from '../model/devis';
import { siretLisible, type Entreprise } from '../model/entreprise';
import { designationFinition, teinteFinition } from '../model/finition';
import { buildingLength } from '../model/grid';
import type { TypeOuverture } from '../model/ouvertures';
import type { ProjectParams } from '../model/project';
import { dateLisible } from '../model/validationChiffrage';
import { ajouterJours, argent, cents, dateFr, entier, liste, metres, taux } from './ecriture';
import { controlerDevis, type ControleDevis } from './controle';
import { descriptif } from './descriptif';

/**
 * LE DEVIS CLIENT, avant toute mise en page.
 *
 * Il se compose à partir du chiffrage, sans rien recalculer du bâtiment, et suit
 * trois règles :
 *
 * ⚠ Le déboursé sec, les frais généraux, les aléas et la marge n'y entrent
 * JAMAIS. Chaque lot est au prix de vente : son déboursé multiplié par le
 * coefficient du chiffrage.
 *
 * ⚠ Les montants imprimés sont cohérents ENTRE EUX. Un client refait la
 * multiplication : quantité × prix unitaire donne le montant de la ligne, au
 * centime, et la somme des lignes donne le total. Les arrondis se font donc ici,
 * une fois, et non à l'affichage. C'est pour cela que la charpente se chiffre à
 * la TONNE : un prix au kilo arrondi au centime décalerait 30 t de 150 €.
 *
 * ⚠ Ce qui n'est pas chiffré est écrit « non compris ». Un transport resté à
 * zéro dans la grille serait sinon offert au client, par un silence.
 */

export interface LigneDevis {
  readonly designation: string;
  readonly details: readonly string[];
  readonly quantite: number;
  /** Décimales de la quantité imprimée. */
  readonly decimales: number;
  readonly unite: string;
  readonly prixUnitaire: number;
  readonly montant: number;
}

export interface LotDuDevis {
  readonly lot: Lot;
  readonly titre: string;
  readonly lignes: readonly LigneDevis[];
  readonly montant: number;
}

export interface TotauxDevis {
  readonly lots: number;
  readonly remise: { readonly taux: number; readonly montant: number } | null;
  readonly netHt: number;
  /** `null` : l'entreprise ne facture pas de TVA, et `mentionTva` dit pourquoi. */
  readonly tva: { readonly taux: number; readonly montant: number } | null;
  readonly aPayer: number;
  readonly acompte: number;
}

export interface Devis {
  /** « DEVIS », ou « PROJET DE DEVIS » tant qu'une mention obligatoire manque. */
  readonly intitule: string;
  readonly numero: string;
  readonly date: string;
  readonly echeance: string;
  readonly entreprise: Entreprise;
  readonly client: readonly string[];
  readonly chantier: readonly string[];
  readonly objet: string;
  readonly descriptif: readonly (readonly [string, string])[];
  readonly prixUnitaires: boolean;
  readonly lots: readonly LotDuDevis[];
  readonly options: readonly LotDuDevis[];
  readonly totaux: TotauxDevis;
  readonly mentionTva: string;
  readonly nonCompris: readonly string[];
  readonly precisions: readonly string[];
  readonly conditions: readonly (readonly [string, string])[];
  /** Identité légale, répétée au pied de chaque page. */
  readonly pied: string;
  readonly controle: ControleDevis;
}

export interface SourcesDevis {
  readonly projet: ProjectParams;
  readonly bom: Bom;
  /** La charpente chiffrée, sur ses files, et le passage qu'elle laisse. */
  readonly charpente: StructuralModel;
  readonly gabarit: GabaritLibre;
  readonly valorisation: Valorisation;
  readonly entreprise: Entreprise;
  /** Jour d'émission si le devis n'en porte pas (AAAA-MM-JJ). */
  readonly aujourdhui: string;
  /** Ce que dit la vérification de cette charpente, si elle est connue. */
  readonly verification?: ResumeDesVerifications;
}

export function etablirDevis(sources: SourcesDevis): Devis {
  const { entreprise } = sources;
  const p: ProjectParams = { ...sources.projet, devis: devisSain(sources.projet.devis, sources.aujourdhui) };
  const s: SourcesDevis = { ...sources, projet: p };
  const d = p.devis;
  const tous = lotsDuDevis(s);
  const lots = tous.filter((l) => d.lots[l.lot] === 'compris');
  const options = tous.filter((l) => d.lots[l.lot] === 'option');
  const totaux = totaliser(lots, d.remise, d.regimeTva === 'normal' ? d.tva : null, d.acompte);
  const { date } = d;
  const echeance = ajouterJours(date, d.validite);
  const controle = controlerDevis(s, tous);
  return {
    intitule: controle.manquantes.length === 0 ? 'DEVIS' : 'PROJET DE DEVIS',
    numero: d.numero.trim(),
    date,
    echeance,
    entreprise,
    client: [p.meta.client.trim(), ...lignesDe(d.adresseClient)].filter((x) => x !== ''),
    chantier: chantierDe(p),
    objet: d.objet.trim() || objetDuBatiment(p),
    descriptif: descriptif(p, sources.gabarit, sources.charpente),
    prixUnitaires: d.prixUnitaires,
    lots,
    options,
    totaux,
    mentionTva: mentionTva(p, date),
    nonCompris: nonCompris(s, tous),
    precisions: lignesDe(d.precisions),
    conditions: conditions(s, totaux, echeance),
    pied: identiteLegale(entreprise),
    controle,
  };
}

/**
 * ⚠ Un fichier retouché à la main peut porter n'importe quel taux. La validation
 * le signale sans bloquer : il ne doit pas pour autant sortir un total négatif.
 */
function devisSain(d: DevisParams, aujourdhui: string): DevisParams {
  const part = (v: number): number => Math.min(100, Math.max(0, v));
  return {
    ...d,
    date: dateLisible(d.date) ? d.date : aujourdhui,
    validite: Math.max(1, Math.round(d.validite)),
    remise: part(d.remise),
    tva: part(d.tva),
    acompte: part(d.acompte),
  };
}

/* ------------------------------------------------------------------ */
/* Lots                                                                */
/* ------------------------------------------------------------------ */

/** Tous les lots chiffrés, au prix de vente, quel que soit leur sort au devis. */
export function lotsDuDevis({ projet: p, bom, valorisation: v }: SourcesDevis): LotDuDevis[] {
  const debourse = (poste: string): number => v.lignes.filter((l) => l.poste === poste).reduce((t, l) => t + l.montant, 0);
  const vente = (montant: number): number => montant * v.coefficient;
  const duLot = (lot: Lot): number => v.parLot[lot] ?? 0;
  const t = bom.totals;

  const nuances = Object.entries(t.massByGrade).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map(([n]) => n);
  const enveloppe = (nature: 'couverture' | 'bardage'): LigneDevis[] => {
    const lot = bom.enveloppe.lots.find((l) => l.nature === nature);
    if (!lot) return [];
    const eaux = nature === 'couverture' ? debourse(POSTES.gouttieres) : 0;
    const faconnes = bom.enveloppe.faconnes.filter((f) => f.nature === nature).map((f) => f.designation.toLowerCase());
    const facades = bom.enveloppe.pans.filter((x) => x.nature === nature).map((x) => x.libelle.toLowerCase());
    return [
      ligne(
        `${lot.systeme.nom}, teinte ${lot.teinte}`,
        [
          ...(nature === 'bardage' ? [`Façades : ${liste(facades)}`] : []),
          // Une désignation contient déjà « et » : l'énumération s'en tient aux virgules.
          `Fourniture et pose, fixations comprises${faconnes.length > 0 ? `, avec ${faconnes.join(', ')}` : ''}`,
        ],
        lot.surfacePosee,
        1,
        'm²',
        vente(duLot(nature) - eaux),
      ),
      ...(eaux > 0
        ? [ligne(`Gouttières et ${entier(bom.enveloppe.descentes)} descentes d’eaux pluviales`, ['Fourniture et pose'], bom.enveloppe.gouttieres, 1, 'm', vente(eaux))]
        : []),
    ];
  };

  const prixDe = (type: TypeOuverture, nombreDe: number, surface: number): number =>
    type === 'porte' ? p.prix.porte * nombreDe : p.prix[type] * surface;

  const lignes: Record<Lot, LigneDevis[]> = {
    charpente: [
      ligne(
        `Charpente métallique en acier ${liste(nuances)}`,
        ['Fabrication en atelier, boulonnerie et tiges d’ancrage comprises'],
        t.massSteel / 1000,
        3,
        't',
        vente(duLot('charpente')),
      ),
    ],
    traitement: [
      ligne(
        designationFinition(p.finition).replaceAll(' — ', ', '),
        teinteFinition(p.finition) && p.finition.type === 'peinture' ? [`Teinte de finition ${teinteFinition(p.finition)}`] : [],
        t.paintM2,
        1,
        'm²',
        vente(duLot('traitement')),
      ),
    ],
    chantier: [
      ligne('Transport de la charpente sur le chantier', [], t.massTotal / 1000, 3, 't', vente(debourse(POSTES.transport))),
      ligne('Montage de la charpente, levage compris', [], t.massSteel / 1000, 3, 't', vente(debourse(POSTES.montage))),
    ],
    couverture: enveloppe('couverture'),
    bardage: enveloppe('bardage'),
    fermetures: bom.enveloppe.fermetures.map((f) =>
      ligne(`${f.designation} ${f.dimensions} mm`, ['Fourniture et pose'], f.nombre, 0, 'u', vente(prixDe(f.type, f.nombre, f.surface))),
    ),
  };

  return LOTS.flatMap(({ id, titre }): LotDuDevis[] => {
    const l = lignes[id].filter((x) => x.montant > 0);
    return l.length > 0 ? [{ lot: id, titre, lignes: l, montant: cents(l.reduce((s, x) => s + x.montant, 0)) }] : [];
  });
}

/** Quantité et prix unitaire arrondis tels qu'ils s'impriment, et le montant qu'ils donnent. */
function ligne(designation: string, details: readonly string[], brute: number, decimales: number, unite: string, prix: number): LigneDevis {
  const f = 10 ** decimales;
  const quantite = Math.round(brute * f) / f;
  if (!(quantite > 0)) return { designation, details, quantite: 1, decimales: 0, unite: 'ens', prixUnitaire: cents(prix), montant: cents(prix) };
  const prixUnitaire = cents(prix / quantite);
  return { designation, details, quantite, decimales, unite, prixUnitaire, montant: cents(quantite * prixUnitaire) };
}

function totaliser(lots: readonly LotDuDevis[], remise: number, tva: number | null, acompte: number): TotauxDevis {
  const total = cents(lots.reduce((s, l) => s + l.montant, 0));
  const rabais = remise > 0 ? cents((total * remise) / 100) : 0;
  const netHt = cents(total - rabais);
  const taxe = tva === null ? 0 : cents((netHt * tva) / 100);
  const aPayer = cents(netHt + taxe);
  return {
    lots: total,
    remise: rabais > 0 ? { taux: remise, montant: rabais } : null,
    netHt,
    tva: tva === null ? null : { taux: tva, montant: taxe },
    aPayer,
    acompte: cents((aPayer * acompte) / 100),
  };
}

/* ------------------------------------------------------------------ */
/* Textes                                                              */
/* ------------------------------------------------------------------ */

const lignesDe = (t: string): string[] => t.split('\n').map((x) => x.trim()).filter((x) => x !== '');

function chantierDe(p: ProjectParams): string[] {
  const nom = p.meta.chantier.trim();
  const adresse = lignesDe(p.devis.adresseChantier);
  if (nom === '') return adresse;
  return [nom, ...(adresse.length > 0 ? adresse : ['À l’adresse du client'])];
}

function objetDuBatiment(p: ProjectParams): string {
  const g = p.grid;
  return `Bâtiment à ossature métallique de ${metres(g.span)} × ${metres(buildingLength(g))} m`;
}

/**
 * La TVA a changé de code au 1er janvier 2027 (ordonnance n° 2025-1247, reportée
 * par l'ordonnance n° 2026-671) : la franchise en base se cite par l'article
 * L. 233-3 du CIBS, et l'ancienne référence n'est plus reconnue après le 30 juin
 * 2028. L'autoliquidation, elle, n'exige que ce mot : on ne cite aucun article.
 */
function mentionTva(p: ProjectParams, date: string): string {
  switch (p.devis.regimeTva) {
    case 'normal':
      return '';
    case 'autoliquidation':
      return 'Autoliquidation : TVA due par le preneur (sous-traitance de travaux immobiliers).';
    case 'franchise':
      return date >= '2027-01-01' ? 'TVA non applicable, article L. 233-3 du CIBS.' : 'TVA non applicable, article 293 B du CGI.';
  }
}

/** Ce que le prix ne couvre pas : d'abord ce que le modèle sait, puis ce que l'on a écrit. */
function nonCompris({ projet: p, bom, valorisation: v }: SourcesDevis, lots: readonly LotDuDevis[]): string[] {
  const out: string[] = [];
  const chiffre = (poste: string): boolean => v.lignes.some((l) => l.poste === poste);
  const propose = (lot: Lot): boolean => p.devis.lots[lot] !== 'exclu' && lots.some((l) => l.lot === lot);

  if (p.devis.lots.charpente === 'exclu') out.push('Charpente métallique');
  if (p.devis.lots.traitement === 'exclu' && p.finition.type !== 'brut') out.push('Traitement de surface de la charpente');
  const chantier = p.devis.lots.chantier !== 'exclu';
  if (!chantier || !chiffre(POSTES.transport)) out.push('Transport de la charpente sur le chantier');
  if (!chantier || !chiffre(POSTES.montage)) out.push('Montage et levage de la charpente');
  if (!propose('couverture')) out.push('Couverture');
  else if (bom.enveloppe.gouttieres === 0 || !chiffre(POSTES.gouttieres)) out.push('Gouttières et descentes d’eaux pluviales');
  if (!propose('bardage')) out.push('Bardage');
  for (const type of ['portail', 'porte', 'chassis'] as const) {
    if (!bom.enveloppe.fermetures.some((f) => f.type === type)) continue;
    if (p.devis.lots.fermetures === 'exclu' || !chiffre(POSTES[type])) out.push(`${POSTES[type]}, fourniture et pose`);
  }
  return [...out, ...lignesDe(p.devis.nonCompris)];
}

function conditions({ projet: p, entreprise: e }: SourcesDevis, t: TotauxDevis, echeance: string): [string, string][] {
  const d = p.devis;
  const ttc = t.tva === null ? '' : ' TTC';
  const reglement = [
    d.acompte > 0 ? `Acompte de ${taux(d.acompte)} à la commande, soit ${argent(t.acompte)}${ttc}.` : '',
    d.reglement.trim(),
  ].filter((x) => x !== '').join(' ');
  const assurance = e.assureur.trim()
    ? [
        `Assurance professionnelle, responsabilité civile décennale : ${e.assureur.trim()}`,
        e.police.trim() ? `, contrat n° ${e.police.trim()}` : '',
        e.zone.trim() ? `. Couverture géographique : ${e.zone.trim()}` : '',
        '.',
      ].join('')
    : '';
  return (
    [
      ['Validité', `Offre valable ${entier(d.validite)} jours, jusqu’au ${dateFr(echeance)}.`],
      ['Délai', d.delai.trim() || 'À convenir à la commande.'],
      ['Règlement', reglement],
      ['Études', lignesDe(d.etudes).join(' ')],
      ['Déchets de chantier', lignesDe(d.dechets).join(' ')],
      ['Assurance', assurance],
    ] as [string, string][]
  ).filter(([, texte]) => texte !== '');
}

function identiteLegale(e: Entreprise): string {
  const societe = [e.raisonSociale.trim(), e.formeJuridique.trim(), e.capital.trim() ? `au capital de ${e.capital.trim()}` : ''].filter((x) => x !== '').join(' ');
  return [
    societe,
    lignesDe(e.adresse).join(', '),
    e.siret.trim() ? `SIRET ${siretLisible(e.siret)}` : '',
    e.immatriculation.trim(),
    e.tvaIntracom.trim() ? `TVA ${e.tvaIntracom.trim()}` : '',
    // Le tiret reste avec ce qui le précède : il n'ouvre jamais la seconde ligne du pied.
  ].filter((x) => x !== '').join('\u00a0- ');
}
