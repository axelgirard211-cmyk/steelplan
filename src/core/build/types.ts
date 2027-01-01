import type { SteelGradeId } from '../catalog/types';
import type { Member, MemberRole } from '../geometry/member';
import type { Oblong } from '../geometry/holes';
import type { Pt2 } from '../geometry/section';
import type { Weld } from '../geometry/weld';
import type { Vec3 } from '../math/vec3';

/**
 * Jarret : renfort découpé en biais dans un profil et soudé sous la traverse.
 * Ce n'est pas une barre prismatique — sa hauteur décroît linéairement — d'où
 * un type à part plutôt qu'un `Member`.
 */
export interface Haunch {
  readonly id: string;
  readonly profileId: string;
  readonly grade: SteelGradeId;
  /** Extrémité pleine hauteur, au droit du poteau (sur l'axe de la traverse). */
  readonly root: Vec3;
  /** Pointe du renfort, sur l'axe de la traverse. */
  readonly tip: Vec3;
  /** Direction du renfort depuis l'axe de la traverse (vers le bas de la section). */
  readonly down: Vec3;
  /** Hauteur du renfort à la racine, sous la semelle inférieure de la traverse (mm). */
  readonly rootDepth: number;
  /**
   * De l'axe de la traverse à sa semelle basse (mm), quand le jarret n'est PAS
   * taillé dans le même profil qu'elle ; absent, c'est la demi-hauteur du sien.
   */
  readonly sousAxe?: number;
  /**
   * Traverse sous laquelle le renfort est SOUDÉ — identifiant de barre.
   *
   * ⚠ Établi une fois, à la construction du modèle, par la géométrie : racine ET
   * pointe sur l'axe de la traverse. Les identifiants ne le disent pas — « 0-JG »
   * ne préfixe pas « 0-TG » — et la règle de nommage ne rattachait aucun jarret.
   */
  readonly porteur: string | null;
  readonly mark: string;
  readonly position: string;
}

/** Nature d'une tôle d'assemblage. */
export type PlateKind =
  | 'platine-about'
  | 'platine-pied'
  | 'gousset'
  | 'gousset-cv'
  | 'plat-tube'
  | 'gousset-tete'
  | 'attache-lisse'
  | 'raidisseur'
  | 'plat-tete'
  /** Tôle dessinée à la main : elle ne vient d'aucun assemblage. */
  | 'libre';

/**
 * Désignation de chaque nature de tôle, telle qu'elle s'imprime partout.
 *
 * ⚠ Une seule table : elle était recopiée dans la nomenclature, les plans
 * d'assemblage et la fiche 3D, et une nature ajoutée à l'une manquait aux autres.
 */
export const LIBELLE_TOLE: Readonly<Record<PlateKind, string>> = {
  'platine-about': 'Platine d’about',
  'platine-pied': 'Platine de pied',
  gousset: 'Gousset',
  'gousset-cv': 'Gousset de contreventement',
  'plat-tube': 'Plat d’about de tube',
  'gousset-tete': 'Gousset de tête de potelet',
  'attache-lisse': 'Plat d’attache de chevêtre',
  raidisseur: 'Raidisseur de poteau',
  'plat-tete': 'Plat de fermeture de poteau',
  libre: 'Tôle',
};

/** Perçage d'une tôle : position dans son plan, traversant l'épaisseur. */
export interface PlateHole {
  readonly at: Pt2;
  readonly d: number;
  /** Trou oblong, allongé selon un axe de la tôle ; absent pour un trou rond. */
  readonly oblong?: Oblong;
}

/**
 * Tôle d'assemblage : platine d'about, platine de pied, gousset, raidisseur.
 *
 * Elle est décrite par son CONTOUR dans son propre plan et son placement par un
 * repère orthonormé. Les perçages sont dans le même repère que le contour, donc
 * la tôle porte tout ce qu'il faut pour la débiter et la percer — c'est déjà son
 * plan de fabrication, avant même d'être dessiné.
 */
