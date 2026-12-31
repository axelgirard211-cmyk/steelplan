/**
 * Paramètres d'assemblage. Les perçages ne sont PAS décrits ici : ils sont
 * déduits de ces paramètres par le générateur (phase P4), pour qu'une platine
 * et les trous de la pièce qu'elle assemble ne puissent jamais diverger.
 */

import type { SoudureSemelles } from '../geometry/weld';

/** Diamètres de boulons normalisés (mm). */
export const BOLT_DIAMETERS = [12, 14, 16, 20, 22, 24, 27, 30] as const;
export type BoltDiameter = (typeof BOLT_DIAMETERS)[number];

/** Série métrique : tout ce qui se vend fileté (mm). */
export const METRIQUES: readonly number[] = [3, 4, 5, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 42, 45, 48, 52, 56, 64, 72, 80, 90, 100];
/** Ce qui s'en scelle sous un poteau. */
export const DIAMETRES_DE_TIGE: readonly number[] = METRIQUES.filter((d) => d >= 8 && d <= 64);

/** Classes de qualité courantes en charpente. */
export type BoltClass = '8.8' | '10.9';

export interface BoltSpec {
  readonly d: BoltDiameter;
  readonly cls: BoltClass;
}

/**
 * Jeu au perçage (mm) : diamètre du trou = diamètre du boulon + jeu.
 * EN 1090-2 : 1 mm jusqu'à M14, 2 mm de M16 à M24, 3 mm au-delà.
 */
export function holeClearance(d: number): number {
  if (d <= 14) return 1;
  if (d <= 24) return 2;
  return 3;
}

/** Diamètre de perçage (mm). */
export function holeDiameter(b: BoltSpec): number {
  return b.d + holeClearance(b.d);
}

/**
 * Pinces et entraxes minimaux (EN 1993-1-8 tableau 3.3), en fonction du
 * diamètre du trou d0 :
 *  - pince longitudinale e1 ≥ 1,2·d0 ; pince transversale e2 ≥ 1,2·d0 ;
 *  - entraxe p1 ≥ 2,2·d0 ; p2 ≥ 2,4·d0.
 */
export function minEdgeDistance(b: BoltSpec): number {
  return 1.2 * holeDiameter(b);
}

/**
 * Entraxe usuel de deux boulons : trois diamètres de trou, porté au nombre PAIR de
 * millimètres au-dessus. ⚠ 3 × 13 = 39 posait chaque trou d'une semelle à 19,5 mm de
 * l'axe : le traceur lisait « 19 » d'un côté et « 20 » de l'autre.
 */
export function entraxeDesBoulons(b: BoltSpec): number {
  return 2 * Math.ceil(1.5 * holeDiameter(b));
}

export function minPitch(b: BoltSpec): number {
  return 2.2 * holeDiameter(b);
}

export function minGauge(b: BoltSpec): number {
  return 2.4 * holeDiameter(b);
}

/** Diamètre extérieur des rondelles plates, ISO 7089 (mm). */
const RONDELLE: Readonly<Record<BoltDiameter, number>> = { 12: 24, 14: 28, 16: 30, 20: 37, 22: 39, 24: 44, 27: 50, 30: 56 };

export const rayonDeRondelle = (b: BoltSpec): number => RONDELLE[b.d] / 2;

/**
 * Entraxe minimal de deux files de boulons de part et d'autre de l'âme d'un
 * laminé (mm) : la rondelle s'assoit sur le plat de la semelle, hors du congé.
 */
export function entraxeSurSemelle(profil: { readonly tw: number; readonly r: number }, b: BoltSpec): number {
  return Math.ceil((profil.tw + 2 * profil.r + RONDELLE[b.d]) / 5) * 5;
}

/** Platine d'about (traverse–poteau, faîtage). */
export interface EndPlateParams {
  readonly thickness: number;
  readonly bolt: BoltSpec;
  /** Nombre de rangées de boulons (suivant la hauteur de la platine). */
  readonly rows: number;
  /** Nombre de files (suivant la largeur), en général 2. */
  readonly cols: number;
  /** Pince longitudinale, du bord de platine au premier trou (mm). */
  readonly edgeDistance: number;
  /** Entraxe entre files (mm). */
  readonly gauge: number;
  /** Débord de la platine au-delà de la semelle (mm). */
  readonly overhang: number;
  /**
   * Soudure des semelles de la barre sur la platine : cordons d'angle, ou bout
   * à bout à pleine pénétration quand la gorge que permet la semelle ne suffit
   * pas à transmettre l'effort.
   */
  readonly soudureSemelles: SoudureSemelles;
}

/**
 * Ce qui raidit l'âme du poteau au genou : une tôle de chaque côté de l'âme en pied, un plat
 * qui ferme le poteau en tête.
 *
 * ⚠ Repérés par leur NIVEAU, non par leur rôle : sous la neige le bas est
 * comprimé et le haut tendu, sous un vent de soulèvement c'est l'inverse.
 */
export interface RaidisseursParams {
  /** Au droit de la semelle du jarret — de la semelle basse de la traverse sans jarret. */
  readonly bas: boolean;
  /** Plat de fermeture en tête. ⚠ Il y est toujours quand une panne s'y pose : voir `teteFermee`. */
  readonly haut: boolean;
  readonly epaisseur: number;
}

/**
 * Classe de résistance du béton de la fondation, EN 206.
 *
 * ⚠ Elle manquait au modèle, et sans elle aucun pied de poteau ne peut être
 * vérifié : la pression admissible sous la platine se déduit de fck, rien
 * d'autre. Une platine se dimensionne sur le béton bien avant de se dimensionner
 * sur l'acier.
 */
export type ClasseBeton = 'C20/25' | 'C25/30' | 'C30/37' | 'C35/45' | 'C40/50';

