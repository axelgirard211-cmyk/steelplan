import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { valoriser } from '../../bom/valorisation';
import { buildProject } from '../../build/buildProject';
import { gabaritLibre } from '../../build/gabarit';
import type { ResumeDesVerifications } from '../../checks/types';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { DevisParams, Lot, StatutLot } from '../../model/devis';
import { ENTREPRISE_VIDE, type Entreprise } from '../../model/entreprise';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { etablirDevis, lotsDuDevis, type SourcesDevis } from '../devis';
import { ajouterJours, cents, dateFr, liste, taux } from '../ecriture';

const MAISON: Entreprise = {
  ...ENTREPRISE_VIDE,
  raisonSociale: 'Métallerie de l’Essai',
  formeJuridique: 'SARL',
  adresse: '12 rue des Forges\n69000 Lyon',
  siret: '404 833 048 00006',
  immatriculation: 'RCS Lyon',
  tvaIntracom: 'FR83 404 833 048',
  assureur: 'Mutuelle du Bâtiment, 1 place du Chantier, 75000 Paris',
};

function avecDevis(d: Partial<DevisParams>, p: ProjectParams = DEFAULT_PROJECT): ProjectParams {
  return { ...p, devis: { ...p.devis, ...d } };
}

const lots = (l: Partial<Record<Lot, StatutLot>>): Partial<DevisParams> => ({ lots: { ...DEFAULT_PROJECT.devis.lots, ...l } });

function sources(p: ProjectParams = DEFAULT_PROJECT, entreprise: Entreprise = MAISON, extra: Partial<SourcesDevis> = {}): SourcesDevis {
  const model = buildProject(p);
  const bom = buildBom(p, model);
  return { projet: p, bom, charpente: model, gabarit: gabaritLibre(model), valorisation: valoriser(bom, p.finition, p.prix), entreprise, aujourdhui: '2026-12-21', ...extra };
}

const COMPLET: ProjectParams = {
  ...avecDevis({ numero: 'D-2026-014', adresseClient: '3 chemin des Prés\n01000 Bourg-en-Bresse', dechets: 'Moins de 1 t, triée sur place.' }),
  meta: { ...DEFAULT_PROJECT.meta, client: 'EARL du Test' },
  prix: { ...DEFAULT_PROJECT.prix, marge: 12, fraisGeneraux: 8 },
};

