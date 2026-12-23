import { formeAFroid, getProfile } from '../catalog/index';
import type { Bom } from './index';
import type { Lot } from '../model/devis';
import type { FinitionParams } from '../model/finition';
import { GRILLE_PAR_DEFAUT, type GrillePrix } from '../model/prix';

/**
 * VALORISATION — ce que l'ouvrage coûte.
 *
 * ⚠ Toutes les quantités existaient déjà : le tonnage par nuance, les mètres de
 * cordon, les mètres carrés à peindre, le nombre de boulons. Il ne manquait que
 * la grille de prix pour en faire un chiffre. Sans elle, un chiffrage se refait
 * sur un tableur à côté — et le tableur ne se met pas à jour quand la portée
 * change.
 *
 * Le résultat n'est PAS un devis tant que la grille n'est pas celle de
 * l'entreprise : transport, montage, frais généraux, aléas et marge n'y entrent
 * que s'ils sont renseignés, et ce qui manque est nommé (`nonChiffres`).
 */

export { GRILLE_PAR_DEFAUT, type GrillePrix } from '../model/prix';

export { LOTS, type Lot } from '../model/devis';

/** Postes que le devis reprend un à un : le même libellé des deux côtés. */
export const POSTES = {
  transport: 'Transport',
  montage: 'Montage et levage',
  gouttieres: 'Gouttières et descentes',
  portail: 'Portails',
  porte: 'Portes',
  chassis: 'Châssis',
} as const;

export interface LigneValorisation {
  readonly poste: string;
  readonly quantite: number;
  readonly unite: string;
  /** Prix unitaire (€), ou taux (%) pour une ligne `taux`. */
  readonly prixUnitaire: number;
  readonly montant: number;
  /** Lot auquel la ligne appartient ; absent sur une ligne en pourcentage. */
  readonly lot?: Lot;
  /** Ligne en pourcentage : la quantité est une base en €, le prix un taux en %. */
  readonly taux?: boolean;
}

export interface Valorisation {
  readonly lignes: readonly LigneValorisation[];
  /** Fourniture, atelier, traitement, boulonnerie, transport, montage et enveloppe. */
  readonly deboursSec: number;
  readonly total: number;
  /** Déboursé sec de chaque lot chiffré. */
  readonly parLot: Readonly<Partial<Record<Lot, number>>>;
  /** Du déboursé sec au prix de vente : frais généraux, aléas et marge. */
  readonly coefficient: number;
  /** Postes à zéro dans la grille, donc absents du total — à dire avec le chiffre. */
  readonly nonChiffres: readonly string[];
  /**
   * Prix de la CHARPENTE ramené au kilo d'acier : le ratio que tout le métier emploie.
   *
   * ⚠ Sans la couverture ni le bardage. Les y mêler donnerait un « prix au kilo »
   * qui monte quand on choisit un meilleur isolant, et ne se compare à rien.
   */
  readonly parKg: number;
  /** Prix total ramené au m² d'emprise au sol. */
  readonly parM2: number;
  readonly masseKg: number;
}

