import { getProfile } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import type { Hole } from '../../geometry/holes';
import { cutLengths, fibreAbscissa, memberFrame, type Member, type MemberFrame } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { dot, sub, type Vec3 } from '../../math/vec3';
import { pt, type Bbox, type DrawScene, type Layer, type Pt } from '../scene';
import { mesurageDe, type Axial, type Interet } from './axial';

/**
 * VUES D'UNE BARRE — élévation et faces percées, en vue interrompue.
 *
 * Les faces sont nommées comme dans les fichiers de commande numérique (DSTV) :
 *  - `v` : l'âme, vue de face — c'est l'élévation ;
 *  - `o` : la semelle du côté +z de la section, vue de dessus ;
 *  - `u` : la semelle du côté −z, vue de dessous.
 * ⚠ Le même nom sur le plan et dans le fichier machine : le perceur qui vérifie
 * une pièce sortie de la ligne de perçage sait sur quelle vue regarder.
 */
export type Face = 'v' | 'o' | 'u';

/** Titre d'une vue : la face que l'on regarde, et ce qu'elle est sur ce profil. */
export function titreDeFace(face: Face, forme: Profile['shape']): string {
  if (face !== 'v') return face === 'o' ? 'VUE DE DESSUS — face o' : 'VUE DE DESSOUS — face u';
  const ame = forme === 'I' || forme === 'U' || forme === 'Z' || forme === 'C';
  return `ÉLÉVATION — face v${ame ? ' (âme)' : forme === 'L' ? ' (aile)' : ''}`;
}

/** Face qui MONTRE un perçage en vraie forme. */
export function faceDuTrou(h: Hole): Face {
  if (h.through === 'y') return 'v';
  return h.at.z >= 0 ? 'o' : 'u';
}

/** Point 3D dans le repère de la barre : abscisse, largeur, hauteur. */
export function dansLaBarre(f: MemberFrame, origine: Vec3, q: Vec3): { s: number; y: number; z: number } {
  const d = sub(q, origine);
  return { s: dot(d, f.ax), y: dot(d, f.ay), z: dot(d, f.az) };
}

/** Encombrement transversal réel de la section (mm), depuis son contour. */
export function encombrementSection(m: Member): { yMin: number; yMax: number; zMin: number; zMax: number } {
  const c = sectionOutline(getProfile(m.profileId), 8).outer;
  return {
    yMin: Math.min(...c.map((q) => q.y)),
    yMax: Math.max(...c.map((q) => q.y)),
    zMin: Math.min(...c.map((q) => q.z)),
    zMax: Math.max(...c.map((q) => q.z)),
  };
}

/** Coordonnée transversale portée verticalement sur le papier, selon la face. */
export function transversale(face: Face, p: { y: number; z: number }): number {
  return face === 'v' ? p.z : face === 'o' ? p.y : -p.y;
}

/** Ce qui est soudé ou posé sur la barre, déjà exprimé dans son repère. */
export interface Accessoire {
  readonly repere: string;
  /** Points du contour, dans le repère de la barre. */
  readonly points: readonly { s: number; y: number; z: number }[];
}

export interface Vue {
  readonly face: Face;
  /** Point papier d'une abscisse et d'une coordonnée transversale. */
  readonly P: (s: number, t: number) => Pt;
  /** Bornes transversales du profil dans cette vue (mm modèle). */
  readonly tMin: number;
  readonly tMax: number;
  /** Emprise papier du dessin, cotes non comprises. */
  readonly cadre: Bbox;
  readonly bouts: { readonly start: Bout; readonly end: Bout };
}

export type NomDeBout = 'start' | 'end';

/** Un about tel qu'il est dessiné dans une vue. */
export interface Bout {
  /** Son bord, de bas en haut du papier. */
  readonly bord: readonly Pt[];
  /** Là où l'axe de la pièce le rencontre. */
  readonly axe: Pt;
}

/**
 * La POINTE d'un about : son point le plus avancé, là où s'accroche le mètre. À
 * égalité, celle du haut (`sens` 1) ou du bas (−1), du côté où l'on cote.
 */
