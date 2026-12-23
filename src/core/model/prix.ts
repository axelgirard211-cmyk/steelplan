import type { SystemeEnveloppeId } from './enveloppe';

/**
 * GRILLE DE PRIX DU CHIFFRAGE.
 *
 * ⚠ Elle voyage AVEC le projet : un chiffrage remis au client doit pouvoir se
 * refaire à l'identique en rouvrant le fichier six mois plus tard, quels que
 * soient les prix du jour. La grille de l'entreprise, elle, est mémorisée sur
 * le poste et reprise par chaque nouveau projet.
 *
 * Fourniture et atelier sont toujours chiffrés ; transport, montage, frais
 * généraux, aléas et marge ne le sont que si l'entreprise les renseigne — à
 * zéro, ils sont dits « non chiffrés », pas comptés pour rien en silence.
 */
export interface GrillePrix {
  /** Prix de l'acier au kilo, par nuance (€/kg) ; une nuance absente prend celui du S235. */
  readonly acier: Readonly<Record<string, number>>;
  /**
   * Pannes et lisses formées à froid, livrées galvanisées, à longueur et percées
   * (€/kg). ⚠ Ni sciage, ni perçage, ni peinture à l'atelier : au kilo elles
   * coûtent le double d'un IPE, et reviennent pourtant bien moins cher posées.
   */
  readonly froid: number;
  /** Boulonnerie, prix moyen par boulon posé (€). */
  readonly boulon: number;
  /** Coût horaire d'atelier, débit et perçage compris (€/h). */
  readonly heureAtelier: number;
  /** Temps de préparation par pièce débitée (h). */
  readonly heureParPiece: number;
  /** Cadence de soudure (m de cordon par heure). */
  readonly cadenceSoudure: number;
  /** Traitement de surface (€/m²). */
  readonly peinture: number;
  readonly galvanisation: number;
  /** Transport jusqu'au chantier, par tonne livrée (€/t) ; 0 = non chiffré. */
  readonly transport: number;
  /** Montage sur chantier, levage compris, par tonne montée (€/t) ; 0 = non chiffré. */
  readonly montage: number;
  /** Couverture et bardage, fourniture par système (€/m² commandé). */
  readonly enveloppe: Readonly<Record<SystemeEnveloppeId, number>>;
  /** Couverture et bardage, pose et fixations par système (€/m² posé). */
  readonly poseEnveloppe: Readonly<Record<SystemeEnveloppeId, number>>;
  /** Façonnés — faîtières, rives, bavettes, angles —, fournis et posés (€/m). */
  readonly faconnes: number;
  /** Gouttière, descentes comprises, fournie et posée (€/m) ; 0 = non chiffré. */
  readonly gouttiere: number;
  /** Fermetures fournies et posées ; 0 = non chiffré. */
  readonly portail: number;
  readonly porte: number;
  readonly chassis: number;
  /** Frais généraux, en % du déboursé sec. */
  readonly fraisGeneraux: number;
  /** Aléas, en % du déboursé sec. */
  readonly aleas: number;
  /** Marge, en % du prix de revient (déboursé, frais généraux et aléas). */
  readonly marge: number;
}

/** Champs de la grille qui sont des tables, et non un nombre. */
export const TABLES_DE_PRIX = ['acier', 'enveloppe', 'poseEnveloppe'] as const;
export type TableDePrix = (typeof TABLES_DE_PRIX)[number];

/**
 * Grille par défaut, ordres de grandeur français 2026.
 *
 * ⚠ Ce sont des ordres de grandeur, PAS des prix de marché. Ils bougent d'un
 * fournisseur à l'autre et d'un mois à l'autre ; la grille est là pour être
 * remplacée par celle de l'entreprise, pas pour être crue.
 *
 * Enveloppe : milieux des fourchettes HT publiées fin 2026 — bac 63/100 de 10 à
 * 14 €/m² et 75/100 de 12 à 18, pose de 20 à 30 ; panneau de 22 à 28 €/m² en
 * 40 mm et de 30 à 38 en 100 mm, pose de 30 à 45 ; double peau de 55 à 100 posée ;
 * façonnés de 11 à 32 €/m fournis. Gouttières et fermetures restent à zéro :
 * leur prix dépend trop du modèle pour qu'on en propose un.
 *
 * Pannes et lisses à froid : 8,95 à 20 €/m publiés fin 2025 selon le profil, soit
 * 1,60 à 2,25 €/kg.
 */
export const GRILLE_PAR_DEFAUT: GrillePrix = {
  acier: { S235: 1.15, S275: 1.2, S355: 1.25, S420: 1.45, S460: 1.55 },
  froid: 2,
  boulon: 2.4,
  heureAtelier: 55,
  heureParPiece: 0.25,
  cadenceSoudure: 6,
  peinture: 14,
  galvanisation: 22,
  transport: 0,
  montage: 0,
  enveloppe: {
    'bac-63': 12,
    'bac-63-regulateur': 14.5,
    'bac-75': 15,
    'sandwich-40': 25,
    'sandwich-60': 27,
    'sandwich-80': 31.5,
    'sandwich-100': 34,
    'sandwich-120': 39,
    'double-peau': 35,
    etancheite: 45,
  },
  poseEnveloppe: {
    'bac-63': 25,
    'bac-63-regulateur': 25,
    'bac-75': 25,
    'sandwich-40': 36,
    'sandwich-60': 36,
    'sandwich-80': 37.5,
    'sandwich-100': 38,
    'sandwich-120': 40,
    'double-peau': 42,
    etancheite: 45,
  },
  faconnes: 28,
  gouttiere: 0,
  portail: 0,
  porte: 0,
  chassis: 0,
  fraisGeneraux: 0,
  aleas: 0,
  marge: 0,
};
