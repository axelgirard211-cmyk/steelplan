import { coupuresDeLaDroite, coupuresDuCercle, dansLArc } from './coupes2d';
import { distanceAuSegment, intersectionSegments, segmentDe, segmentsDe } from './geometrie2d';
import type { EntiteDessin } from './retouches';
import { pt, type DrawEntity, type Pt } from './scene';

/**
 * VISEUR — le point que l'on désigne sur une planche.
 *
 * La main vise à deux millimètres près ; le dessin, lui, a des bouts, des centres,
 * des croisements. Le pointeur s'y prend, ou suit une direction depuis le dernier
 * point donné. ⚠ Tout est en millimètres papier : la portée, qui se règle en pixels,
 * arrive déjà convertie.
 */
export type NatureSurLaPlanche = 'extremite' | 'milieu' | 'centre' | 'intersection' | 'quadrant' | 'insertion' | 'perpendiculaire' | 'proche' | 'libre';

export const LIBELLE_NATURE_2D: Readonly<Record<NatureSurLaPlanche, string>> = {
  extremite: 'Extrémité',
  milieu: 'Milieu',
  centre: 'Centre',
  intersection: 'Intersection',
  quadrant: 'Quadrant',
  insertion: 'Point d’insertion',
  perpendiculaire: 'Perpendiculaire',
  proche: 'Sur le trait',
  libre: '',
};

/** Une direction que suit le pointeur, depuis le dernier point. */
export interface Suivi {
  /** Unitaire. */
  readonly dir: Pt;
  readonly nom: string;
}

export const HORIZONTALE: Suivi = { dir: pt(1, 0), nom: 'horizontale' };
export const VERTICALE: Suivi = { dir: pt(0, 1), nom: 'verticale' };

export interface PointVise {
  readonly p: Pt;
  readonly nature: NatureSurLaPlanche;
  readonly suivi: Suivi | null;
}

export interface Quete {
  /** D'où partent les distances et les directions. */
  readonly base: Pt | null;
  readonly accrochage: boolean;
  /** N'aller qu'à l'horizontale ou à la verticale. */
  readonly ortho: boolean;
  /** Direction tenue, quoi que montre la main. */
  readonly verrou: Suivi | null;
  /** Directions à suivre, en plus de l'horizontale et de la verticale. */
  readonly axes: readonly Suivi[];
  /** Portée de l'accrochage (mm papier). */
  readonly portee: number;
}

/** Au-delà, chercher tous les croisements coûterait plus qu'il n'aiderait. */
const CROISEMENTS_MAXI = 60;
/** On suit une direction, ou un trait, de plus près que l'on ne se prend à un point. */
const DE_PRES = 0.6;

const plus = (a: Pt, u: Pt, t: number): Pt => pt(a.x + t * u.x, a.y + t * u.y);
const distance = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
/** Abscisse de la projection de `p`, le long d'une direction depuis `o`. */
const lelong = (o: Pt, u: Pt, p: Pt): number => (p.x - o.x) * u.x + (p.y - o.y) * u.y;

/** Direction de `a` vers `b`, ou `null` s'ils se confondent. */
export function direction(a: Pt, b: Pt): Pt | null {
  const l = distance(a, b);
  return l < 1e-9 ? null : pt((b.x - a.x) / l, (b.y - a.y) / l);
}

/** Direction d'un trait à l'endroit de ce point : celle du côté le plus proche, ou de la tangente. */
export function directionAu(e: EntiteDessin, p: Pt): Pt | null {
  if (e.kind === 'cercle' || e.kind === 'arc') {
    const u = direction(e.c, p);
    return u && pt(-u.y, u.x);
  }
  const s = segmentDe(e, p);
  return s && direction(...s);
}