export function valoriser(
  bom: Bom,
  finition: FinitionParams,
  grille: GrillePrix = GRILLE_PAR_DEFAUT,
): Valorisation {
  const lignes: LigneValorisation[] = [];
  const nonChiffres: string[] = [];
  const ajouter = (
    lot: Lot,
    poste: string,
    quantite: number,
    unite: string,
    prixUnitaire: number,
  ): void => {
    if (quantite <= 0) return;
    lignes.push({ poste, quantite, unite, prixUnitaire, montant: quantite * prixUnitaire, lot });
  };

  /*
   * ⚠ L'acier se valorise PAR NUANCE, pas au tonnage global. Un S355 coûte 10 %
   * de plus qu'un S235 : mélanger les deux dans un prix moyen fait perdre
   * exactement l'arbitrage qu'on cherche à éclairer quand on change de nuance.
   */
  const parNuance = new Map<string, number>();
  const froids = bom.debit.filter((d) => formeAFroid(getProfile(d.profileId)));
  const lamines = bom.debit.filter((d) => !formeAFroid(getProfile(d.profileId)));
  for (const d of lamines) {
    parNuance.set(d.grade, (parNuance.get(d.grade) ?? 0) + d.massTotal);
  }
  for (const t of bom.toles) {
    parNuance.set(t.grade, (parNuance.get(t.grade) ?? 0) + t.massTotal);
  }
  for (const [nuance, masse] of [...parNuance].sort((a, b) => b[1] - a[1])) {
    ajouter('charpente', `Acier ${nuance}`, masse, 'kg', grille.acier[nuance] ?? grille.acier['S235'] ?? 1.15);
  }
  // Livrés galvanisés, à longueur et percés : un prix au kilo qui comprend l'atelier.
  const masseFroids = froids.reduce((s, d) => s + d.massTotal, 0);
  ajouter('charpente', 'Pannes et lisses à froid, galvanisées et percées', masseFroids, 'kg', grille.froid);
  const masseKg = [...parNuance.values()].reduce((s, m) => s + m, masseFroids);

  /*
   * Main-d'œuvre d'atelier : une part par PIÈCE — manutention, réglage, contrôle —
   * et une part par mètre de cordon. Les deux comptent : cinq cents pannes sans
   * une soudure coûtent malgré tout des heures d'atelier. Les profils à froid n'y
   * passent pas : ils vont du profileur au chantier.
   */
  const nbPieces = lamines.reduce((s, d) => s + d.quantity, 0);
  ajouter('charpente', 'Débit, perçage et manutention', nbPieces, 'pièce', grille.heureParPiece * grille.heureAtelier);

  const metresCordon = bom.welds.reduce((s, w) => s + w.metres, 0);
  ajouter(
    'charpente',
    'Soudure',
    metresCordon,
    'm de cordon',
    grille.heureAtelier / Math.max(0.1, grille.cadenceSoudure),
  );

  /* Traitement de surface : la surface développée est déjà à la nomenclature. */
  const m2 = bom.totals.paintM2;
  if (finition.type === 'peinture') ajouter('traitement', 'Peinture', m2, 'm²', grille.peinture);
  else if (finition.type === 'galvanisation') ajouter('traitement', 'Galvanisation', m2, 'm²', grille.galvanisation);

  const nbBoulons = bom.totals.boltCount;
  ajouter('charpente', 'Boulonnerie posée', nbBoulons, 'boulon', grille.boulon);

  /*
   * Chantier : à la tonne, sur ce que le camion emporte — boulonnerie comprise —
   * pour le transport, sur l'acier monté pour le montage.
   */
  const tonnes = bom.totals.massTotal / 1000;
  if (grille.transport > 0) ajouter('chantier', POSTES.transport, tonnes, 't', grille.transport);
  else nonChiffres.push('transport');
  if (grille.montage > 0) ajouter('chantier', POSTES.montage, masseKg / 1000, 't', grille.montage);
  else nonChiffres.push('montage');

  valoriserEnveloppe(bom, grille, ajouter, nonChiffres);

  const deboursSec = lignes.reduce((s, l) => s + l.montant, 0);
  const parLot: Partial<Record<Lot, number>> = {};
  for (const l of lignes) if (l.lot) parLot[l.lot] = (parLot[l.lot] ?? 0) + l.montant;
  /*
   * ⚠ Frais généraux et aléas sur le DÉBOURSÉ SEC, la marge sur le PRIX DE
   * REVIENT qui les comprend : prendre la marge sur le seul déboursé la
   * sous-estime d'autant que les frais sont lourds.
   */
  const pourcent = (poste: string, base: number, taux: number, absent: string): void => {
    if (taux > 0) lignes.push({ poste, quantite: base, unite: '€', prixUnitaire: taux, montant: (base * taux) / 100, taux: true });
    else nonChiffres.push(absent);
  };
  pourcent('Frais généraux', deboursSec, grille.fraisGeneraux, 'frais généraux');
  pourcent('Aléas', deboursSec, grille.aleas, 'aléas');
  const revient = lignes.reduce((s, l) => s + l.montant, 0);
  pourcent('Marge', revient, grille.marge, 'marge');

  const total = lignes.reduce((s, l) => s + l.montant, 0);
  const coefficient = deboursSec > 0 ? total / deboursSec : 1;
  const acier = (parLot.charpente ?? 0) + (parLot.traitement ?? 0) + (parLot.chantier ?? 0);
  return {
    lignes,
    deboursSec,
    total,
    parLot,
    coefficient,
    nonChiffres,
    parKg: masseKg > 0 ? (acier * coefficient) / masseKg : 0,
    parM2: bom.totals.footprintM2 > 0 ? total / bom.totals.footprintM2 : 0,
    masseKg,
  };
}

/**
 * Couverture, bardage et fermetures.
 *
 * ⚠ La FOURNITURE se paie sur la surface commandée — largeurs entières, coupes
 * et recouvrements compris —, la POSE sur la surface réellement couverte.
 * Prendre la même pour les deux sous-estime l'une ou surestime l'autre.
 */
function valoriserEnveloppe(
  bom: Bom,
  grille: GrillePrix,
  ajouter: (lot: Lot, poste: string, quantite: number, unite: string, prixUnitaire: number) => void,
  nonChiffres: string[],
): void {
  const e = bom.enveloppe;
  for (const nature of ['couverture', 'bardage'] as const) {
    const lot = e.lots.find((l) => l.nature === nature);
    if (!lot) {
      nonChiffres.push(nature);
      continue;
    }
    const id = lot.systeme.id;
    ajouter(nature, `${lot.systeme.court} — fourniture`, lot.surfaceCommandee, 'm²', grille.enveloppe[id]);
    ajouter(nature, `${nature === 'couverture' ? 'Couverture' : 'Bardage'} — pose et fixations`, lot.surfacePosee, 'm²', grille.poseEnveloppe[id]);
    ajouter(nature, `Façonnés de ${nature}`, lot.metresFaconnes, 'm', grille.faconnes);
  }
  if (e.gouttieres > 0) {
    if (grille.gouttiere > 0) ajouter('couverture', POSTES.gouttieres, e.gouttieres, 'm', grille.gouttiere);
    else nonChiffres.push('gouttières et descentes');
  }
  for (const type of ['portail', 'porte', 'chassis'] as const) {
    const l = e.fermetures.filter((f) => f.type === type);
    if (l.length === 0) continue;
    const nombre = l.reduce((s, f) => s + f.nombre, 0);
    const surface = l.reduce((s, f) => s + f.surface, 0);
    if (!(grille[type] > 0)) {
      nonChiffres.push(POSTES[type].toLowerCase());
      continue;
    }
    // Une porte se compte à l'unité ; un portail et un châssis au mètre carré.
    if (type === 'porte') ajouter('fermetures', POSTES.porte, nombre, 'u', grille.porte);
    else ajouter('fermetures', POSTES[type], surface, 'm²', grille[type]);
  }
}