/** Résistance caractéristique en compression fck (N/mm²). */
export const FCK: Readonly<Record<ClasseBeton, number>> = {
  'C20/25': 20,
  'C25/30': 25,
  'C30/37': 30,
  'C35/45': 35,
  'C40/50': 40,
};

/** Pied de poteau : platine + tiges d'ancrage. */
export interface BasePlateParams {
  readonly thickness: number;
  readonly width: number;
  readonly length: number;
  /** Diamètre des tiges d'ancrage (mm). */
  readonly anchorDiameter: number;
  /** Nombre de tiges (2 pour un pied articulé, 4 ou plus si encastré). */
  readonly anchorCount: number;
  /** Longueur de scellement (mm). */
  readonly anchorEmbedment: number;
  /** Épaisseur du mortier de calage (mm). */
  readonly groutThickness: number;
  /** Bêche de cisaillement soudée sous la platine. */
  readonly shearKey: boolean;
  /** Béton de la fondation : il fixe la pression admissible sous la platine. */
  readonly concrete: ClasseBeton;
  /**
   * Classe des tiges d'ancrage (EN ISO 898-1). Distincte de celle des boulons
   * de charpente : une tige se commande en acier doux, rarement en HR.
   */
  readonly anchorClass: ClasseTige;
}

/**
 * Classes de tiges d'ancrage retenues. 4.6 et 5.6 : tiges à crosse ou à plaque
 * en acier doux, le cas courant ; 8.8 : tiges HR, sur prescription.
 */
export type ClasseTige = '4.6' | '5.6' | '8.8';
export const CLASSES_TIGE: readonly ClasseTige[] = ['4.6', '5.6', '8.8'];

/** Ce qu'un trou de platine de pied a de plus qu'un trou de boulon : une tige scellée ne tombe pas au millimètre. */
export const JEU_DE_SCELLEMENT = 4;

/**
 * Tige d'ancrage d'un pied de poteau, et son trou volontairement généreux. Seul
 * le diamètre compte ici ; la classe commandée est `anchorClass`.
 *
 * ⚠ Le trou était borné à celui d'un M30 : une platine à tiges M42 partait percée à 37 mm.
 */
export function tigeDAncrage(cb: BasePlateParams): { bolt: BoltSpec; dTrou: number } {
  const bolt: BoltSpec = { d: cb.anchorDiameter as BoltSpec['d'], cls: '8.8' };
  return { bolt, dTrou: holeDiameter(bolt) + JEU_DE_SCELLEMENT };
}

/**
 * Implantation des tiges sous une platine de pied de poteau, dans son repère :
 * `y` selon sa largeur, `z` selon sa longueur (la hauteur du poteau).
 * 2 tiges ⇒ une file, 4 ou plus ⇒ deux files.
 *
 * ⚠ Une seule écriture : la construction pose les trous ici, la saisie vérifie
 * ici qu'aucune tige ne tombe sous le poteau.
 */
export function positionsDesAncrages(cb: BasePlateParams): { y: number; z: number }[] {
  const { bolt, dTrou } = tigeDAncrage(cb);
  const files = cb.anchorCount <= 2 ? 1 : 2;
  const rangees = Math.max(1, Math.round(cb.anchorCount / files));
  // Au millimètre depuis le bord : c'est de là que le traceur mesure.
  const pince = Math.ceil(Math.max(1.5 * dTrou, minEdgeDistance(bolt)));
  const entre = cb.length - 2 * pince;
  const out: { y: number; z: number }[] = [];
  for (let i = 0; i < rangees; i++) {
    const z = rangees === 1 ? 0 : Math.round((i * entre) / (rangees - 1)) - entre / 2;
    for (let j = 0; j < files; j++) {
      out.push({ y: files === 1 ? 0 : (j - 0.5) * 2 * (cb.width / 2 - pince), z });
    }
  }
  return out;
}

/** Gousset de treillis. */
export interface GussetParams {
  readonly thickness: number;
  readonly bolt: BoltSpec;
  /** Marge de tôle au-delà du dernier trou (mm). */
  readonly edgeMargin: number;
}

/**
 * Joint de continuité d'une traverse livrée en deux tronçons : deux platines d'about
 * boulonnées l'une sur l'autre, comme au faîtage mais d'équerre.
 */
export interface RaccordParams extends EndPlateParams {
  readonly enabled: boolean;
  /**
   * Place demandée, en pour cent du rampant depuis l'égout. Le joint s'y fait, ou au plus
   * près : il ne se boulonne pas sous une échantignolle ni dans un jarret (`positionDuRaccord`).
   */
  readonly position: number;
}

/**
 * Cornière d'attache (échantignole) : la pièce qui reprend une panne sur la
 * traverse. C'est une VRAIE pièce à débiter et à repérer, pas seulement un
 * groupe de trous.
 */
export interface CleatParams {
  readonly enabled: boolean;
  readonly profile: string;
  /** Longueur du tronçon de cornière (mm). */
  readonly length: number;
}

export interface ConnectionParams {
  /** Assemblage traverse–poteau. */
  readonly rafterToColumn: EndPlateParams;
  /** Raidisseurs du poteau au genou. */
  readonly raidisseurs: RaidisseursParams;
  /** Assemblage de faîtage. */
  readonly ridge: EndPlateParams;
  readonly columnBase: BasePlateParams;
  readonly gusset: GussetParams;
  /** Traverse en deux tronçons, et leur joint. */
  readonly splice: RaccordParams;
  /** Boulonnerie par défaut des attaches secondaires (pannes, lisses). */
  readonly secondaryBolt: BoltSpec;
  /** Cornières d'attache des pannes. */
  readonly purlinCleat: CleatParams;
}
