import { add, cross, distance, dot, EX, EY, EZ, scale, sub, type Vec3 } from '../math/vec3';

/**
 * VISÉE — ce que la main désigne dans l'espace : un point, ce à quoi il est
 * accroché, et la pièce qui se trouve dessous.
 */

export type NatureDePoint =
  /** Bout, ou milieu, de l'axe d'une barre ; ou un point de cet axe, à une distance ronde du bout. */
  | 'extremite'
  | 'milieu'
  | 'axe'
  /** Angle d'une pièce ; centre d'un trou ; milieu d'une arête ; point d'une arête. */
  | 'sommet'
  | 'centre'
  | 'milieu-arete'
  | 'arete'
  /** Pied de la perpendiculaire abaissée du point de départ sur l'axe d'une barre. */
  | 'perpendiculaire'
  /** Croisement de deux files, au sol. */
  | 'file'
  /** Point d'une face, sans accroche. */
  | 'face'
  /** Dans le plan de travail, ou tapé. */
  | 'libre';

export const LIBELLE_NATURE: Readonly<Record<NatureDePoint, string>> = {
  extremite: 'Extrémité',
  milieu: 'Milieu',
  axe: 'Sur l’axe',
  sommet: 'Angle',
  centre: 'Centre du trou',
  'milieu-arete': 'Milieu de l’arête',
  arete: 'Arête',
  perpendiculaire: 'Perpendiculaire',
  file: 'Croisement de files',
  face: 'Sur la face',
  libre: '',
};

/** Pièce sous le pointeur, avec la face qu'il touche. */
export interface PieceVisee {
  readonly id: string;
  /** Ce que l'on désigne avec elle : les autres soudures du même cordon. */
  readonly avec?: readonly string[];
  readonly point: Vec3;
  /** Normale de la face, sortant du métal. */
  readonly normale: Vec3;
}

/** Droite que suit le pointeur depuis le point de départ. */
export interface Suivi {
  readonly dir: Vec3;
  readonly nom: string;
  readonly axe: 'x' | 'y' | 'z' | null;
}

export interface Visee {
  readonly p: Vec3;
  readonly nature: NatureDePoint;
  readonly sous: PieceVisee | null;
  readonly suivi: Suivi | null;
}

export const viseeLibre = (p: Vec3): Visee => ({ p, nature: 'libre', sous: null, suivi: null });

const A_PEU_PRES: ReadonlySet<NatureDePoint> = new Set<NatureDePoint>(['libre', 'face', 'axe', 'arete']);
/** La main n'a visé aucun point précis : elle est dans le vide, sur une face, le long d'une barre. Un point tapé (`null`) l'est. */
export const aPeuPres = (v: Visee | null): boolean => v !== null && A_PEU_PRES.has(v.nature);

/** Au centimètre : ce que l'on retient d'un point visé à peu près. */
export const auCentimetre = (v: number): number => Math.round(v / 10) * 10 + 0;

export const AXES_DU_BATIMENT: readonly Suivi[] = [
  { dir: EX, nom: 'X', axe: 'x' },
  { dir: EY, nom: 'Y', axe: 'y' },
  { dir: EZ, nom: 'Z', axe: 'z' },
];

/** Un rayon parti de l'œil ; `d` unitaire. */
export interface Rayon {
  readonly o: Vec3;
  readonly d: Vec3;
}

/** Point d'une droite le plus proche d'un rayon ; `null` si elle fuit dans l'axe du regard. */
export function surLaDroite(r: Rayon, base: Vec3, dir: Vec3): Vec3 | null {
  const n = cross(dir, r.d);
  const l2 = dot(n, n);
  if (l2 < 1e-4) return null;
  return add(base, scale(dir, dot(cross(sub(r.o, base), r.d), n) / l2));
}

/** Où un rayon perce un plan ; `null` s'il le rase, ou lui tourne le dos. */
export function surLePlan(r: Rayon, o: Vec3, n: Vec3): Vec3 | null {
  const k = dot(r.d, n);
  if (Math.abs(k) < 0.02) return null;
  const t = dot(sub(o, r.o), n) / k;
  return t > 0 ? add(r.o, scale(r.d, t)) : null;
}

const PAS = [0.1, 0.5, 1, 5, 10, 50, 100, 500, 1000] as const;

/**
 * Pas auquel arrondir une longueur que la main donne, d'après la taille d'un pixel
 * (mm) : on ne vise pas mieux qu'un pixel, autant tomber sur un compte rond.
 */
export const pasDe = (maille: number): number => PAS.find((x) => x >= maille) ?? 1000;

/** Le point, amené à une distance ronde de la base, dans la même direction. */
export function auCompteRond(base: Vec3, q: Vec3, pas: number): Vec3 {
  const l = distance(base, q);
  if (l < pas / 2) return base;
  return add(base, scale(sub(q, base), (Math.round(l / pas) * pas) / l));
}
