import { flattenArc } from './hatch';
import type { EntiteDessin } from './retouches';
import { pt, type DrawEntity, type Pt } from './scene';

/**
 * COINS — arrondir ou abattre l'angle de deux traits.
 *
 * Chaque trait est pris d'un côté du coin, et c'est ce côté-là que l'on garde : il
 * s'allonge jusqu'au coin, ou s'y arrête. ⚠ Tout est en millimètres papier.
 */

type Arc = Extract<DrawEntity, { kind: 'arc' }>;
type Polyligne = Extract<DrawEntity, { kind: 'polyligne' }>;

/** Un arrondi — d'un rayon nul, c'est un angle vif —, ou un pan coupé. */
export type Coupe = { readonly rayon: number } | { readonly d1: number; readonly d2: number };

/** Un trait, et l'endroit où il a été pris. */
export interface Prise {
  readonly e: EntiteDessin;
  readonly p: Pt;
}

export interface Coin {
  readonly premier: EntiteDessin;
  /** `null` si les deux côtés étaient ceux d'une même polyligne : elle porte son coin. */
  readonly second: EntiteDessin | null;
  /** L'arc ou le pan entre les deux ; `null` pour un angle vif. */
  readonly entre: EntiteDessin | null;
}

/** Pourquoi le coin ne se fait pas. */
export type RefusDeCoin = 'nature' | 'fermee' | 'voisins' | 'paralleles' | 'alignes' | 'trop-grand';

/** Flèche des arrondis d'une polyligne, qui n'est faite que de segments (mm papier). */
const FLECHE = 0.01;
const EPS = 1e-9;

const sous = (a: Pt, b: Pt): Pt => pt(a.x - b.x, a.y - b.y);
const plus = (a: Pt, u: Pt, t: number): Pt => pt(a.x + t * u.x, a.y + t * u.y);
const scalaire = (a: Pt, b: Pt): number => a.x * b.x + a.y * b.y;
const croix = (a: Pt, b: Pt): number => a.x * b.y - a.y * b.x;
const distance = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
const unitaire = (a: Pt): Pt => pt(a.x / Math.hypot(a.x, a.y), a.y / Math.hypot(a.x, a.y));

/* ------------------------------------------------------------------ */
/* Le coin lui-même                                                    */
/* ------------------------------------------------------------------ */

interface Taille {
  /** Où les deux côtés s'arrêtent. */
  readonly q1: Pt;
  readonly q2: Pt;
  /** De combien chacun recule depuis le sommet. */
  readonly recul1: number;
  readonly recul2: number;
  readonly arc: Pick<Arc, 'c' | 'r' | 'a0' | 'a1'> | null;
}

/** Taille l'angle en `x`, entre deux côtés partant vers `u1` et `u2`. */
function tailler(x: Pt, u1: Pt, u2: Pt, c: Coupe): Taille | null {
  const angle = Math.atan2(Math.abs(croix(u1, u2)), scalaire(u1, u2));
  if (angle < 1e-6 || angle > Math.PI - 1e-6) return null;
  if ('d1' in c) return { q1: plus(x, u1, c.d1), q2: plus(x, u2, c.d2), recul1: c.d1, recul2: c.d2, arc: null };
  const recul = c.rayon / Math.tan(angle / 2);
  const [q1, q2] = [plus(x, u1, recul), plus(x, u2, recul)];
  if (c.rayon < EPS) return { q1, q2, recul1: 0, recul2: 0, arc: null };
  const centre = plus(x, unitaire(pt(u1.x + u2.x, u1.y + u2.y)), c.rayon / Math.sin(angle / 2));
  return { q1, q2, recul1: recul, recul2: recul, arc: arcEntre(centre, c.rayon, q1, q2) };
}

/** Le plus court des deux arcs de `q1` à `q2`. */
function arcEntre(c: Pt, r: number, q1: Pt, q2: Pt): Taille['arc'] {
  const a0 = Math.atan2(q1.y - c.y, q1.x - c.x);
  let v = Math.atan2(q2.y - c.y, q2.x - c.x) - a0;
  if (v > Math.PI) v -= 2 * Math.PI;
  if (v < -Math.PI) v += 2 * Math.PI;
  return { c, r, a0, a1: a0 + v };
}

/* ------------------------------------------------------------------ */
/* Entre deux traits                                                   */
/* ------------------------------------------------------------------ */