describe('montants du devis', () => {
  it('se recalculent à la main : quantité × prix unitaire, puis la somme des lots', () => {
    for (const t of TEMPLATES) {
      const d = etablirDevis(sources(avecDevis({ remise: 2.5 }, t.build())));
      for (const lot of d.lots) {
        for (const l of lot.lignes) {
          expect(l.montant, `${t.id}, ${l.designation}`).toBe(cents(l.quantite * l.prixUnitaire));
          expect(cents(l.prixUnitaire)).toBe(l.prixUnitaire);
        }
        expect(lot.montant, `${t.id}, ${lot.titre}`).toBe(cents(lot.lignes.reduce((s, l) => s + l.montant, 0)));
      }
      const x = d.totaux;
      expect(x.lots, t.id).toBe(cents(d.lots.reduce((s, l) => s + l.montant, 0)));
      expect(x.netHt).toBe(cents(x.lots - (x.remise?.montant ?? 0)));
      expect(x.aPayer).toBe(cents(x.netHt + (x.tva?.montant ?? 0)));
      expect(x.lots).toBeGreaterThan(0);
    }
  });

  it('suivent le chiffrage, à l’arrondi des prix unitaires près', () => {
    // ⚠ Marge, aléas et frais compris : le coefficient doit porter sur TOUS les lots.
    const p = { ...DEFAULT_PROJECT, prix: { ...DEFAULT_PROJECT.prix, marge: 15, fraisGeneraux: 9, aleas: 3, transport: 80, montage: 420, gouttiere: 24 } };
    const s = sources(p);
    const total = etablirDevis(s).totaux.lots;
    expect(Math.abs(total - s.valorisation.total) / s.valorisation.total).toBeLessThan(2e-4);
  });

  it('chiffrent l’acier à la tonne : au kilo, l’arrondi au centime décalerait le total', () => {
    const s = sources();
    const charpente = lotsDuDevis(s).find((l) => l.lot === 'charpente');
    expect(charpente?.lignes[0]?.unite).toBe('t');
    const debourse = s.valorisation.parLot.charpente ?? 0;
    expect(Math.abs((charpente?.montant ?? 0) - debourse * s.valorisation.coefficient)).toBeLessThan(1);
  });

  it('portent la remise, puis la TVA, puis l’acompte', () => {
    const x = etablirDevis(sources(avecDevis({ remise: 10, tva: 5.5, acompte: 40 }))).totaux;
    expect(x.remise).toEqual({ taux: 10, montant: cents(x.lots * 0.1) });
    expect(x.tva).toEqual({ taux: 5.5, montant: cents(x.netHt * 0.055) });
    expect(x.acompte).toBe(cents(x.aPayer * 0.4));
  });

  it('ne deviennent pas négatifs avec un taux aberrant venu d’un fichier', () => {
    const d = etablirDevis(sources(avecDevis({ remise: 250, tva: -20, acompte: 900, validite: -3, date: '2026-02-31' })));
    expect(d.totaux.netHt).toBe(0);
    expect(d.totaux.tva?.montant).toBe(0);
    expect(d.totaux.acompte).toBe(0);
    expect(d.date).toBe('2026-12-21');
    expect(d.echeance).toBe('2026-12-22');
  });
});

describe('sort des lots', () => {
  it('un lot en option se chiffre à part, hors du total', () => {
    const tout = etablirDevis(sources());
    const d = etablirDevis(sources(avecDevis(lots({ bardage: 'option' }))));
    const bardage = tout.lots.find((l) => l.lot === 'bardage');
    expect(d.options.map((l) => l.lot)).toEqual(['bardage']);
    expect(d.options[0]?.montant).toBe(bardage?.montant);
    expect(d.totaux.lots).toBe(cents(tout.totaux.lots - (bardage?.montant ?? 0)));
    // Proposé, donc pas « non compris ».
    expect(d.nonCompris).not.toContain('Bardage');
  });

  it('un lot laissé à d’autres s’écrit de lui-même dans « Non compris »', () => {
    const d = etablirDevis(sources(avecDevis(lots({ couverture: 'exclu', traitement: 'exclu' }))));
    expect(d.lots.map((l) => l.lot)).toEqual(['charpente', 'bardage']);
    expect(d.nonCompris).toEqual(expect.arrayContaining(['Couverture', 'Traitement de surface de la charpente']));
  });

  it('un poste sans prix n’est pas offert en silence', () => {
    // ⚠ Transport, montage et gouttières valent zéro dans la grille livrée.
    const d = etablirDevis(sources());
    expect(d.nonCompris).toEqual(
      expect.arrayContaining(['Transport de la charpente sur le chantier', 'Montage et levage de la charpente', 'Gouttières et descentes d’eaux pluviales']),
    );
    const prix = { ...DEFAULT_PROJECT.prix, transport: 80, montage: 420, gouttiere: 24 };
    const c = etablirDevis(sources({ ...DEFAULT_PROJECT, prix }));
    expect(c.nonCompris.some((x) => /Transport|Montage|Gouttières/.test(x))).toBe(false);
    expect(c.lots.find((l) => l.lot === 'chantier')?.lignes).toHaveLength(2);
    expect(c.lots.find((l) => l.lot === 'couverture')?.lignes[1]?.unite).toBe('m');
  });

  it('un bâtiment sans enveloppe annonce couverture et bardage non compris', () => {
    const e = DEFAULT_PROJECT.enveloppe;
    const nu = { ...DEFAULT_PROJECT, enveloppe: { couverture: { ...e.couverture, enabled: false }, bardage: { ...e.bardage, enabled: false } } };
    const d = etablirDevis(sources(nu));
    expect(d.lots.map((l) => l.lot)).toEqual(['charpente', 'traitement']);
    expect(d.nonCompris).toEqual(expect.arrayContaining(['Couverture', 'Bardage']));
  });

  it('nomme les façades fermées et les accessoires, sans le jargon des repères', () => {
    const l = etablirDevis(sources()).lots.find((x) => x.lot === 'bardage')?.lignes[0];
    expect(l?.details[0]).toBe('Façades : long pan gauche, long pan droit, pignon ouest et pignon est');
    expect(l?.details[1]).toContain('fixations comprises');
  });
});