/** Le point désigné par `p`, parmi ces traits proches de lui. */
export function viser(p: Pt, traits: readonly DrawEntity[], q: Quete): PointVise {
  const prise = q.accrochage ? accrocher(p, traits, q.portee, q.base) : null;
  if (q.base && q.verrou) return lePlusPres(p, prise, q.base, q.verrou, traits, q);
  if (prise) return { ...prise, suivi: q.base && suivie(q, prise.p, 1e-6) };
  if (!q.base) return surLeTrait(p, traits, q) ?? { p, nature: 'libre', suivi: null };
  if (q.ortho) return lePlusPres(p, null, q.base, Math.abs(p.x - q.base.x) >= Math.abs(p.y - q.base.y) ? HORIZONTALE : VERTICALE, traits, q);
  const suivi = distance(p, q.base) > q.portee ? suivie(q, p, q.portee * DE_PRES) : null;
  if (suivi) return lePlusPres(p, null, q.base, suivi, traits, q);
  return surLeTrait(p, traits, q) ?? { p, nature: 'libre', suivi: null };
}

/** La direction, partant de la base, qui passe à moins de `ecart` de ce point. */
function suivie({ base, axes }: Quete, p: Pt, ecart: number): Suivi | null {
  if (!base) return null;
  for (const s of [HORIZONTALE, VERTICALE, ...axes]) if (Math.abs((p.x - base.x) * s.dir.y - (p.y - base.y) * s.dir.x) <= ecart) return s;
  return null;
}

/** Sur une direction suivie : à la hauteur du point accroché, sinon là où elle croise un trait, sinon en face de la main. */
function lePlusPres(p: Pt, prise: PointAccroche | null, base: Pt, suivi: Suivi, traits: readonly DrawEntity[], { accrochage, portee }: Quete): PointVise {
  const { dir } = suivi;
  if (prise) return { p: plus(base, dir, lelong(base, dir, prise.p)), nature: prise.nature, suivi };
  const t = lelong(base, dir, p);
  if (accrochage) {
    let mieux: number | null = null;
    for (const x of coupuresDeLaDroite(base, plus(base, dir, 1), traits)) {
      if (Math.abs(x) > 1e-6 && distance(plus(base, dir, x), p) <= portee && (mieux === null || Math.abs(x - t) < Math.abs(mieux - t))) mieux = x;
    }
    if (mieux !== null) return { p: plus(base, dir, mieux), nature: 'intersection', suivi };
  }
  return { p: plus(base, dir, t), nature: 'libre', suivi };
}

/** Le point d'un trait le plus proche du pointeur, si celui-ci est presque dessus. */
function surLeTrait(p: Pt, traits: readonly DrawEntity[], { accrochage, portee }: Quete): PointVise | null {
  if (!accrochage) return null;
  let [mieux, dMin]: [Pt | null, number] = [null, portee * DE_PRES];
  for (const t of traits) {
    for (const q of aplomb(t, p)) {
      const d = distance(q, p);
      if (d < dMin) [mieux, dMin] = [q, d];
    }
  }
  return mieux && { p: mieux, nature: 'proche', suivi: null };
}

/** Les pieds des perpendiculaires abaissées de `o` sur un trait, là où ils tombent dedans. */
function aplomb(t: DrawEntity, o: Pt): Pt[] {
  if (t.kind === 'cercle' || t.kind === 'arc') {
    const a = Math.atan2(o.y - t.c.y, o.x - t.c.x);
    return distance(o, t.c) < 1e-9 ? [] : [a, a + Math.PI].filter((x) => t.kind === 'cercle' || dansLArc(x, t) !== null).map((x) => surLeCercle(t.c, t.r, x));
  }
  const l = t.kind === 'ligne' ? [[t.a, t.b] as const] : t.kind === 'polyligne' ? segmentsDe(t.points, t.fermee) : [];
  return l.flatMap(([a, b]) => {
    const u = direction(a, b);
    if (!u) return [];
    const x = lelong(a, u, o);
    return x >= -1e-9 && x <= distance(a, b) + 1e-9 ? [plus(a, u, x)] : [];
  });
}

const surLeCercle = (c: Pt, r: number, a: number): Pt => pt(c.x + r * Math.cos(a), c.y + r * Math.sin(a));

/* ------------------------------------------------------------------ */
/* Accrochage                                                          */
/* ------------------------------------------------------------------ */

export interface PointAccroche {
  readonly p: Pt;
  readonly nature: NatureSurLaPlanche;
}

