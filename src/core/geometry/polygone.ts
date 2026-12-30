import { polygonArea, type Pt2 } from './section';

/**
 * POLYGONES d'une face plane : le contour d'une tôle, l'étendue d'une semelle. Convexes
 * ou non, tournés dans un sens ou dans l'autre.
 */

/** Côté d'un polygone, sa normale tournée vers le dehors. */
export interface CotePlan {
  readonly a: Pt2;
  readonly b: Pt2;
  readonly dehors: Pt2;
  /** Rang du sommet d'où il part. */
  readonly rang: number;
}

export const longueur2 = (a: Pt2, b: Pt2): number => Math.hypot(b.y - a.y, b.z - a.z);

export const rectangleDe = (y0: number, y1: number, z0: number, z1: number): Pt2[] => [
  { y: y0, z: z0 },
  { y: y1, z: z0 },
  { y: y1, z: z1 },
  { y: y0, z: z1 },
];

/** Les côtés, dans l'ordre des sommets ; deux sommets confondus n'en font pas un. */
export function cotesDe(poly: readonly Pt2[]): CotePlan[] {
  const sens = polygonArea(poly) < 0 ? -1 : 1;
  return poly.flatMap((a, rang) => {
    const b = poly[(rang + 1) % poly.length] as Pt2;
    const l = longueur2(a, b);
    return l < 0.01 ? [] : [{ a, b, rang, dehors: { y: (sens * (b.z - a.z)) / l, z: (-sens * (b.y - a.y)) / l } }];
  });
}

/** Le point est-il dans le polygone, ou à moins de `marge` de son contour ? */
export function contient(poly: readonly Pt2[], q: Pt2, marge = 0): boolean {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, b] = [poly[i] as Pt2, poly[j] as Pt2];
    if (a.z > q.z !== b.z > q.z && q.y < ((b.y - a.y) * (q.z - a.z)) / (b.z - a.z) + a.y) dedans = !dedans;
    if (marge > 0 && ecartAuSegment(q, a, b) <= marge) return true;
  }
  return dedans;
}

/** D'un point à la matière du polygone ; 0 dedans. */
export const jusquA = (poly: readonly Pt2[], q: Pt2): number => (contient(poly, q) ? 0 : Math.min(...cotesDe(poly).map(({ a, b }) => ecartAuSegment(q, a, b))));

/**
 * Un point au milieu de la matière : `vise` s'il est dedans, sinon le milieu de la plus
 * longue corde menée d'équerre entre deux sommets. ⚠ Le centre d'une équerre en L tombe
 * dans le vide.
 */
export function auCoeur(poly: readonly Pt2[], vise: Pt2): Pt2 {
  if (contient(poly, vise)) return vise;
  let [mieux, longueur] = [vise, 0];
  for (const [le, a] of [['y', 'z'], ['z', 'y']] as const) {
    const niveaux = [...new Set(poly.map((q) => q[a]))].sort((p, q) => p - q);
    for (let i = 1; i < niveaux.length; i++) {
      const h = ((niveaux[i - 1] as number) + (niveaux[i] as number)) / 2;
      const coupes = poly
        .flatMap((p, k) => {
          const q = poly[(k + 1) % poly.length] as Pt2;
          return p[a] > h !== q[a] > h ? [p[le] + ((q[le] - p[le]) * (h - p[a])) / (q[a] - p[a])] : [];
        })
        .sort((p, q) => p - q);
      for (let k = 1; k < coupes.length; k += 2) {
        const [u, v] = [coupes[k - 1] as number, coupes[k] as number];
        if (v - u > longueur) [mieux, longueur] = [le === 'y' ? { y: (u + v) / 2, z: h } : { y: h, z: (u + v) / 2 }, v - u];
      }
    }
  }
  return mieux;
}

function ecartAuSegment(q: Pt2, a: Pt2, b: Pt2): number {
  const l2 = longueur2(a, b) ** 2;
  const t = l2 < 1e-12 ? 0 : Math.max(0, Math.min(1, ((q.y - a.y) * (b.y - a.y) + (q.z - a.z) * (b.z - a.z)) / l2));
  return longueur2(q, { y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z) });
}

/**
 * Ce que `garde` retient du segment a → b, une fois coupé par les côtés d'un polygone.
 * Les bouts de moins d'un millimètre n'en sont pas.
 */
export function morceaux(a: Pt2, b: Pt2, poly: readonly Pt2[], garde: (q: Pt2) => boolean): [Pt2, Pt2][] {
  const l = longueur2(a, b);
  const le = (t: number): Pt2 => ({ y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z) });
  const coupes = [0, 1];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length] as Pt2;
    const det = (b.y - a.y) * (q.z - p.z) - (b.z - a.z) * (q.y - p.y);
    if (Math.abs(det) < 1e-9 * l * longueur2(p, q)) return; // parallèles
    const t = ((p.y - a.y) * (q.z - p.z) - (p.z - a.z) * (q.y - p.y)) / det;
    if (t > 0 && t < 1) coupes.push(t);
  });
  coupes.sort((x, y) => x - y);
  const gardes: [number, number][] = [];
  for (let i = 1; i < coupes.length; i++) {
    const [t0, t1] = [coupes[i - 1] as number, coupes[i] as number];
    if ((t1 - t0) * l < 1e-3 || !garde(le((t0 + t1) / 2))) continue;
    const dernier = gardes[gardes.length - 1];
    if (dernier && (t0 - dernier[1]) * l < 0.01) dernier[1] = t1;
    else gardes.push([t0, t1]);
  }
  return gardes.filter(([t0, t1]) => (t1 - t0) * l > 1).map(([t0, t1]) => [le(t0), le(t1)]);
}
