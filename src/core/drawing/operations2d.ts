import { directionDe, valeurDe } from './annotations';
import type { EntiteDessin } from './retouches';
import { pt, type Layer, type Pt } from './scene';

/**
 * OPÉRATIONS DE DAO — décaler, tracer un arc par trois points, tirer une poignée.
 *
 * Tout en millimètres papier, sans écran : l'éditeur n'en fait que l'appel.
 */

const EPS = 1e-9;

const sous = (a: Pt, b: Pt): Pt => pt(a.x - b.x, a.y - b.y);
const croix = (a: Pt, b: Pt): number => a.x * b.y - a.y * b.x;
const norme = (a: Pt): number => Math.hypot(a.x, a.y);
const milieu = (a: Pt, b: Pt): Pt => pt((a.x + b.x) / 2, (a.y + b.y) / 2);

/** Côté d'un point par rapport à la droite (a, b) : +1 à gauche, −1 à droite. */
function cote(a: Pt, b: Pt, p: Pt): number {
  return Math.sign(croix(sous(b, a), sous(p, a))) || 1;
}

/** Droite (a, b) décalée de `d` du côté `s` (+1 à gauche). */
function decalerSegment(a: Pt, b: Pt, d: number, s: number): [Pt, Pt] {
  const l = norme(sous(b, a)) || 1;
  const nx = (-(b.y - a.y) / l) * d * s;
  const ny = ((b.x - a.x) / l) * d * s;
  return [pt(a.x + nx, a.y + ny), pt(b.x + nx, b.y + ny)];
}

/** Intersection des DROITES (a, b) et (c, d), ou null si parallèles. */
export function intersectionDroites(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = sous(b, a);
  const s = sous(d, c);
  const den = croix(r, s);
  if (Math.abs(den) < EPS) return null;
  const t = croix(sous(c, a), s) / den;
  return pt(a.x + t * r.x, a.y + t * r.y);
}

/**
 * Copie parallèle d'une entité, à `d` mm papier du côté où se trouve `vers`.
 * Lignes, polylignes (angles raccordés), cercles et arcs ; `null` sinon.
 */
export function decaler(e: EntiteDessin, d: number, vers: Pt): EntiteDessin | null {
  if (d <= 0) return null;
  switch (e.kind) {
    case 'ligne': {
      const [a, b] = decalerSegment(e.a, e.b, d, cote(e.a, e.b, vers));
      return { ...e, a, b };
    }
    case 'polyligne': {
      const p = e.points;
      if (p.length < 2) return null;
      // Côté choisi d'après le segment le plus proche du point visé.
      let iProche = 0;
      let dMin = Infinity;
      for (let i = 0; i + 1 < p.length; i++) {
        const m = pt(((p[i] as Pt).x + (p[i + 1] as Pt).x) / 2, ((p[i] as Pt).y + (p[i + 1] as Pt).y) / 2);
        const dist = norme(sous(vers, m));
        if (dist < dMin) {
          dMin = dist;
          iProche = i;
        }
      }
      const s = cote(p[iProche] as Pt, p[iProche + 1] as Pt, vers);
      const n = p.length;
      const segs: [Pt, Pt][] = [];
      const nSeg = e.fermee ? n : n - 1;
      for (let i = 0; i < nSeg; i++) segs.push(decalerSegment(p[i] as Pt, p[(i + 1) % n] as Pt, d, s));
      const points: Pt[] = [];
      for (let i = 0; i < n; i++) {
        const avant = segs[(i - 1 + nSeg) % nSeg] as [Pt, Pt];
        const apres = segs[i % nSeg] as [Pt, Pt];
        if (!e.fermee && i === 0) points.push(apres[0]);
        else if (!e.fermee && i === n - 1) points.push(avant[1]);
        else points.push(intersectionDroites(avant[0], avant[1], apres[0], apres[1]) ?? apres[0]);
      }
      return { ...e, points };
    }
    case 'cercle': {
      const dedans = norme(sous(vers, e.c)) < e.r;
      const r = dedans ? e.r - d : e.r + d;
      return r > EPS ? deRayon(e, r) : null;
    }
    case 'arc': {
      const dedans = norme(sous(vers, e.c)) < e.r;
      const r = dedans ? e.r - d : e.r + d;
      return r > EPS ? { ...e, r } : null;
    }
    default:
      return null;
  }
}