export function pointe(v: Vue, nom: NomDeBout, sens: 1 | -1): Pt {
  const dehors = nom === 'start' ? -1 : 1;
  return v.bouts[nom].bord.reduce((a, q) => {
    const avance = dehors * (q.x - a.x);
    return avance > 1e-6 || (avance > -1e-6 && sens * (q.y - a.y) > 0) ? q : a;
  });
}

/**
 * Le métal le plus avancé d'un about, à chaque hauteur de la vue : ce que l'œil en
 * voit, et non la seule fibre de l'axe.
 *
 * ⚠ La tête d'un potelet, biaise dans le plan de ses semelles, se dessinait dans
 * l'élévation au milieu de leur largeur : la pièce y mesurait 6 mm de moins que
 * vraie, et sa cote ne s'accrochait à rien.
 */
function silhouetteDuBout(m: Member, face: Face, nom: NomDeBout): (t: number) => number {
  const f = memberFrame(m);
  const plan = nom === 'start' ? m.cutStart : m.cutEnd;
  const dehors = nom === 'start' ? -1 : 1;
  const contour = sectionOutline(getProfile(m.profileId), 8).outer;
  return (t) => {
    let s = -Infinity;
    contour.forEach((a, i) => {
      const b = contour[(i + 1) % contour.length] as { y: number; z: number };
      const [ta, tb] = [transversale(face, a), transversale(face, b)];
      if (t < Math.min(ta, tb) - 1e-6 || t > Math.max(ta, tb) + 1e-6) return;
      const parts = Math.abs(tb - ta) < 1e-6 ? [0, 1] : [(t - ta) / (tb - ta)];
      for (const p of parts) {
        const q = { y: a.y + p * (b.y - a.y), z: a.z + p * (b.z - a.z) };
        s = Math.max(s, dehors * fibreAbscissa(f, m.start, plan, q));
      }
    });
    return dehors * s;
  };
}

/** Hauteurs où le bord d'un about change de direction, dans une vue. */
function cassures(m: Member, face: Face): number[] {
  const E = 0.01;
  const ts = sectionOutline(getProfile(m.profileId), 8).outer.map((q) => transversale(face, q)).sort((a, b) => a - b);
  const distinctes = ts.filter((t, i) => i === 0 || t - (ts[i - 1] as number) > 3 * E);
  // De part et d'autre de chacune : une semelle s'arrête net au-dessus de l'âme.
  return distinctes.flatMap((t, i) => [...(i > 0 ? [t - E] : []), t, ...(i < distinctes.length - 1 ? [t + E] : [])]);
}

/**
 * Trace une vue de la barre. `origine` est le point papier de l'abscisse du
 * début de la barre dessinée, à la cote transversale nulle.
 */