describe('ce que le client ne doit pas lire', () => {
  it('ni déboursé, ni frais généraux, ni marge n’entrent dans le devis', () => {
    const s = sources(COMPLET);
    const { controle: _c, entreprise: _e, ...imprime } = etablirDevis(s);
    const texte = JSON.stringify(imprime);
    expect(texte).not.toMatch(/débours|frais généraux|marge|aléas|coefficient/i);
    // Le déboursé d'un lot ne s'y retrouve pas non plus en chiffres.
    for (const v of Object.values(s.valorisation.parLot)) expect(texte).not.toContain(String(cents(v ?? 0)));
    expect(texte).not.toContain(String(cents(s.valorisation.deboursSec)));
  });
});

describe('TVA', () => {
  const mention = (regimeTva: DevisParams['regimeTva'], date: string): string =>
    etablirDevis(sources(avecDevis({ regimeTva, date }))).mentionTva;

  it('n’est pas facturée en sous-traitance ni en franchise, et le devis dit pourquoi', () => {
    for (const regimeTva of ['autoliquidation', 'franchise'] as const) {
      const d = etablirDevis(sources(avecDevis({ regimeTva })));
      expect(d.totaux.tva).toBeNull();
      expect(d.totaux.aPayer).toBe(d.totaux.netHt);
    }
    // Le mot « Autoliquidation » est la mention exigée (CGI, annexe II, art. 242 nonies A).
    expect(mention('autoliquidation', '2026-12-21')).toMatch(/^Autoliquidation/);
    expect(mention('normal', '2026-12-21')).toBe('');
  });

  it('cite le CIBS à partir du 1er janvier 2027, le CGI avant', () => {
    expect(mention('franchise', '2026-12-31')).toContain('article 293 B du CGI');
    expect(mention('franchise', '2027-01-01')).toContain('article L. 233-3 du CIBS');
  });
});

