import { largeurTexte } from './metriques';
import type { EntiteDessin } from './retouches';
import { pt, type Bbox, type DrawEntity, type Pt } from './scene';

/**
 * GÉOMÉTRIE DE L'ÉDITEUR DE PLANCHES — tout en millimètres papier.
 *
 * Transformations (déplacer, tourner, symétriser, mettre à l'échelle), distance
 * d'un point à une entité pour la désigner au pointeur, emprise pour la
 * sélection par fenêtre. Rien ici ne connaît l'écran.
 */

export type Transfo = (p: Pt) => Pt;

/** Transformation affine décrite par son action sur un point, ses angles et ses longueurs. */
export interface Affine {
  readonly point: Transfo;
  /** Rotation apportée aux directions (rad), pour les textes et les hachures. */
  readonly rotation: number;
  /** Facteur appliqué aux longueurs : rayons, hauteurs de texte. */
  readonly facteur: number;
  /** Symétrie : inverse le sens des arcs. */
  readonly miroir: boolean;
}

export const translation = (dx: number, dy: number): Affine => ({
  point: (p) => pt(p.x + dx, p.y + dy),
  rotation: 0,
  facteur: 1,
  miroir: false,
});

export function rotationAutour(c: Pt, angle: number): Affine {
  const cs = Math.cos(angle);
  const sn = Math.sin(angle);
  return {
    point: (p) => pt(c.x + (p.x - c.x) * cs - (p.y - c.y) * sn, c.y + (p.x - c.x) * sn + (p.y - c.y) * cs),
    rotation: angle,
    facteur: 1,
    miroir: false,
  };
}

export function homothetie(c: Pt, k: number): Affine {
  return { point: (p) => pt(c.x + (p.x - c.x) * k, c.y + (p.y - c.y) * k), rotation: 0, facteur: Math.abs(k), miroir: false };
}

type Texte = Extract<EntiteDessin, { kind: 'texte' }>;

/**
 * Un texte symétrisé, à la place exacte de son reflet mais écrit à l'endroit : `reflet`
 * est la direction où irait sa ligne (degrés).
 *
 * ⚠ C'est le côté par lequel il est tenu qui change. À droite d'un trou, le repère passe
 * à gauche du trou symétrique ; son seul point d'insertion reporté, il tomberait dessus.
 */
function lisible({ ancrage, ligneDeBase }: Texte, reflet: number): Pick<Texte, 'rotation' | 'ancrage' | 'ligneDeBase'> {
  const a = Math.round((reflet - 360 * Math.round(reflet / 360)) * 1e9) / 1e9;
  // On lit de gauche à droite, ou de bas en haut depuis le bord droit de la feuille.
  if (a > -90 && a <= 90) return { rotation: a + 0, ancrage, ligneDeBase: ({ bas: 'haut', haut: 'bas', milieu: 'milieu' } as const)[ligneDeBase] };
  return { rotation: a > 0 ? a - 180 : a + 180, ancrage: ({ gauche: 'droite', droite: 'gauche', centre: 'centre' } as const)[ancrage], ligneDeBase };
}

/** Symétrie par rapport à la droite (a, b). */
export function symetrie(a: Pt, b: Pt): Affine {
  const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const ux = (b.x - a.x) / l;
  const uy = (b.y - a.y) / l;
  const theta = Math.atan2(uy, ux);
  return {
    point: (p) => {
      const t = (p.x - a.x) * ux + (p.y - a.y) * uy;
      const hx = a.x + ux * t;
      const hy = a.y + uy * t;
      return pt(2 * hx - p.x, 2 * hy - p.y);
    },
    rotation: 2 * theta,
    facteur: 1,
    miroir: true,
  };
}

/**
 * Amène `a` en `a2`, et la direction de `b` sur celle de `b2` ; avec l'échelle, `b` y
 * tombe aussi. `null` si l'un des deux couples se confond.
 */
export function similitude(a: Pt, a2: Pt, b: Pt, b2: Pt, echelle: boolean): Affine | null {
  const [u, v] = [pt(b.x - a.x, b.y - a.y), pt(b2.x - a2.x, b2.y - a2.y)];
  const [lu, lv] = [Math.hypot(u.x, u.y), Math.hypot(v.x, v.y)];
  if (lu < 1e-9 || lv < 1e-9) return null;
  const angle = Math.atan2(v.y, v.x) - Math.atan2(u.y, u.x);
  const k = echelle ? lv / lu : 1;
  const [cs, sn] = [k * Math.cos(angle), k * Math.sin(angle)];
  return { point: (p) => pt(a2.x + (p.x - a.x) * cs - (p.y - a.y) * sn, a2.y + (p.x - a.x) * sn + (p.y - a.y) * cs), rotation: angle, facteur: k, miroir: false };
}