export function dessinerVue(
  s: DrawScene,
  m: Member,
  face: Face,
  ax: Axial,
  origine: Pt,
  accessoires: readonly Accessoire[] = [],
): Vue {
  const profil = getProfile(m.profileId);
  const f = memberFrame(m);
  const e = encombrementSection(m);
  const k = 1 / ax.echelle;
  const [tMin, tMax] = face === 'v' ? [e.zMin, e.zMax] : face === 'o' ? [e.yMin, e.yMax] : [-e.yMax, -e.yMin];
  const s0 = ax.zones[0]?.a ?? 0;
  const P = (sAbs: number, t: number): Pt => pt(origine.x + ax.x(sAbs) - ax.x(s0), origine.y + t * k);

  // Abscisse de l'about au bord haut ou bas de la vue : en élévation, tout le métal ;
  // vue de dessus ou de dessous, la semelle qu'on a devant soi.
  const silhouettes = { start: silhouetteDuBout(m, face, 'start'), end: silhouetteDuBout(m, face, 'end') };
  const fibre = (t: number): { y: number; z: number } => (face === 'o' ? { y: t, z: e.zMax } : { y: -t, z: e.zMin });
  const about = (t: number, nom: NomDeBout): number =>
    face === 'v' ? silhouettes[nom](t) : fibreAbscissa(f, m.start, nom === 'start' ? m.cutStart : m.cutEnd, fibre(t));

  /* --- Contour, zone par zone --- */
  const debut = s.length;
  const zones = ax.zones;
  zones.forEach((z, i) => {
    for (const t of [tMin, tMax]) {
      const a = Math.max(z.a, about(t, 'start'));
      const b = Math.min(z.b, about(t, 'end'));
      if (b > a) s.ligne(P(a, t), P(b, t), 'contour');
    }
    // Interruptions : un trait brisé à chaque bord de coupure.
    if (i > 0) traitDInterruption(s, P(z.a, tMin), P(z.a, tMax));
    if (i < zones.length - 1) traitDInterruption(s, P(z.b, tMin), P(z.b, tMax));
  });

  /* --- Abouts --- */
  // La hauteur qu'une vue ne montre pas incline-t-elle la coupe ? Sinon, un seul trait.
  const enFace = cutLengths(m).pentes.map((p) => (face === 'v' ? p.y : p.z));
  const bout = (nom: NomDeBout): Bout => {
    const droit = [tMin, tMax];
    const ts = Math.abs(enFace[nom === 'start' ? 0 : 1] ?? 0) < 1e-6 ? droit : cassures(m, face);
    const bord = sansAlignes(ts.map((t) => P(silhouettes[nom](t), t)));
    if (face === 'v') tracerLeBord(s, bord, 'contour');
    else {
      s.ligne(P(about(tMin, nom), tMin), P(about(tMax, nom), tMax), 'contour');
      // Ce qui dépasse derrière la semelle qu'on regarde : l'âme et l'autre semelle.
      if (droit.some((t) => Math.abs(silhouettes[nom](t) - about(t, nom)) > 0.5)) {
        tracerLeBord(s, bord, 'contour-fin');
        for (const t of droit) s.ligne(P(about(t, nom), t), P(silhouettes[nom](t), t), 'contour-fin');
      }
    }
    return { bord, axe: P(about(0, nom), 0) };
  };
  const bouts = { start: bout('start'), end: bout('end') };

  /* --- Arêtes intérieures : semelles en élévation, âme cachée en plan --- */
  const lignesInterieures: { t: number; layer: Layer }[] = [];
  if (profil.shape === 'I' || profil.shape === 'U') {
    if (face === 'v') {
      lignesInterieures.push({ t: tMax - profil.tf, layer: 'contour-fin' }, { t: tMin + profil.tf, layer: 'contour-fin' });
    } else if (profil.shape === 'I') {
      lignesInterieures.push({ t: -profil.tw / 2, layer: 'cachee' }, { t: profil.tw / 2, layer: 'cachee' });
    }
  } else if (profil.shape === 'Z') {
    // Ses deux ailes partent à l'opposé : sans la ligne d'âme, la vue de dessus
    // montrait une seule aile de 140 mm. En élévation, le bord tombé du haut.
    if (face === 'v') lignesInterieures.push({ t: tMax - profil.c, layer: 'contour-fin' });
    else lignesInterieures.push({ t: transversale(face, { y: (face === 'o' ? profil.t : 0) - profil.cy, z: 0 }), layer: 'contour-fin' });
  } else if (profil.shape === 'L') {
    // L'autre aile, vue par sa tranche : derrière celle qu'on regarde, sauf de dessus.
    const t = face === 'v' ? tMin + profil.t : transversale(face, { y: profil.t - profil.cy, z: 0 });
    lignesInterieures.push({ t, layer: face === 'o' ? 'contour-fin' : 'cachee' });
  }
  for (const { t, layer } of lignesInterieures) {
    for (const z of zones) {
      const a = Math.max(z.a, about(t, 'start'));
      const b = Math.min(z.b, about(t, 'end'));
      if (b > a) s.ligne(P(a, t), P(b, t), layer);
    }
  }
  // Axe de la pièce, de bout en bout.
  if (face === 'v') {
    const premier = zones[0] as Interet;
    const dernier = zones[zones.length - 1] as Interet;
    s.ligne(P(premier.a, 0), P(dernier.b, 0), 'axe');
  }

  /* --- Perçages : ceux des zones dessinées ; l'interruption n'en montre aucun --- */
  const dansUneZone = (sAbs: number): boolean => zones.some((z) => sAbs >= z.a - 1e-6 && sAbs <= z.b + 1e-6);
  for (const h of m.holes) {
    if (!dansUneZone(h.s)) continue;
    const t = transversale(face, h.at);
    if (faceDuTrou(h) === face) {
      dessinerTrou(s, P(h.s, t), (h.d / 2) * k);
    } else if (face === 'v' && h.through === 'z') {
      // Vu de profil, un trou de semelle n'est qu'un axe à travers la semelle.
      const c = P(h.s, h.at.z);
      s.ligne(pt(c.x, c.y - 2), pt(c.x, c.y + 2), 'axe');
    }
  }

  /* --- Grugeages, en élévation --- */
  if (face === 'v') {
    for (const n of m.notches) {
      const tExt = n.side === 'sup' ? tMax : tMin;
      const tInt = n.side === 'sup' ? tMax - n.depth : tMin + n.depth;
      s.polyligne([P(n.s0, tExt), P(n.s0, tInt), P(n.s1, tInt), P(n.s1, tExt)], false, 'contour');
    }
  }

  /* --- Tôles, jarrets et pièces soudées à leur place --- */
  for (const acc of accessoires) {
    const pts = acc.points.map((q) => P(q.s, transversale(face, q)));
    s.polyligne(enveloppe(pts), true, 'contour');
  }
  s.vue(debut, mesurageDe(ax, origine.x));

  const xs = [...bouts.start.bord, ...bouts.end.bord].map((q) => q.x);
  const ts = [tMin, tMax, ...accessoires.flatMap((a) => a.points.map((q) => transversale(face, q)))];
  return {
    face,
    P,
    tMin,
    tMax,
    cadre: {
      min: pt(Math.min(...xs), origine.y + Math.min(...ts) * k),
      max: pt(Math.max(...xs), origine.y + Math.max(...ts) * k),
    },
    bouts,
  };
}

