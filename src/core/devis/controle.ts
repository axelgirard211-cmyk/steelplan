import { decimal } from '../math/nombre';
import { POSTES } from '../bom/valorisation';
import { ouverturesRefusees } from '../build/secondaire/refusDesOuvertures';
import { direSansAppui, type ResumeDesVerifications } from '../checks/types';
import { siretValide } from '../model/entreprise';
import { GRILLE_PAR_DEFAUT } from '../model/prix';
import type { LotDuDevis, SourcesDevis } from './devis';

/**
 * CONTRÔLE AVANT ENVOI.
 *
 * Deux listes, qui n'ont pas la même portée. Les mentions MANQUANTES sont celles
 * qu'un devis doit porter (code de commerce, loi du 5 juillet 1996 pour
 * l'assurance, article D. 541-45-1 du code de l'environnement pour les déchets) :
 * tant qu'il en manque une, le document s'intitule « projet de devis ». Les
 * ALERTES ne regardent que l'entreprise et ne s'impriment jamais : une marge à
 * zéro n'est pas une faute, c'est un oubli probable.
 */
export interface ControleDevis {
  readonly manquantes: readonly Manque[];
  readonly alertes: readonly string[];
}

/** Une mention absente, rangée là où on la saisit. */
export interface Manque {
  readonly ou: 'entreprise' | 'devis' | 'chiffrage';
  readonly quoi: string;
}

export function controlerDevis({ projet: p, valorisation: v, entreprise: e, verification }: SourcesDevis, lots: readonly LotDuDevis[]): ControleDevis {
  const d = p.devis;
  const vide = (x: string): boolean => x.trim() === '';
  const manquantes: Manque[] = [];
  const manque = (si: boolean, ou: Manque['ou'], quoi: string): void => {
    if (si) manquantes.push({ ou, quoi });
  };
  const retenus = lots.filter((l) => d.lots[l.lot] !== 'exclu');
  // Tout sauf une fourniture : il y a des travaux sur place.
  const surPlace = retenus.some((l) => ['couverture', 'bardage', 'fermetures'].includes(l.lot)) ||
    (d.lots.chantier !== 'exclu' && v.lignes.some((l) => l.poste === POSTES.montage));

  manque(vide(e.raisonSociale), 'entreprise', 'nom');
  manque(vide(e.formeJuridique), 'entreprise', 'forme juridique');
  manque(vide(e.adresse), 'entreprise', 'adresse');
  manque(vide(e.siret), 'entreprise', 'numéro SIRET');
  manque(!vide(e.siret) && !siretValide(e.siret), 'entreprise', 'numéro SIRET à corriger, celui saisi comporte une faute de frappe');
  manque(vide(e.immatriculation), 'entreprise', 'immatriculation (RCS ou RNE)');
  manque(d.regimeTva !== 'franchise' && vide(e.tvaIntracom), 'entreprise', 'numéro de TVA');
  manque(surPlace && (vide(e.assureur) || vide(e.zone)), 'entreprise', 'assurance décennale (assureur et zone couverte)');
  manque(vide(d.numero), 'devis', 'numéro');
  manque(vide(p.meta.client), 'devis', 'nom du client');
  manque(vide(d.adresseClient), 'devis', 'adresse du client');
  manque(surPlace && vide(d.dechets), 'devis', 'gestion des déchets de chantier');
  manque(JSON.stringify(p.prix) === JSON.stringify(GRILLE_PAR_DEFAUT), 'chiffrage', 'vos prix, car la grille est encore celle livrée avec le logiciel');

  const alertes: string[] = [];
  const alerte = (si: boolean, texte: string): void => {
    if (si) alertes.push(texte);
  };
  alerte(lots.length > 0 && retenus.length === 0, 'Aucun lot n’est compris : le total est nul.');
  if (verification) for (const r of reserves(verification)) alerte(true, r);
  for (const { ouverture, raison } of ouverturesRefusees(p)) {
    alerte(true, `Ouverture ${ouverture.id} écartée du bâtiment, donc du prix : ${raison}.`);
  }
  alerte(p.prix.marge === 0, 'Marge à 0 % dans la grille : ce devis se vend au prix de revient.');
  alerte(p.prix.fraisGeneraux === 0, 'Frais généraux à 0 % dans la grille : ils ne sont pas dans le prix.');
  alerte(!d.prixUnitaires, 'Quantités et prix unitaires masqués : un particulier est en droit de les demander.');
  alerte(
    d.regimeTva === 'autoliquidation' && !surPlace,
    'L’autoliquidation ne vise que des travaux posés : une fourniture seule se facture avec la TVA.',
  );
  return { manquantes, alertes };
}

/** Ce qui manque à la charpente pour qu'on en donne un prix : tenir, et l'avoir vérifié. */
function reserves(r: ResumeDesVerifications): string[] {
  const portiques = (n: number, un: string, des: string): string => (n === 1 ? `Un portique ${un}` : `${n} portiques ${des}`);
  return [
    ...(r.tombent > 0 ? [`${portiques(r.tombent, 'ne tient pas tel qu’il est dessiné', 'ne tiennent pas tels qu’ils sont dessinés')} : à reprendre avant de donner un prix.`] : []),
    ...(r.sansAppui > 0 ? [`${direSansAppui(r.sansAppui)} : à reprendre avant de donner un prix.`] : []),
    ...(r.tauxMax > 1 ? [`L’ossature ne tient pas (taux de travail ${decimal(r.tauxMax, 2)}) : dimensionnez-la avant de donner un prix.`] : []),
    ...(r.horsDomaine ? ['Ossature hors du domaine de calcul : ses taux de travail ne valent pas vérification.'] : []),
    ...(r.horsCalcul > 0 ? [`${portiques(r.horsCalcul, 'retouché à la main n’est pas vérifié', 'retouchés à la main ne sont pas vérifiés')}.`] : []),
    ...(r.sansTaux ? ['Aucune pièce de la charpente n’est vérifiée.'] : []),
  ];
}