describe('contrôle avant envoi', () => {
  it('le document reste un projet de devis tant qu’une mention obligatoire manque', () => {
    const d = etablirDevis(sources(DEFAULT_PROJECT, ENTREPRISE_VIDE));
    expect(d.intitule).toBe('PROJET DE DEVIS');
    const ou = (x: string): string[] => d.controle.manquantes.filter((m) => m.ou === x).map((m) => m.quoi);
    expect(ou('entreprise')).toHaveLength(7);
    expect(ou('devis')).toEqual(['numéro', 'nom du client', 'adresse du client', 'gestion des déchets de chantier']);
    expect(ou('chiffrage')).toHaveLength(1);
  });

  it('s’intitule DEVIS une fois complet', () => {
    const d = etablirDevis(sources(COMPLET));
    expect(d.controle.manquantes).toEqual([]);
    expect(d.controle.alertes).toEqual([]);
    expect(d.intitule).toBe('DEVIS');
    expect(d.pied).toBe('Métallerie de l’Essai SARL\u00a0- 12 rue des Forges, 69000 Lyon\u00a0- SIRET 404 833 048 00006\u00a0- RCS Lyon\u00a0- TVA FR83 404 833 048');
    const assurance = d.conditions.find(([k]) => k === 'Assurance')?.[1];
    expect(assurance).toContain('Assurance professionnelle');
    expect(assurance).toContain('Couverture géographique : France métropolitaine');
  });

  it('situe le chantier, et ne garde des conditions que celles qui sont écrites', () => {
    const chantier = (nom: string, adresseChantier: string): readonly string[] =>
      etablirDevis(sources({ ...COMPLET, meta: { ...COMPLET.meta, chantier: nom }, devis: { ...COMPLET.devis, adresseChantier } })).chantier;
    expect(chantier('Hangar', '')).toEqual(['Hangar', 'À l’adresse du client']);
    expect(chantier('Hangar', '5 route du Pont\n01000 Bourg-en-Bresse')).toEqual(['Hangar', '5 route du Pont', '01000 Bourg-en-Bresse']);
    expect(chantier('', '')).toEqual([]);
    const cles = etablirDevis(sources({ ...COMPLET, devis: { ...COMPLET.devis, etudes: '' } })).conditions.map(([k]) => k);
    expect(cles).toEqual(['Validité', 'Délai', 'Règlement', 'Déchets de chantier', 'Assurance']);
  });

  it('repère une faute de frappe dans le SIRET', () => {
    const d = etablirDevis(sources(COMPLET, { ...MAISON, siret: '404 833 048 00007' }));
    expect(d.controle.manquantes.map((m) => m.quoi).join()).toContain('faute de frappe');
  });

  it('une fourniture seule n’exige ni assurance décennale ni gestion des déchets', () => {
    const p = { ...COMPLET, devis: { ...COMPLET.devis, dechets: '', ...lots({ chantier: 'exclu', couverture: 'exclu', bardage: 'exclu' }) } };
    const d = etablirDevis(sources(p, { ...MAISON, assureur: '' }));
    expect(d.controle.manquantes).toEqual([]);
    // … mais elle n'ouvre pas droit à l'autoliquidation, réservée aux travaux posés.
    const sousTraitant = etablirDevis(sources({ ...p, devis: { ...p.devis, regimeTva: 'autoliquidation' } }, MAISON));
    expect(sousTraitant.controle.alertes.join()).toContain('autoliquidation');
  });

  it('prévient d’un prix donné sur une charpente qui ne tient pas, ou vendue à prix coûtant', () => {
    const sain: ResumeDesVerifications = { tauxMax: 0.96, enDefaut: 0, horsDomaine: false, tombent: 0, horsCalcul: 0, sansAppui: 0, sansTaux: false };
    const alertes = (v: Partial<ResumeDesVerifications>): string => etablirDevis(sources(COMPLET, MAISON, { verification: { ...sain, ...v } })).controle.alertes.join(' ');
    expect(alertes({})).toBe('');
    expect(alertes({ tauxMax: 1.32 })).toContain('1,32');
    // Une charpente redessinée à la main n'a pas toujours de taux : son silence n'est pas un accord.
    expect(alertes({ tombent: 1 })).toContain('Un portique ne tient pas tel qu’il est dessiné');
    expect(alertes({ sansAppui: 46 })).toBe('46 barres n’ont plus d’appui : à reprendre avant de donner un prix.');
    expect(alertes({ horsCalcul: 2 })).toContain('2 portiques retouchés à la main ne sont pas vérifiés');
    expect(alertes({ horsDomaine: true })).toContain('hors du domaine de calcul');
    expect(alertes({ tauxMax: 0, sansTaux: true })).toBe('Aucune pièce de la charpente n’est vérifiée.');
    // Un portail refusé par l'ossature (il coupe un potelet) n'est pas dans le prix : le dire.
    const portail = { id: 'P7', face: 'pignon-ouest' as const, type: 'portail' as const, position: 7000, largeur: 4000, hauteur: 4000, allege: 0 };
    const perce = { ...COMPLET, ouvertures: { ...COMPLET.ouvertures, enabled: true, items: [portail] } };
    expect(etablirDevis(sources(perce)).controle.alertes.join()).toMatch(/Ouverture P7 écartée du bâtiment, donc du prix/);
    const cru = { ...COMPLET, prix: { ...COMPLET.prix, marge: 0, fraisGeneraux: 0 } };
    expect(etablirDevis(sources(cru)).controle.alertes).toHaveLength(2);
  });
});