const DEG = 180 / Math.PI;
const ORIGINE = pt(0, 0);
const moins = (a: Pt, b: Pt): Pt => pt(a.x - b.x, a.y - b.y);

/** Ce qui défait cette transformation. */
export function inverse({ point, rotation, facteur, miroir }: Affine): Affine {
  const o = point(ORIGINE);
  const [u, v] = [moins(point(pt(1, 0)), o), moins(point(pt(0, 1)), o)];
  const k = facteur * facteur;
  return {
    point: (p) => pt(((p.x - o.x) * u.x + (p.y - o.y) * u.y) / k, ((p.x - o.x) * v.x + (p.y - o.y) * v.y) / k),
    // Une symétrie est sa propre inverse : l'angle dont elle tourne les directions aussi.
    rotation: miroir ? rotation : -rotation,
    facteur: 1 / facteur,
    miroir,
  };
}

/** Applique une transformation à une entité du dessinateur. */
export function transformer(e: EntiteDessin, t: Affine): EntiteDessin {
  const P = t.point;
  switch (e.kind) {
    case 'ligne':
      return { ...e, a: P(e.a), b: P(e.b) };
    case 'polyligne':
      return { ...e, points: e.points.map(P) };
    case 'cercle':
      return { ...e, c: P(e.c), r: e.r * t.facteur, ...(e.reel === undefined ? {} : { reel: e.reel * t.facteur }) };
    case 'arc': {
      // Le départ suit la transformation, le balayage garde sa valeur — signée :
      // une symétrie inverse le sens de parcours.
      const c = P(e.c);
      const p0 = P(pt(e.c.x + e.r * Math.cos(e.a0), e.c.y + e.r * Math.sin(e.a0)));
      const a0 = Math.atan2(p0.y - c.y, p0.x - c.x);
      const balayage = (e.a1 - e.a0) * (t.miroir ? -1 : 1);
      return { ...e, c, r: e.r * t.facteur, a0, a1: a0 + balayage };
    }
    case 'texte': {
      const tourne = { ...e, at: P(e.at), hauteur: e.hauteur * t.facteur, rotation: e.rotation + t.rotation * DEG };
      return t.miroir ? { ...tourne, ...lisible(e, t.rotation * DEG - e.rotation) } : tourne;
    }
    case 'hachure':
      return {
        ...e,
        contour: e.contour.map(P),
        trous: e.trous.map((r) => r.map(P)),
        pas: e.pas,
        angle: t.miroir ? t.rotation * DEG - e.angle : e.angle + t.rotation * DEG,
      };
    case 'remplissage':
      return { ...e, contour: e.contour.map(P), trous: e.trous.map((r) => r.map(P)) };
    case 'cote': {
      // Une symétrie échange la gauche et la droite : la ligne de cote reste du bon côté
      // si l'on parcourt la cote dans l'autre sens.
      const retournee = t.miroir && e.direction === undefined;
      const saute = e.saut && moins(P(e.saut), P(ORIGINE));
      return {
        ...e,
        a: P(retournee ? e.b : e.a),
        b: P(retournee ? e.a : e.b),
        decalage: e.decalage * t.facteur,
        ...(e.direction === undefined ? {} : { direction: t.miroir ? t.rotation - e.direction + Math.PI : e.direction + t.rotation }),
        ...(saute ? { saut: retournee ? moins(ORIGINE, saute) : saute } : {}),
      };
    }
    case 'cote-rayon':
      return { ...e, c: P(e.c), r: e.r * t.facteur, vers: P(e.vers), ...(e.reel === undefined ? {} : { reel: e.reel * t.facteur }) };
    case 'cote-angle':
      return { ...e, sommet: P(e.sommet), a: P(t.miroir ? e.b : e.a), b: P(t.miroir ? e.a : e.b), r: e.r * t.facteur };
    case 'repere':
      return { ...e, points: e.points.map(P), hauteur: e.hauteur * t.facteur };
  }
}

/* ------------------------------------------------------------------ */
/* Emprise et désignation                                              */
/* ------------------------------------------------------------------ */