function tracerLeBord(s: DrawScene, bord: readonly Pt[], layer: Layer): void {
  bord.forEach((q, i) => {
    if (i > 0) s.ligne(bord[i - 1] as Pt, q, layer);
  });
}

/** Une ligne brisée sans ses points alignés, ni ceux que le crayon confond. */
function sansAlignes(points: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const q of points) {
    const [a, b] = [out[out.length - 2], out[out.length - 1]];
    if (a && b && Math.abs((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x)) < 0.02 * Math.hypot(q.x - a.x, q.y - a.y)) out.pop();
    out.push(q);
  }
  return out;
}

/** Perçage : cercle en vraie grandeur et croix d'axe. */
export function dessinerTrou(s: DrawScene, centre: Pt, rayon: number): void {
  s.trou(centre, rayon, 0.4);
  const t = Math.max(rayon + 1.5, 2);
  s.ligne(pt(centre.x - t, centre.y), pt(centre.x + t, centre.y), 'axe');
  s.ligne(pt(centre.x, centre.y - t), pt(centre.x, centre.y + t), 'axe');
}

/**
 * Trait d'interruption (NF EN ISO 128) : un trait fin brisé en zigzag, qui dit
 * que la pièce continue au-delà sans rien qui mérite d'être dessiné.
 */
function traitDInterruption(s: DrawScene, a: Pt, b: Pt): void {
  const h = b.y - a.y;
  const pas = 1.6;
  s.polyligne(
    [
      pt(a.x, a.y - 1.5),
      pt(a.x, a.y + h * 0.4),
      pt(a.x - pas, a.y + h * 0.47),
      pt(a.x + pas, a.y + h * 0.53),
      pt(a.x, a.y + h * 0.6),
      pt(a.x, b.y + 1.5),
    ],
    false,
    'contour-fin',
  );
}

/** Enveloppe convexe (Andrew), pour tracer la silhouette d'un accessoire. */
function enveloppe(points: readonly Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const croix = (o: Pt, a: Pt, b: Pt): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const bas: Pt[] = [];
  for (const q of p) {
    while (bas.length >= 2 && croix(bas[bas.length - 2] as Pt, bas[bas.length - 1] as Pt, q) <= 0) bas.pop();
    bas.push(q);
  }
  const haut: Pt[] = [];
  for (const q of [...p].reverse()) {
    while (haut.length >= 2 && croix(haut[haut.length - 2] as Pt, haut[haut.length - 1] as Pt, q) <= 0) haut.pop();
    haut.push(q);
  }
  return [...bas.slice(0, -1), ...haut.slice(0, -1)];
}