/** Le côté d'un trait qui mène au coin. */
interface Cote {
  readonly a: Pt;
  readonly b: Pt;
  /** L'entité dont on garde le côté du segment qui va vers `b`, ou vers `a`, arrêtée en `q`. */
  readonly arreter: (versB: boolean, q: Pt) => EntiteDessin;
}

/** Rang du segment pris. */
export function segmentPris(e: Polyligne, p: Pt): number {
  let [rang, mieux] = [0, Infinity];
  const n = e.points.length;
  for (let i = 0; i < (e.fermee ? n : n - 1); i++) {
    const [a, b] = [e.points[i] as Pt, e.points[(i + 1) % n] as Pt];
    const r = sous(b, a);
    const l2 = scalaire(r, r);
    const t = l2 < EPS ? 0 : Math.min(1, Math.max(0, scalaire(sous(p, a), r) / l2));
    const d = distance(p, plus(a, r, t));
    if (d < mieux) [rang, mieux] = [i, d];
  }
  return rang;
}

function coteDe({ e, p }: Prise): Cote | RefusDeCoin {
  if (e.kind === 'ligne') return { a: e.a, b: e.b, arreter: (versB, q) => (versB ? { ...e, a: q } : { ...e, b: q }) };
  if (e.kind !== 'polyligne' || e.points.length < 2) return 'nature';
  // ⚠ Une polyligne fermée n'a pas de bout à amener au coin.
  if (e.fermee) return 'fermee';
  const i = segmentPris(e, p);
  return {
    a: e.points[i] as Pt,
    b: e.points[i + 1] as Pt,
    arreter: (versB, q) => ({ ...e, points: versB ? [q, ...e.points.slice(i + 1)] : [...e.points.slice(0, i + 1), q] }),
  };
}

/** Le coin de deux traits, ou la raison pour laquelle il ne se fait pas. */
export function auCoin(p1: Prise, p2: Prise, coupe: Coupe): Coin | RefusDeCoin {
  if (p1.e === p2.e) return coinInterieur(p1, p2.p, coupe);
  const [c1, c2] = [coteDe(p1), coteDe(p2)];
  if (typeof c1 === 'string') return c1;
  if (typeof c2 === 'string') return c2;
  const [r1, r2] = [sous(c1.b, c1.a), sous(c2.b, c2.a)];
  const [l1, l2] = [Math.hypot(r1.x, r1.y), Math.hypot(r2.x, r2.y)];
  if (l1 < EPS || l2 < EPS) return 'nature';
  const den = croix(r1, r2);
  if (Math.abs(den) < 1e-9 * l1 * l2) return entreParalleles(c1, c2, p1, coupe);
  const x = plus(c1.a, r1, croix(sous(c2.a, c1.a), r2) / den);
  // Du côté où l'on a cliqué, vu du coin.
  const [versB1, versB2] = [scalaire(sous(p1.p, x), r1) >= 0, scalaire(sous(p2.p, x), r2) >= 0];
  const [g1, g2] = [versB1 ? c1.b : c1.a, versB2 ? c2.b : c2.a];
  if (distance(g1, x) < EPS || distance(g2, x) < EPS) return 'trop-grand';
  const t = tailler(x, unitaire(sous(g1, x)), unitaire(sous(g2, x)), coupe);
  if (!t) return 'paralleles';
  if (t.recul1 > distance(g1, x) - EPS || t.recul2 > distance(g2, x) - EPS) return 'trop-grand';
  const { layer } = p1.e;
  return {
    premier: c1.arreter(versB1, t.q1),
    second: c2.arreter(versB2, t.q2),
    entre: t.arc ? { kind: 'arc', ...t.arc, layer } : t.recul1 + t.recul2 > EPS ? { kind: 'ligne', a: t.q1, b: t.q2, layer } : null,
  };
}

/**
 * Deux traits parallèles se rejoignent par un demi-cercle, de leur écart pour diamètre
 * et quel que soit le rayon réglé : c'est ainsi que se ferme un trou oblong.
 */
