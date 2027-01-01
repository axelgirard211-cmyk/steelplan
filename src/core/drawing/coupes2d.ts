import { segmentsDe } from './geometrie2d';
import type { EntiteDessin } from './retouches';
import { pt, type DrawEntity, type Pt } from './scene';

/**
 * COUPES — ajuster, prolonger, couper une ligne, une polyligne, un arc ou un cercle.
 *
 * Chacune de ces courbes se parcourt : on y repère un point par son abscisse, on
 * cherche les abscisses où d'autres traits la croisent, et l'on en garde des
 * morceaux. ⚠ Tout est en millimètres papier.
 */

const EPS = 1e-9;
const TOUR = 2 * Math.PI;
/** Deux abscisses plus proches que cela n'en font qu'une. */
const MEME = 1e-6;

const sous = (a: Pt, b: Pt): Pt => pt(a.x - b.x, a.y - b.y);
const croix = (a: Pt, b: Pt): number => a.x * b.y - a.y * b.x;
const entre = (a: Pt, b: Pt, t: number): Pt => pt(a.x + t * (b.x - a.x), a.y + t * (b.y - a.y));
const distance = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/* ------------------------------------------------------------------ */
/* Croisements                                                         */
/* ------------------------------------------------------------------ */

/** Ce qui coupe, réduit à des segments et à des cercles ou arcs. */
interface Coupants {
  readonly segments: readonly (readonly [Pt, Pt])[];
  readonly ronds: readonly { readonly c: Pt; readonly r: number; readonly arc: { readonly a0: number; readonly a1: number } | null }[];
}

function coupants(traits: readonly DrawEntity[]): Coupants {
  const segments: (readonly [Pt, Pt])[] = [];
  const ronds: Coupants['ronds'][number][] = [];
  for (const e of traits) {
    if (e.kind === 'ligne') segments.push([e.a, e.b]);
    else if (e.kind === 'polyligne') segments.push(...segmentsDe(e.points, e.fermee));
    else if (e.kind === 'cercle') ronds.push({ c: e.c, r: e.r, arc: null });
    else if (e.kind === 'arc') ronds.push({ c: e.c, r: e.r, arc: { a0: e.a0, a1: e.a1 } });
  }
  return { segments, ronds };
}

/** Position d'un angle dans un arc, de 0 à 1 dans son sens, ou `null` s'il n'y est pas. */
export function dansLArc(angle: number, { a0, a1 }: { readonly a0: number; readonly a1: number }): number | null {
  const v = a1 - a0;
  let d = (angle - a0) * Math.sign(v || 1);
  d -= Math.floor((d + MEME) / TOUR) * TOUR;
  const t = d / (Math.abs(v) || 1);
  return t <= 1 + MEME ? t : null;
}

/** Abscisses où la DROITE a→b (0 en a, 1 en b) croise ces traits, chacun dans ses bornes. */
export function coupuresDeLaDroite(a: Pt, b: Pt, traits: readonly DrawEntity[]): number[] {
  const { segments, ronds } = coupants(traits);
  const r = sous(b, a);
  const out: number[] = [];
  for (const [c, d] of segments) {
    const s = sous(d, c);
    const den = croix(r, s);
    if (Math.abs(den) < EPS) continue;
    const u = croix(sous(c, a), r) / den;
    if (u >= -EPS && u <= 1 + EPS) out.push(croix(sous(c, a), s) / den);
  }
  for (const { c, r: rayon, arc } of ronds) {
    // |a + t r − c|² = rayon²
    const f = sous(a, c);
    const A = r.x * r.x + r.y * r.y;
    const B = 2 * (f.x * r.x + f.y * r.y);
    const disc = B * B - 4 * A * (f.x * f.x + f.y * f.y - rayon * rayon);
    if (disc < 0 || A < EPS) continue;
    for (const t of [(-B - Math.sqrt(disc)) / (2 * A), (-B + Math.sqrt(disc)) / (2 * A)]) {
      const p = entre(a, b, t);
      if (!arc || dansLArc(Math.atan2(p.y - c.y, p.x - c.x), arc) !== null) out.push(t);
    }
  }
  return out;
}