/** Les quatre coins d'un texte sur le papier, de sa ligne de base au sommet de ses capitales. */
export function coinsDuTexte(e: Extract<DrawEntity, { kind: 'texte' }>): Pt[] {
  const l = largeurTexte(e.texte, e.hauteur, e.gras);
  const h = e.hauteur;
  const x0 = e.ancrage === 'gauche' ? 0 : e.ancrage === 'centre' ? -l / 2 : -l;
  const y0 = e.ligneDeBase === 'bas' ? 0 : e.ligneDeBase === 'milieu' ? -h / 2 : -h;
  const a = (e.rotation * Math.PI) / 180;
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  return [
    [x0, y0],
    [x0 + l, y0],
    [x0 + l, y0 + h],
    [x0, y0 + h],
  ].map(([x, y]) => pt(e.at.x + (x as number) * cs - (y as number) * sn, e.at.y + (x as number) * sn + (y as number) * cs));
}

/** Points qui bornent une entité (pour son emprise). */
function pointsDe(e: DrawEntity): Pt[] {
  switch (e.kind) {
    case 'ligne':
      return [e.a, e.b];
    case 'polyligne':
      return [...e.points];
    case 'cercle':
    case 'arc':
      return [pt(e.c.x - e.r, e.c.y - e.r), pt(e.c.x + e.r, e.c.y + e.r)];
    case 'texte':
      return coinsDuTexte(e);
    case 'hachure':
    case 'remplissage':
      return [...e.contour];
  }
}

export function emprise(traits: readonly DrawEntity[]): Bbox {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const t of traits) {
    for (const p of pointsDe(t)) {
      x0 = Math.min(x0, p.x);
      y0 = Math.min(y0, p.y);
      x1 = Math.max(x1, p.x);
      y1 = Math.max(y1, p.y);
    }
  }
  return { min: pt(x0, y0), max: pt(x1, y1) };
}

/** Le fond qui détache un texte du dessin garde ses marges quand ce texte change de taille. */
export function suivreLeTexte(fond: EntiteDessin, avant: Bbox, apres: Bbox): EntiteDessin {
  if (fond.kind !== 'remplissage') return fond;
  const va = (v: number, a0: number, a1: number, b0: number, b1: number): number =>
    v <= a0 || a1 - a0 < 1e-9 || Math.abs(a1 - a0 - (b1 - b0)) < 1e-9 ? v + b0 - a0 : v >= a1 ? v + b1 - a1 : b0 + ((v - a0) * (b1 - b0)) / (a1 - a0);
  const P = (p: Pt): Pt => pt(va(p.x, avant.min.x, avant.max.x, apres.min.x, apres.max.x), va(p.y, avant.min.y, avant.max.y, apres.min.y, apres.max.y));
  return { ...fond, contour: fond.contour.map(P), trous: fond.trous.map((l) => l.map(P)) };
}

/** Aire signée : positive dans le sens trigonométrique. */
export function aireDe(l: readonly Pt[]): number {
  let s = 0;
  l.forEach((p, i) => {
    const q = l[(i + 1) % l.length] as Pt;
    s += p.x * q.y - q.x * p.y;
  });
  return s / 2;
}

export function distanceAuSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function segmentsDe(l: readonly Pt[], fermee: boolean): [Pt, Pt][] {
  const out: [Pt, Pt][] = [];
  for (let i = 0; i + 1 < l.length; i++) out.push([l[i] as Pt, l[i + 1] as Pt]);
  if (fermee && l.length > 2) out.push([l[l.length - 1] as Pt, l[0] as Pt]);
  return out;
}

/** Le côté droit d'une entité le plus proche d'un point ; `null` si elle n'en a pas. */
export function segmentDe(e: EntiteDessin, p: Pt): readonly [Pt, Pt] | null {
  const l = e.kind === 'ligne' ? [[e.a, e.b] as const] : e.kind === 'polyligne' ? segmentsDe(e.points, e.fermee) : [];
  let [mieux, dMin]: [readonly [Pt, Pt] | null, number] = [null, Infinity];
  for (const s of l) {
    const d = distanceAuSegment(p, s[0], s[1]);
    if (d < dMin) [mieux, dMin] = [s, d];
  }
  return mieux;
}

export function dansLePolygone(p: Pt, poly: readonly Pt[]): boolean {
  let dedans = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i] as Pt;
    const b = poly[j] as Pt;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dedans = !dedans;
  }
  return dedans;
}