export interface Plate {
  readonly id: string;
  readonly kind: PlateKind;
  readonly grade: SteelGradeId;
  readonly thickness: number;
  /** Contour dans le plan de la tôle (mm), origine au centre du repère local. */
  readonly outline: readonly Pt2[];
  readonly holes: readonly PlateHole[];
  /**
   * Tôle avec laquelle celle-ci est boulonnée FACE À FACE, s'il y en a une.
   *
   * Deux platines de faîtage, ou d'un joint de traverse, se boulonnent l'une contre
   * l'autre : elles portent donc chacune la totalité des trous, mais l'assemblage ne
   * compte QU'UN jeu de boulons. Sans cette information, il serait compté en double — et une commande de boulons trop fournie de moitié ne se remarque
   * qu'à la livraison.
   */
  readonly pairedWith: string | null;
  /**
   * Barre sur laquelle la tôle est SOUDÉE en atelier — ou `null` pour une tôle
   * LIBRE, boulonnée au montage (gousset de treillis), qui part en vrac.
   *
   * ⚠⚠ Explicite, et non déduit de l'identifiant. La règle « une tôle appartient
   * à la barre dont l'identifiant préfixe le sien » a soudé la platine d'about
   * de la traverse… sur le POTEAU, parce qu'elle était nommée d'après lui. Le
   * poteau partait avec une tôle qu'il ne doit pas porter, la traverse sans la
   * sienne, et les deux plans de fabrication étaient faux en même temps.
   */
  readonly porteur: string | null;
  /** Origine du repère local, au centre de la tôle. */
  readonly origin: Vec3;
  /** Axe local y du contour (unitaire). */
  readonly u: Vec3;
  /** Axe local z du contour (unitaire). */
  readonly v: Vec3;
  readonly mark: string;
  readonly position: string;
}

/** Compteurs par rôle, pour la fiche de synthèse. */
export interface RoleStat {
  readonly count: number;
  readonly massKg: number;
}

export interface ModelStats {
  readonly memberCount: number;
  readonly haunchCount: number;
  readonly plateCount: number;
  /** Nombre total de boulons du projet, toutes tailles confondues. */
  readonly boltCount: number;
  readonly weldCount: number;
  /** Longueur totale de cordon à déposer (m). */
  readonly weldMetres: number;
  /** Nombre de repères distincts = nombre de pièces différentes à fabriquer. */
  readonly markCount: number;
  readonly massKg: number;
  readonly paintM2: number;
  readonly byRole: Readonly<Partial<Record<MemberRole, RoleStat>>>;
}

/**
 * Modèle structurel instancié : le résultat du générateur.
 *
 * Il est INTÉGRALEMENT recalculé à chaque modification de paramètre. Rien ici
 * n'est modifiable directement — pour changer quelque chose, on change le
 * paramètre correspondant dans `ProjectParams`.
 */
/**
 * Entraxes RÉELLEMENT obtenus après répartition (mm). Ce sont ces valeurs, et
 * jamais les entraxes demandés, qui seront cotées sur les plans.
 */
export interface ActualSpacings {
  readonly purlins: number;
  readonly rails: number;
}

/**
 * Ce qu'une retouche à la main n'a pas pu tenir : la pièce qu'elle visait n'existe
 * plus, un nœud s'est ouvert, un trou n'a plus de vis-à-vis. Rien n'est défait :
 * c'est dit, et la main décide.
 */
export interface Constat {
  /** Identifiant de la pièce, de la tôle ou du cordon concerné. */
  readonly piece: string;
  readonly nature: 'orpheline' | 'impossible' | 'noeud' | 'sans-vis-a-vis' | 'volante' | 'hors-du-metal' | 'au-bord' | 'lointaine';
  readonly message: string;
}

/** Ce que la main a effacé des assemblages, tel que le générateur le posait. */
export interface AssemblagesEffaces {
  readonly toles: readonly Plate[];
  readonly jarrets: readonly Haunch[];
  readonly cordons: readonly Weld[];
}

export interface StructuralModel {
  readonly members: readonly Member[];
  readonly haunches: readonly Haunch[];
  readonly plates: readonly Plate[];
  readonly welds: readonly Weld[];
  readonly stats: ModelStats;
  readonly spacings: ActualSpacings;
  /** Retouches à la main que le modèle n'a pas pu tenir ; vide sans retouche. */
  readonly constats: readonly Constat[];
  /**
   * ⚠ Une tôle effacée n'est plus nulle part dans le modèle : le rapport vérifiait l'assemblage
   * avec elle, sans rien en dire.
   */
  readonly effaces: AssemblagesEffaces;
  /**
   * Barres du générateur que la main a retouchées, ou qu'un nœud retouché a reprises, telles
   * qu'il les posait.
   *
   * C'est d'elles que se comptent les déplacements d'about : la pièce affichée a
   * pu, elle, être recoupée par son nœud.
   */
  readonly origines: ReadonlyMap<string, Member>;
  /**
   * Nœuds des diagonales du générateur, là où les pièces qui les portent les ont menés, avant
   * l'écart que la main leur ajoute. Un peu plus loin que leurs abouts, qui s'arrêtent aux goussets.
   */
  readonly noeuds: ReadonlyMap<string, readonly [Vec3, Vec3]>;
  /** Abouts qu'un nœud a repris après une retouche, « 2-TG|start », et la pièce à laquelle il les tient : leur coupe est la sienne. */
  readonly clos: ReadonlyMap<string, string>;
  /** Durée de génération (ms), affichée pour tenir l'objectif de régénération. */
  readonly buildMs: number;
}