/** Angles où ce cercle croise ces traits. */
export function coupuresDuCercle(c: Pt, r: number, traits: readonly DrawEntity[]): number[] {
  const { segments, ronds } = coupants(traits);
  const out: number[] = [];
  const cercle: DrawEntity = { kind: 'cercle', c, r, layer: 'contour' };
  for (const [a, b] of segments) {
    for (const t of coupuresDeLaDroite(a, b, [cercle])) {
      if (t < -EPS || t > 1 + EPS) continue;
      const p = entre(a, b, t);
      out.push(Math.atan2(p.y - c.y, p.x - c.x));
    }
  }
  for (const o of ronds) {
    const d = distance(c, o.c);
    if (d < EPS || d > r + o.r || d < Math.abs(r - o.r)) continue;
    const vers = Math.atan2(o.c.y - c.y, o.c.x - c.x);
    const ecart = Math.acos(Math.max(-1, Math.min(1, (d * d + r * r - o.r * o.r) / (2 * d * r))));
    for (const angle of [vers - ecart, vers + ecart]) {
      const p = pt(c.x + r * Math.cos(angle), c.y + r * Math.sin(angle));
      if (!o.arc || dansLArc(Math.atan2(p.y - o.c.y, p.x - o.c.x), o.arc) !== null) out.push(angle);
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Une courbe que l'on parcourt                                        */
/* ------------------------------------------------------------------ */

interface Courbe {
  /** Abscisse de la fin ; celle du début est 0. */
  readonly fin: number;
  /** Elle revient à son départ. */
  readonly fermee: boolean;
  /** Abscisse du point de la courbe le plus proche de `p`. */
  abscisse(p: Pt): number;
  croisements(traits: readonly DrawEntity[]): number[];
  /** Le morceau de `t0` à `t1` ; sur une courbe fermée, il peut passer par le départ. */
  morceau(t0: number, t1: number): EntiteDessin;
}

function courbeDe(e: EntiteDessin): Courbe | null {
  switch (e.kind) {
    case 'ligne':
      return {
        fin: 1,
        fermee: false,
        abscisse: (p) => borner(projeter(e.a, e.b, p)),
        croisements: (l) => coupuresDeLaDroite(e.a, e.b, l),
        morceau: (t0, t1) => ({ ...e, a: t0 <= 0 ? e.a : entre(e.a, e.b, t0), b: t1 >= 1 ? e.b : entre(e.a, e.b, t1) }),
      };
    case 'polyligne': {
      const cotes = segmentsDe(e.points, e.fermee);
      const n = cotes.length;
      if (n === 0) return null;
      const point = (t: number): Pt => {
        const i = Math.min(n - 1, Math.floor(t));
        const [a, b] = cotes[i] as readonly [Pt, Pt];
        return entre(a, b, t - i);
      };
      return {
        fin: n,
        fermee: e.fermee,
        abscisse: (p) => {
          let [mieux, dMin] = [0, Infinity];
          cotes.forEach(([a, b], i) => {
            const t = borner(projeter(a, b, p));
            const d = distance(p, entre(a, b, t));
            if (d < dMin) [mieux, dMin] = [i + t, d];
          });
          return mieux;
        },
        croisements: (l) => cotes.flatMap(([a, b], i) => coupuresDeLaDroite(a, b, l).flatMap((t) => (t >= -EPS && t <= 1 + EPS ? [i + borner(t)] : []))),
        morceau: (t0, t1) => {
          const points = [point(t0 % n)];
          for (let i = Math.floor(t0 + MEME) + 1; i < t1 - MEME; i++) points.push((cotes[i % n] as readonly [Pt, Pt])[0]);
          points.push(point(t1 > n ? t1 - n : t1));
          return { ...e, points, fermee: false };
        },
      };
    }
    case 'cercle':
      return {
        fin: TOUR,
        fermee: true,
        abscisse: (p) => tour(Math.atan2(p.y - e.c.y, p.x - e.c.x)),
        croisements: (l) => coupuresDuCercle(e.c, e.r, l).map(tour),
        morceau: (t0, t1) => ({ kind: 'arc', c: e.c, r: e.r, a0: t0, a1: t1, layer: e.layer }),
      };
    case 'arc': {
      const v = e.a1 - e.a0;
      return {
        fin: 1,
        fermee: false,
        abscisse: (p) => {
          const t = dansLArc(Math.atan2(p.y - e.c.y, p.x - e.c.x), e);
          if (t !== null) return borner(t);
          const bout = (a: number): number => distance(p, pt(e.c.x + e.r * Math.cos(a), e.c.y + e.r * Math.sin(a)));
          return bout(e.a0) <= bout(e.a1) ? 0 : 1;
        },
        croisements: (l) => coupuresDuCercle(e.c, e.r, l).flatMap((a) => dansLArc(a, e) ?? []),
        morceau: (t0, t1) => ({ ...e, a0: e.a0 + t0 * v, a1: e.a0 + t1 * v }),
      };
    }
    default:
      return null;
  }
}

const borner = (t: number): number => Math.min(1, Math.max(0, t));
const tour = (a: number): number => a - Math.floor(a / TOUR) * TOUR;

/** Abscisse de la projection de `p` sur la droite a→b. */
function projeter(a: Pt, b: Pt, p: Pt): number {
  const r = sous(b, a);
  const l2 = r.x * r.x + r.y * r.y;
  return l2 < EPS ? 0 : ((p.x - a.x) * r.x + (p.y - a.y) * r.y) / l2;
}

/** Peut-on l'ajuster, la couper ? */
export const estUneCourbe = (e: EntiteDessin): boolean => courbeDe(e) !== null;

/* ------------------------------------------------------------------ */
/* Ajuster, prolonger, couper                                          */
/* ------------------------------------------------------------------ */

/** Le tronçon où tombe le clic, entre les deux traits qui l'encadrent ; `null` si rien ne le délimite. */
function troncon(c: Courbe, clic: Pt, autres: readonly DrawEntity[]): readonly [number, number] | null {
  const ts = [...new Set(c.croisements(autres))].sort((x, y) => x - y).filter((t, i, l) => i === 0 || t - (l[i - 1] as number) > MEME);
  const tc = c.abscisse(clic);
  if (c.fermee) {
    // Un tour n'a ni début ni fin : il faut deux traits pour y délimiter un tronçon.
    const nets = ts.length > 1 && (ts[0] as number) + c.fin - (ts[ts.length - 1] as number) <= MEME ? ts.slice(0, -1) : ts;
    if (nets.length < 2) return null;
    const apres = nets.find((t) => t > tc);
    const avant = [...nets].reverse().find((t) => t <= tc);
    return avant === undefined ? [nets[nets.length - 1] as number, (nets[0] as number) + c.fin] : [avant, apres ?? (nets[0] as number) + c.fin];
  }
  const dedans = ts.filter((t) => t > MEME && t < c.fin - MEME);
  if (dedans.length === 0) return null;
  return [Math.max(0, ...dedans.filter((t) => t < tc)), Math.min(c.fin, ...dedans.filter((t) => t > tc))];
}

/**
 * AJUSTER : retire le tronçon cliqué, entre les deux traits qui l'encadrent. Rend
 * les morceaux qui restent, ou `null` si aucun trait ne le délimite.
 */
export function ajuster(e: EntiteDessin, clic: Pt, autres: readonly DrawEntity[]): EntiteDessin[] | null {
  const c = courbeDe(e);
  const t = c && troncon(c, clic, autres);
  if (!c || !t) return null;
  const [de, a] = t;
  // Sur un tour, il reste ce qui va de la fin du tronçon à son début.
  if (c.fermee) return [a >= c.fin ? c.morceau(a - c.fin, de) : c.morceau(a, de + c.fin)];
  return [...(de > MEME ? [c.morceau(0, de)] : []), ...(a < c.fin - MEME ? [c.morceau(a, c.fin)] : [])];
}

/** Ce qu'ajuster ici retirerait : l'écran le montre avant que l'on clique. */
export function aRetirer(e: EntiteDessin, clic: Pt, autres: readonly DrawEntity[]): EntiteDessin | null {
  const c = courbeDe(e);
  const t = c && troncon(c, clic, autres);
  return c && t ? c.morceau(...t) : null;
}

/**
 * PROLONGER : allonge par le bout le plus proche du clic, jusqu'au premier trait
 * rencontré ; `null` s'il n'y en a aucun, ou si la courbe n'a pas de bout.
 */
export function prolonger(e: EntiteDessin, clic: Pt, autres: readonly DrawEntity[]): EntiteDessin | null {
  if (e.kind === 'arc') return prolongerLArc(e, clic, autres);
  if (e.kind !== 'ligne' && (e.kind !== 'polyligne' || e.fermee || e.points.length < 2)) return null;
  const l = e.kind === 'ligne' ? [e.a, e.b] : e.points;
  const c = courbeDe(e) as Courbe;
  const versLaFin = c.abscisse(clic) >= c.fin / 2;
  // Du sommet voisin vers le bout : le premier croisement au-delà de 1 est celui que l'on cherche.
  const [voisin, bout] = versLaFin ? [l[l.length - 2] as Pt, l[l.length - 1] as Pt] : [l[1] as Pt, l[0] as Pt];
  const t = Math.min(...coupuresDeLaDroite(voisin, bout, autres).filter((x) => x > 1 + MEME));
  if (!Number.isFinite(t)) return null;
  const p = entre(voisin, bout, t);
  if (e.kind === 'ligne') return versLaFin ? { ...e, b: p } : { ...e, a: p };
  return { ...e, points: versLaFin ? [...l.slice(0, -1), p] : [p, ...l.slice(1)] };
}

function prolongerLArc(e: Extract<DrawEntity, { kind: 'arc' }>, clic: Pt, autres: readonly DrawEntity[]): EntiteDessin | null {
  const sens = Math.sign(e.a1 - e.a0) || 1;
  const versLaFin = (courbeDe(e) as Courbe).abscisse(clic) >= 0.5;
  // Au-delà du bout, dans le sens où l'on allonge, jusqu'à retrouver l'autre bout.
  const [de, dir] = versLaFin ? [e.a1, sens] : [e.a0, -sens];
  const reste = TOUR - Math.abs(e.a1 - e.a0);
  const pas = Math.min(...coupuresDuCercle(e.c, e.r, autres).map((a) => tour((a - de) * dir)).filter((x) => x > MEME && x < reste - MEME));
  if (!Number.isFinite(pas)) return null;
  return versLaFin ? { ...e, a1: de + dir * pas } : { ...e, a0: de + dir * pas };
}

/** Ce que `couper` entre ces deux points retirerait. */
export function entreDeux(e: EntiteDessin, p: Pt, q: Pt): EntiteDessin | null {
  const c = courbeDe(e);
  if (!c) return null;
  const [t0, t1] = [c.abscisse(p), c.abscisse(q)];
  if (Math.abs(t1 - t0) <= MEME) return null;
  return c.fermee ? c.morceau(t0, t1 > t0 ? t1 : t1 + c.fin) : c.morceau(Math.min(t0, t1), Math.max(t0, t1));
}

/**
 * COUPER : retire ce qui est entre deux points ; un seul point, et la courbe se
 * sépare là sans rien perdre. `null` si rien ne change, ou si un cercle n'est coupé
 * qu'en un point — il n'aurait plus ni début ni fin.
 */
export function couper(e: EntiteDessin, p: Pt, q: Pt | null): EntiteDessin[] | null {
  const c = courbeDe(e);
  if (!c) return null;
  const t0 = c.abscisse(p);
  const t1 = q ? c.abscisse(q) : t0;
  if (c.fermee) {
    if (Math.abs(t1 - t0) <= MEME) return e.kind === 'cercle' ? null : [c.morceau(t0, t0 + c.fin)];
    // Du premier point au second, dans le sens du parcours : c'est ce qui s'en va.
    return [t1 > t0 ? c.morceau(t1, t0 + c.fin) : c.morceau(t1, t0)];
  }
  const [a, b] = [Math.min(t0, t1), Math.max(t0, t1)];
  const l: EntiteDessin[] = [];
  if (a > MEME) l.push(c.morceau(0, a));
  if (b < c.fin - MEME) l.push(c.morceau(b, c.fin));
  return l.length === 1 && b - a <= MEME ? null : l;
}