/** L'angle est-il balayé par l'arc ? Le balayage peut être de signe quelconque. */
const dansLArc = (ang: number, a0: number, a1: number): boolean => {
  const debut = Math.min(a0, a1);
  const fin = Math.max(a0, a1);
  let a = ang;
  while (a < debut) a += 2 * Math.PI;
  while (a >= debut + 2 * Math.PI) a -= 2 * Math.PI;
  return a <= fin + 1e-9;
};

/** Distance d'un point à une entité : c'est elle qui désigne l'entité sous le pointeur. */
export function distanceA(p: Pt, e: DrawEntity): number {
  switch (e.kind) {
    case 'ligne':
      return distanceAuSegment(p, e.a, e.b);
    case 'polyligne':
      return Math.min(...segmentsDe(e.points, e.fermee).map(([a, b]) => distanceAuSegment(p, a, b)));
    case 'cercle':
      return Math.abs(Math.hypot(p.x - e.c.x, p.y - e.c.y) - e.r);
    case 'arc': {
      const ang = Math.atan2(p.y - e.c.y, p.x - e.c.x);
      if (dansLArc(ang, e.a0, e.a1)) return Math.abs(Math.hypot(p.x - e.c.x, p.y - e.c.y) - e.r);
      const ext = [e.a0, e.a1].map((a) => pt(e.c.x + e.r * Math.cos(a), e.c.y + e.r * Math.sin(a)));
      return Math.min(...ext.map((q) => Math.hypot(p.x - q.x, p.y - q.y)));
    }
    case 'texte': {
      const c = coinsDuTexte(e);
      return dansLePolygone(p, c) ? 0 : Math.min(...segmentsDe(c, true).map(([a, b]) => distanceAuSegment(p, a, b)));
    }
    case 'hachure':
    case 'remplissage':
      // Par le bord seulement : un masque blanc sous un repère ne doit pas
      // capter chaque clic posé sur la zone qu'il recouvre.
      return Math.min(...segmentsDe(e.contour, true).map(([a, b]) => distanceAuSegment(p, a, b)));
  }
}

const dansLaBoite = (p: Pt, b: Bbox): boolean => p.x >= b.min.x && p.x <= b.max.x && p.y >= b.min.y && p.y <= b.max.y;

export function boitesSeTouchent(a: Bbox, b: Bbox): boolean {
  return a.min.x <= b.max.x && b.min.x <= a.max.x && a.min.y <= b.max.y && b.min.y <= a.max.y;
}

/** L'entité est-elle ENTIÈREMENT dans la fenêtre ? (fenêtre tirée vers la droite) */
export function contenuDans(traits: readonly DrawEntity[], f: Bbox): boolean {
  const e = emprise(traits);
  return dansLaBoite(e.min, f) && dansLaBoite(e.max, f);
}

/** L'entité touche-t-elle la fenêtre ? (fenêtre de capture, tirée vers la gauche) */
export function toucheLaFenetre(traits: readonly DrawEntity[], f: Bbox): boolean {
  if (!boitesSeTouchent(emprise(traits), f)) return false;
  const bord: [Pt, Pt][] = segmentsDe([f.min, pt(f.max.x, f.min.y), f.max, pt(f.min.x, f.max.y)], true);
  for (const t of traits) {
    const segs =
      t.kind === 'ligne'
        ? [[t.a, t.b] as [Pt, Pt]]
        : t.kind === 'polyligne'
          ? segmentsDe(t.points, t.fermee)
          : t.kind === 'hachure' || t.kind === 'remplissage'
            ? segmentsDe(t.contour, true)
            : t.kind === 'texte'
              ? segmentsDe(coinsDuTexte(t), true)
              : null;
    // Cercles et arcs : l'emprise suffit à cette échelle de précision.
    if (segs === null) return true;
    for (const [a, b] of segs) {
      if (dansLaBoite(a, f) || dansLaBoite(b, f)) return true;
      if (bord.some(([c, d]) => intersectionSegments(a, b, c, d) !== null)) return true;
    }
  }
  return false;
}

/** Point commun à deux segments, bouts compris. */
export function intersectionSegments(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = pt(b.x - a.x, b.y - a.y);
  const s = pt(d.x - c.x, d.y - c.y);
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den;
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return pt(a.x + t * r.x, a.y + t * r.y);
}