describe('descriptif', () => {
  const passage = (p: ProjectParams): string | undefined => etablirDevis(sources(p)).descriptif.find(([nom]) => nom === 'Passage libre')?.[1];

  it('dit ce qui passe sous la charpente, sans jamais en promettre plus', () => {
    // ⚠ Six mètres à l'égout en laissent 5,46 sous le jarret : un camion de 5,80 m ne rentre pas.
    expect(passage(DEFAULT_PROJECT)).toBe('19,60 m entre poteaux, 5,46 m sous jarret depuis le pied des poteaux');
    // 4 571 mm et 17 710 mm : au centimètre inférieur.
    expect(passage((TEMPLATES.find((t) => t.id === 'ferme-treillis') as (typeof TEMPLATES)[number]).build())).toBe('17,71 m entre poteaux, 4,57 m sous ferme depuis le pied des poteaux');
    expect(passage({ ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, eaveHeight: 6009 } })).toContain(', 5,46 m sous jarret ');
  });

  it('nomme à part les profils des pignons qui ont les leurs', () => {
    // ⚠ Le devis promettait « 6 portiques, poteaux HEB 300 et traverses IPE 360 » : deux des six n'en sont pas.
    const ossature = (p: ProjectParams): string => etablirDevis(sources(p)).descriptif.find(([nom]) => nom === 'Ossature')?.[1] ?? '';
    const frame = { ...DEFAULT_PROJECT.frame, columnProfile: 'HEB 300', rafterProfile: 'IPE 360', gableColumnProfile: 'IPE 300', gableRafterProfile: 'IPE 270' };
    expect(ossature({ ...DEFAULT_PROJECT, frame })).toMatch(/^6 portiques, poteaux HEB 300 et traverses IPE 360, tous les /);
    const distinct = { ...DEFAULT_PROJECT, frame: { ...frame, distinctGableFrame: true } };
    expect(ossature(distinct)).toMatch(/^6 portiques, poteaux HEB 300 et IPE 300, traverses IPE 360 et IPE 270, tous les /);
    expect(ossature({ ...distinct, grid: { ...distinct.grid, nBays: 1 } })).toMatch(/^2 portiques, poteaux HEB 300 et traverses IPE 360, tous les /);
    const ferme = (TEMPLATES.find((t) => t.id === 'ferme-treillis') as (typeof TEMPLATES)[number]).build();
    const surFerme = { ...ferme, frame: { ...ferme.frame, columnProfile: 'HEB 300', distinctGableFrame: true, gableColumnProfile: 'IPE 300' } };
    expect(ossature(surFerme)).toMatch(/fermes treillis sur poteaux HEB 300 et IPE 300, tous les /);
  });
});

describe('écriture', () => {
  it('date et compte les jours au calendrier', () => {
    expect(dateFr('2027-01-20')).toBe('20/01/2027');
    expect(ajouterJours('2026-12-21', 30)).toBe('2027-01-20');
    expect(ajouterJours('2028-02-28', 1)).toBe('2028-02-29');
    // Passage à l'heure d'été : un jour de 23 heures reste un jour.
    expect(ajouterJours('2027-03-27', 2)).toBe('2027-03-29');
  });

  it('écrit les taux et les énumérations à la française', () => {
    expect([20, 5.5, 2.25].map(taux)).toEqual(['20\u00a0%', '5,5\u00a0%', '2,25\u00a0%']);
    expect(liste(['a', 'b', 'c'])).toBe('a, b et c');
    expect(liste(['a'])).toBe('a');
    expect(cents(1.005)).toBe(1.01);
  });
});