function entreParalleles(c1: Cote, c2: Cote, { e, p }: Prise, coupe: Coupe): Coin | RefusDeCoin {
  if ('d1' in coupe) return 'paralleles';
  const u = unitaire(sous(c1.b, c1.a));
  // Le bout du premier, du côté du clic, fixe la place du demi-cercle.
  const versB = scalaire(sous(p, c1.a), u) < scalaire(sous(c1.b, c1.a), u) / 2;
  const q1 = versB ? c1.a : c1.b;
  const q2 = plus(c2.a, u, scalaire(sous(q1, c2.a), u));
  const r = distance(q1, q2) / 2;
  if (r < 1e-6) return 'alignes';
  // Le second garde son bout le plus loin de là, du même côté que le premier.
  const s = versB ? 1 : -1;
  const [ta, tb] = [c2.a, c2.b].map((q) => s * scalaire(sous(q, q1), u)) as [number, number];
  if (Math.max(ta, tb) < EPS) return 'trop-grand';
  const c = pt((q1.x + q2.x) / 2, (q1.y + q2.y) / 2);
  const a0 = Math.atan2(q1.y - c.y, q1.x - c.x);
  // Le demi-cercle bombe vers le dehors, à l'opposé des traits.
  const sens = croix(sous(q1, c), plus(pt(0, 0), u, -s)) > 0 ? 1 : -1;
  return { premier: c1.arreter(versB, q1), second: c2.arreter(tb > ta, q2), entre: { kind: 'arc', c, r, a0, a1: a0 + sens * Math.PI, layer: e.layer } };
}

/* ------------------------------------------------------------------ */
/* Dans une polyligne                                                  */
/* ------------------------------------------------------------------ */

/** Ce qui remplace le sommet d'une polyligne. */
const contour = (t: Taille): readonly Pt[] => (t.arc ? flattenArc(t.arc.c, t.arc.r, t.arc.a0, t.arc.a1, FLECHE) : t.recul1 + t.recul2 > EPS ? [t.q1, t.q2] : [t.q1]);

/** La taille du sommet `i`, et la longueur de ses deux côtés. */
function auSommet(e: Polyligne, i: number, coupe: Coupe): Taille | null {
  const n = e.points.length;
  const [avant, x, apres] = [e.points[(i + n - 1) % n] as Pt, e.points[i] as Pt, e.points[(i + 1) % n] as Pt];
  if (distance(avant, x) < EPS || distance(apres, x) < EPS) return null;
  return tailler(x, unitaire(sous(avant, x)), unitaire(sous(apres, x)), coupe);
}

function coinInterieur(p1: Prise, p2: Pt, coupe: Coupe): Coin | RefusDeCoin {
  const { e } = p1;
  if (e.kind !== 'polyligne') return 'voisins';
  const n = e.points.length;
  const [i, j] = [segmentPris(e, p1.p), segmentPris(e, p2)];
  // Le sommet commun est le départ du second des deux côtés.
  const k = (i + 1) % n === j ? j : (j + 1) % n === i ? i : -1;
  if (k < 0 || (!e.fermee && k === 0)) return 'voisins';
  // Les deux distances d'un pan suivent l'ordre des clics.
  const t = auSommet(e, k, k === j || !('d1' in coupe) ? coupe : { d1: coupe.d2, d2: coupe.d1 });
  if (!t) return 'alignes';
  const cote = (a: number, b: number): number => distance(e.points[a] as Pt, e.points[b] as Pt);
  if (t.recul1 > cote((k + n - 1) % n, k) - EPS || t.recul2 > cote(k, (k + 1) % n) - EPS) return 'trop-grand';
  return { premier: { ...e, points: [...e.points.slice(0, k), ...contour(t), ...e.points.slice(k + 1)] }, second: null, entre: null };
}

/**
 * Tous les angles d'une polyligne à la fois. Un côté trop court pour porter les deux
 * coins qui s'y touchent garde son angle, comme en DAO ; `faits` compte les autres.
 */
export function tousLesCoins(e: Polyligne, coupe: Coupe): { readonly entite: Polyligne; readonly faits: number } {
  const n = e.points.length;
  const tailles = e.points.map((_, i) => (e.fermee || (i > 0 && i < n - 1) ? auSommet(e, i, coupe) : null));
  const garde = tailles.map((t, i): Taille | null => {
    if (!t) return null;
    const [av, ap] = [(i + n - 1) % n, (i + 1) % n];
    const place = (a: number, b: number): number => distance(e.points[a] as Pt, e.points[b] as Pt) + EPS;
    return t.recul1 + (tailles[av]?.recul2 ?? 0) <= place(av, i) && t.recul2 + (tailles[ap]?.recul1 ?? 0) <= place(i, ap) ? t : null;
  });
  const points = e.points.flatMap((p, i) => {
    const t = garde[i];
    return t ? contour(t) : [p];
  });
  return { entite: { ...e, points }, faits: garde.filter((t) => t !== null).length };
}