/** Le même cercle, de ce rayon : dessiné à sa taille, il ne l'est plus plus gros que nature. */
export function deRayon({ reel: _, ...e }: Extract<EntiteDessin, { kind: 'cercle' }>, r: number): Extract<EntiteDessin, { kind: 'cercle' }> {
  return { ...e, r };
}

/** Arc passant par trois points, de `a` à `c` en passant par `b`. */
export function arcPar3Points(a: Pt, b: Pt, c: Pt, layer: Layer): EntiteDessin | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < EPS) return null; // points alignés
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const centre = pt((a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d, (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d);
  const ang = (p: Pt): number => Math.atan2(p.y - centre.y, p.x - centre.x);
  const a0 = ang(a);
  // Sens de parcours : celui qui passe par b. Trigonométrique si a→b→c tourne à gauche.
  const direct = croix(sous(b, a), sous(c, b)) > 0;
  let balayage = ang(c) - a0;
  if (direct) while (balayage <= 0) balayage += 2 * Math.PI;
  else while (balayage >= 0) balayage -= 2 * Math.PI;
  return { kind: 'arc', c: centre, r: norme(sous(a, centre)), a0, a1: a0 + balayage, layer };
}

/* ------------------------------------------------------------------ */
/* Poignées                                                            */
/* ------------------------------------------------------------------ */

export interface Poignee {
  readonly p: Pt;
  /** Au milieu d'un côté : elle le tire tout entier. */
  readonly cote?: true;
  /** Sur un contour : le plus long des côtés qui y touchent (mm papier). Un arrondi est fait de dizaines de petits. */
  readonly trait?: number;
  /** L'entité, la poignée amenée en `q`. */
  readonly vers: (q: Pt) => EntiteDessin;
}

/**
 * Poignées d'une entité, comme en DAO : bouts et milieu d'une ligne (le milieu la
 * déplace), sommets et côtés d'une polyligne, centre et quadrants d'un cercle (le
 * centre le déplace, un quadrant change son rayon), bouts et milieu d'un arc, point
 * d'insertion d'un texte, origines et ligne d'une cote, points d'un repère.
 */
export function poigneesDe(e: EntiteDessin): Poignee[] {
  const decale = (p: Pt, q: Pt, o: Pt): Pt => pt(o.x + q.x - p.x, o.y + q.y - p.y);
  switch (e.kind) {
    case 'ligne': {
      const m = milieu(e.a, e.b);
      return [
        { p: e.a, vers: (q) => ({ ...e, a: q }) },
        { p: e.b, vers: (q) => ({ ...e, b: q }) },
        { p: m, cote: true, vers: (q) => ({ ...e, a: decale(m, q, e.a), b: decale(m, q, e.b) }) },
      ];
    }
    case 'polyligne':
    case 'hachure':
    case 'remplissage': {
      const l = e.kind === 'polyligne' ? e.points : e.contour;
      const avec = (n: readonly Pt[]): EntiteDessin => (e.kind === 'polyligne' ? { ...e, points: n } : { ...e, contour: n });
      const ferme = e.kind !== 'polyligne' || e.fermee;
      const longueurs = l.map((p, i) => (i === l.length - 1 && !ferme ? 0 : norme(sous(l[(i + 1) % l.length] as Pt, p))));
      // Le plus long côté garde ses poignées, si petit que soit le contour à l'écran.
      const premier = longueurs.indexOf(Math.max(...longueurs));
      const trait = (i: number): number => (i === premier ? Infinity : (longueurs[i] ?? 0));
      const sommets = l.map((p, i) => ({ p, trait: Math.max(trait(i), trait((i + l.length - 1) % l.length)), vers: (q: Pt): EntiteDessin => avec(l.map((x, j) => (j === i ? q : x))) }));
      // Le milieu d'un côté le tire tout entier, parallèle à lui-même : on élargit ainsi un rectangle.
      const cotes = l.slice(0, ferme ? l.length : l.length - 1).map((p, i) => {
        const k = (i + 1) % l.length;
        const m = milieu(p, l[k] as Pt);
        return { p: m, cote: true as const, trait: trait(i), vers: (q: Pt): EntiteDessin => avec(l.map((x, j) => (j === i || j === k ? decale(m, q, x) : x))) };
      });
      return [...sommets, ...cotes];
    }
    case 'cercle':
      return [
        { p: e.c, vers: (q) => ({ ...e, c: q }) },
        ...[0, 1, 2, 3].map((k) => ({
          p: pt(e.c.x + e.r * Math.cos((k * Math.PI) / 2), e.c.y + e.r * Math.sin((k * Math.PI) / 2)),
          vers: (q: Pt): EntiteDessin => deRayon(e, Math.max(0.01, norme(sous(q, e.c)))),
        })),
      ];
    case 'arc': {
      const sur = (a: number): Pt => pt(e.c.x + e.r * Math.cos(a), e.c.y + e.r * Math.sin(a));
      const [a, m, b] = [sur(e.a0), sur((e.a0 + e.a1) / 2), sur(e.a1)];
      const par = (x: Pt, y: Pt, z: Pt): EntiteDessin => arcPar3Points(x, y, z, e.layer) ?? e;
      return [
        { p: e.c, vers: (q) => ({ ...e, c: q }) },
        { p: a, vers: (q) => par(q, m, b) },
        { p: b, vers: (q) => par(a, m, q) },
        { p: m, vers: (q) => par(a, q, b) },
      ];
    }
    case 'texte':
      return [{ p: e.at, vers: (q) => ({ ...e, at: q }) }];
    case 'cote': {
      const d = directionDe(e);
      const n = pt(-Math.sin(d), Math.cos(d));
      // Au milieu de la ligne de cote : c'est elle qu'on éloigne ou qu'on rapproche.
      const t = ((e.b.x - e.a.x) * Math.cos(d) + (e.b.y - e.a.y) * Math.sin(d)) / 2;
      const m = pt(e.a.x + t * Math.cos(d) + n.x * e.decalage, e.a.y + t * Math.sin(d) + n.y * e.decalage);
      return [
        { p: e.a, vers: (q) => ({ ...e, a: q }) },
        { p: e.b, vers: (q) => ({ ...e, b: q }) },
        { p: m, vers: (q) => ({ ...e, decalage: (q.x - e.a.x) * n.x + (q.y - e.a.y) * n.y }) },
      ];
    }
    case 'cote-rayon':
      return [{ p: e.vers, vers: (q) => ({ ...e, vers: q }) }];
    case 'cote-angle': {
      const [a0, v] = [Math.atan2(e.a.y - e.sommet.y, e.a.x - e.sommet.x), (valeurDe(e) * Math.PI) / 180];
      const m = pt(e.sommet.x + e.r * Math.cos(a0 + v / 2), e.sommet.y + e.r * Math.sin(a0 + v / 2));
      return [
        { p: e.sommet, vers: (q) => ({ ...e, sommet: q }) },
        { p: e.a, vers: (q) => ({ ...e, a: q }) },
        { p: e.b, vers: (q) => ({ ...e, b: q }) },
        { p: m, vers: (q) => ({ ...e, r: Math.max(1, norme(sous(q, e.sommet))) }) },
      ];
    }
    case 'repere':
      return e.points.map((p, i) => ({ p, vers: (q: Pt): EntiteDessin => ({ ...e, points: e.points.map((x, j) => (j === i ? q : x)) }) }));
  }
}