/** Points remarquables d'une entité, ceux où se prend le pointeur. */
export function pointsRemarquables(e: DrawEntity): PointAccroche[] {
  const milieu = (a: Pt, b: Pt): PointAccroche => ({ p: pt((a.x + b.x) / 2, (a.y + b.y) / 2), nature: 'milieu' });
  switch (e.kind) {
    case 'ligne':
      return [{ p: e.a, nature: 'extremite' }, { p: e.b, nature: 'extremite' }, milieu(e.a, e.b)];
    case 'polyligne':
      return [...e.points.map((p) => ({ p, nature: 'extremite' as const })), ...segmentsDe(e.points, e.fermee).map(([a, b]) => milieu(a, b))];
    case 'cercle':
      return [
        { p: e.c, nature: 'centre' },
        ...[0, 1, 2, 3].map((k) => ({ p: surLeCercle(e.c, e.r, (k * Math.PI) / 2), nature: 'quadrant' as const })),
      ];
    case 'arc':
      return [
        { p: e.c, nature: 'centre' },
        { p: surLeCercle(e.c, e.r, e.a0), nature: 'extremite' },
        { p: surLeCercle(e.c, e.r, e.a1), nature: 'extremite' },
        { p: surLeCercle(e.c, e.r, (e.a0 + e.a1) / 2), nature: 'milieu' },
      ];
    case 'texte':
      return [{ p: e.at, nature: 'insertion' }];
    case 'remplissage':
      // Le fond blanc d'un repère ne se voit pas : rien ne dirait à quoi l'on s'est pris.
      if (e.gris >= 1) return [];
      return e.contour.map((p) => ({ p, nature: 'extremite' as const }));
    case 'hachure':
      return e.contour.map((p) => ({ p, nature: 'extremite' as const }));
  }
}

/**
 * Le point d'accrochage le plus proche du pointeur, ou `null`. À distance égale, un
 * bout l'emporte sur un croisement, et tous deux sur le reste : c'est l'ordre dans
 * lequel un dessinateur vise. Une base donne en plus les pieds de perpendiculaire.
 */
export function accrocher(p: Pt, traits: readonly DrawEntity[], portee: number, base: Pt | null = null): PointAccroche | null {
  let meilleur: PointAccroche | null = null;
  let dMin = portee;
  const essayer = (q: PointAccroche): void => {
    const d = distance(q.p, p);
    if (d < dMin - 1e-9) {
      dMin = d;
      meilleur = q;
    }
  };
  for (const t of traits) for (const q of pointsRemarquables(t)) essayer(q);
  for (const x of croisementsPres(p, traits, portee)) essayer({ p: x, nature: 'intersection' });
  if (base) for (const t of traits) for (const x of aplomb(t, base)) if (distance(x, base) > 1e-6) essayer({ p: x, nature: 'perpendiculaire' });
  return meilleur;
}

/** Les croisements de traits qui passent tous deux sous le pointeur. */
export function croisementsPres(p: Pt, traits: readonly DrawEntity[], portee: number): Pt[] {
  const segs = traits
    .flatMap((t) => (t.kind === 'ligne' ? [[t.a, t.b] as [Pt, Pt]] : t.kind === 'polyligne' ? segmentsDe(t.points, t.fermee) : []))
    .filter(([a, b]) => distanceAuSegment(p, a, b) <= portee)
    .slice(0, CROISEMENTS_MAXI);
  const ronds = traits.filter((t): t is Extract<DrawEntity, { kind: 'cercle' | 'arc' }> => (t.kind === 'cercle' || t.kind === 'arc') && Math.abs(distance(p, t.c) - t.r) <= portee).slice(0, CROISEMENTS_MAXI);
  const out: Pt[] = [];
  segs.forEach(([a, b], i) => {
    for (const [c, d] of segs.slice(i + 1)) {
      const x = intersectionSegments(a, b, c, d);
      if (x) out.push(x);
    }
  });
  ronds.forEach((r, i) => {
    const autres: DrawEntity[] = [...segs.map(([a, b]): DrawEntity => ({ kind: 'ligne', a, b, layer: 'contour' })), ...ronds.slice(i + 1)];
    for (const a of coupuresDuCercle(r.c, r.r, autres)) if (r.kind === 'cercle' || dansLArc(a, r) !== null) out.push(surLeCercle(r.c, r.r, a));
  });
  return out;
}
