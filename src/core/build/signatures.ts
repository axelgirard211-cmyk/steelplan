import { getProfile } from '../catalog/index';
import type { Profile } from '../catalog/types';
import { fibreAbscissa, memberFrame, type CutPlane, type Member } from '../geometry/member';
import type { NotchSide } from '../geometry/notches';
import { aLEndroit, retourner, retournementsDe, type Retournement } from '../geometry/retournements';
import { sectionOutline, type Pt2 } from '../geometry/section';
import { rad2deg } from '../math/tolerance';
import { add, dot, scale, sub, type Vec3 } from '../math/vec3';
import { contourJarret, longueurSemelleJarret } from './jarret';
import type { Haunch, Plate } from './types';

/**
 * SIGNATURES — ce qui fait qu'une pièce est la même qu'une autre.
 *
 * Le repérage les compare à l'intérieur d'un projet ; la comparaison de deux
 * indices, d'un projet à l'autre : le repère TR1 de l'indice A peut s'appeler TR2
 * à l'indice B sans qu'un trou ait bougé, et seule la signature dit si la pièce
 * déjà débitée est encore bonne.
 *
 * ⚠ Une pièce se décrit toujours de plusieurs façons — depuis un about ou depuis
 * l'autre, une semelle en haut ou l'autre. On l'écrit de TOUTES celles que son
 * profil permet, et l'on retient la plus petite écriture : deux pièces identiques
 * tombent sur la même quelle que soit leur place dans le bâtiment, et une
 * cornière gauche ne se confond jamais avec sa droite.
 *
 * Tolérance de regroupement : 1 mm sur les longueurs, 0,1° sur les angles.
 */

/**
 * Au pas voulu, sans hésiter sur les demis : une cote de 100,5 sort du calcul à
 * un milliardième près, d'un côté ou de l'autre selon la barre. Arrondie telle
 * quelle, la même pièce prenait deux repères.
 */
const auPas = (v: number, parUnite = 1): number => Math.round(v * parUnite + 1e-4) / parUnite;

/* ------------------------------------------------------------------ */
/* Barres                                                              */
/* ------------------------------------------------------------------ */

/** Une barre nue, prête à être retournée : ses cotes partent de son about le plus avancé. */
interface BarreNue {
  readonly m: Member;
  readonly profil: Profile;
  /** Abscisse de cet about dans le repère de la barre, et longueur hors tout. */
  readonly s0: number;
  readonly longueur: number;
  /** Pente de chaque coupe : ce que l'abscisse gagne par mm de largeur et de hauteur. */
  readonly coupes: readonly [Pt2, Pt2];
}

function barreNue(brute: Member): BarreNue {
  let b = BARRES_NUES.get(brute);
  if (!b) {
    const m = aLEndroit(brute);
    const profil = getProfile(m.profileId);
    const f = memberFrame(m);
    const contour = sectionOutline(profil).outer;
    const extreme = (c: CutPlane, sens: 1 | -1): number =>
      sens * Math.max(...contour.map((q) => sens * fibreAbscissa(f, m.start, c, q)));
    const s0 = extreme(m.cutStart, -1);
    const pente = ({ normal: n }: CutPlane): Pt2 => ({ y: -dot(n, f.ay) / dot(n, f.ax), z: -dot(n, f.az) / dot(n, f.ax) });
    b = { m, profil, s0, longueur: extreme(m.cutEnd, 1) - s0, coupes: [pente(m.cutStart), pente(m.cutEnd)] };
    BARRES_NUES.set(brute, b);
  }
  return b;
}

const BARRES_NUES = new WeakMap<Member, BarreNue>();

/** Une façon de présenter une pièce : son contour et ses trous, écrits. */
export interface Presentation {
  readonly contour: string;
  readonly trous: readonly string[];
}

const COTES: Readonly<Record<NotchSide, Pt2>> = {
  sup: { y: 0, z: 1 },
  inf: { y: 0, z: -1 },
  gauche: { y: -1, z: 0 },
  droite: { y: 1, z: 0 },
};
const nomDuCote = (q: Pt2): NotchSide => (q.z > 0.5 ? 'sup' : q.z < -0.5 ? 'inf' : q.y < 0 ? 'gauche' : 'droite');

function presenter(b: BarreNue, g: Retournement): Presentation {
  const { m, longueur: L } = b;
  const depuis = (s: number): number => (g.sens > 0 ? s - b.s0 : L - (s - b.s0));
  const coupe = (q: Pt2): string => {
    const i = retourner(g, q);
    return [i.z, i.y].map((v) => auPas(rad2deg(Math.atan(g.sens * v)), 10)).join('/');
  };
  const [debut, fin] = g.sens > 0 ? b.coupes : [b.coupes[1], b.coupes[0]];
  const grugeages = m.notches.map((n) => {
    const [a, c] = [depuis(n.s0), depuis(n.s1)];
    return `${auPas(Math.min(a, c))}-${auPas(Math.max(a, c))}:${auPas(n.depth)}:${nomDuCote(retourner(g, COTES[n.side]))}`;
  });
  const fentes = (m.fentes ?? []).map(
    (f) => `${(f.about === 'origine') === g.sens > 0 ? 'origine' : 'extremite'}:${auPas(f.longueur)}x${f.largeur}`,
  );
  return {
    contour: [coupe(debut), coupe(fin), grugeages.sort().join(','), fentes.sort().join(',')].join('|'),
    trous: m.holes
      .map((h) => {
        const q = retourner(g, h.at);
        const sens = g.echange ? (h.through === 'y' ? 'z' : 'y') : h.through;
        return `${auPas(depuis(h.s))}:${auPas(q.y)}:${auPas(q.z)}:${h.d}${sens}`;
      })
      .sort(),
  };
}

const ecrire = (p: Presentation): string => `${p.contour}|${p.trous.join(',')}`;
const plusPetite = (l: readonly string[]): string => l.reduce((a, b) => (b < a ? b : a));

/** Toutes les façons de présenter une barre sur l'établi. */
export function presentationsDeBarre(m: Member): Presentation[] {
  const b = barreNue(m);
  return retournementsDe(b.profil).map((g) => presenter(b, g));
}

export function signatureDeBarre(m: Member): string {
  const b = barreNue(m);
  return [m.role, m.profileId, m.grade, auPas(b.longueur), plusPetite(presentationsDeBarre(m).map(ecrire))].join('|');
}

/* ------------------------------------------------------------------ */
/* Jarrets                                                             */
/* ------------------------------------------------------------------ */

/**
 * Un jarret se reconnaît à son profil, sa longueur, sa hauteur — et sa semelle.
 *
 * ⚠ Sa racine est d'aplomb, son dos suit la traverse : sous une toiture à une
 * seule pente, le jarret du poteau bas s'ouvre et celui du poteau haut se ferme.
 * Même longueur, même hauteur, et pourtant deux pièces : elles portaient un seul
 * repère, donc un seul plan de découpe, faux pour l'une des deux.
 */
export function signatureDeJarret(h: Haunch): string {
  const l = Math.round(Math.hypot(h.tip.x - h.root.x, h.tip.y - h.root.y, h.tip.z - h.root.z));
  return `${h.profileId}|${h.grade}|${l}|${Math.round(h.rootDepth)}|${Math.round(longueurSemelleJarret(h))}`;
}

/* ------------------------------------------------------------------ */
/* Tôles                                                               */
/* ------------------------------------------------------------------ */

/**
 * Deux tôles sont la même pièce si elles ont mêmes dimensions, même épaisseur,
 * même nuance ET même perçage — À RETOURNEMENT PRÈS.
 *
 * ⚠ Une tôle plane se retourne : le gousset du pied gauche d'une croix est celui
 * du pied droit, posé l'autre face en avant. Comparés dans leur repère de pose,
 * ils prenaient deux repères, deux fichiers de découpe et deux lignes de
 * commande pour une seule pièce. La signature est donc prise dans la plus petite
 * des huit présentations de la tôle — retournée, tournée d'un quart de tour.
 */
export function signatureDeTole(pl: Plate): string {
  /*
   * Un détail répété donne des tôles aux cotes EXACTEMENT égales : deux cents
   * tôles pour une quinzaine de contours. Les huit présentations ne s'écrivent
   * qu'au premier de chaque sorte.
   */
  let cotes = `${pl.kind}|${pl.grade}|${pl.thickness}`;
  for (const q of pl.outline) cotes += `|${q.y},${q.z}`;
  for (const h of pl.holes) cotes += `|${h.at.y},${h.at.z},${h.d},${h.oblong ? `${h.oblong.longueur}${h.oblong.sens}` : ''}`;
  let signature = SIGNATURES_DE_TOLE.get(cotes);
  if (signature === undefined) {
    const forme = presentationsDeTole(pl).map((v) => `${v.contour}|${v.trous.join(';')}`).sort()[0] as string;
    signature = `${pl.kind}|${pl.grade}|${pl.thickness}|${forme}`;
    if (SIGNATURES_DE_TOLE.size > 2000) SIGNATURES_DE_TOLE.clear();
    SIGNATURES_DE_TOLE.set(cotes, signature);
  }
  return signature;
}

const SIGNATURES_DE_TOLE = new Map<string, string>();

/** Les huit présentations d'une tôle : retournée, et tournée d'un quart de tour. */
export function presentationsDeTole(pl: Plate): Presentation[] {
  const vues: ((y: number, z: number) => [number, number])[] = [
    (y, z) => [y, z],
    (y, z) => [-y, z],
    (y, z) => [y, -z],
    (y, z) => [-y, -z],
    (y, z) => [z, y],
    (y, z) => [-z, y],
    (y, z) => [z, -y],
    (y, z) => [-z, -y],
  ];
  return vues.map((t) => {
    const c = pl.outline.map((q) => t(q.y, q.z));
    const y0 = Math.min(...c.map((q) => q[0]));
    const z0 = Math.min(...c.map((q) => q[1]));
    const cle = (y: number, z: number): string => `${auPas(y - y0)},${auPas(z - z0)}`;
    // Un oblong tourne avec la tôle : un quart de tour change son axe.
    const tourne = t(1, 0)[0] === 0;
    const trous = pl.holes.map((h) => {
      const [y, z] = t(h.at.y, h.at.z);
      const o = h.oblong ? `,${Math.round(h.oblong.longueur)}${(h.oblong.sens === 'y') !== tourne ? 'y' : 'z'}` : '';
      return `${cle(y, z)},${h.d}${o}`;
    });
    return { contour: c.map(([y, z]) => cle(y, z)).sort().join(';'), trous: trous.sort() };
  });
}

/* ------------------------------------------------------------------ */
/* Pièces finies                                                       */
/* ------------------------------------------------------------------ */

/** Une pièce soudée sur une barre, et ses points dans le repère de cette barre. */
export interface PieceSoudee {
  readonly mark: string;
  /** Signature de la pièce : la même d'un état du projet à l'autre. */
  readonly signature: string;
  readonly points: readonly PointDePiece[];
}

/** Sommet ou trou d'une pièce soudée ; `nom` dit lequel des deux. */
interface PointDePiece {
  readonly nom: string;
  /** Abscisse depuis l'about le plus avancé de la barre (mm). */
  readonly s: number;
  readonly at: Pt2;
}

/** Tôles, jarrets et pièces soudés sur chaque barre porteuse. */
export function piecesSoudees(
  members: readonly Member[],
  plates: readonly Plate[],
  haunches: readonly Haunch[],
): Map<string, PieceSoudee[]> {
  const porteuses = new Map(members.filter((m) => m.porteur === null).map((m) => [m.id, m]));
  const out = new Map<string, PieceSoudee[]>();
  const poser = (porteur: string | null | undefined, mark: string, signature: () => string, points: readonly [string, Vec3][]): void => {
    const porteuse = porteur ? porteuses.get(porteur) : undefined;
    if (!porteuse) return;
    const b = barreNue(porteuse);
    const f = memberFrame(b.m);
    const piece: PieceSoudee = {
      mark,
      get signature() { return signature(); },
      points: points.map(([nom, q]) => {
        const d = sub(q, b.m.start);
        return { nom, s: dot(d, f.ax) - b.s0, at: { y: dot(d, f.ay), z: dot(d, f.az) } };
      }),
    };
    const l = out.get(porteuse.id);
    if (l) l.push(piece);
    else out.set(porteuse.id, [piece]);
  };
  for (const pl of plates) poser(pl.porteur, pl.mark, () => signatureDeTole(pl), pointsDeTole(pl));
  for (const h of haunches) {
    const c = contourJarret(h);
    poser(h.porteur, h.mark, () => signatureDeJarret(h), [['', c.haut], ['', c.bas], ['', c.pointe]]);
  }
  for (const x of members) if (x.porteur) poser(x.porteur, x.mark, () => signatureDeBarre(x), pointsDeBarre(x));
  return out;
}

function pointsDeTole(pl: Plate): [string, Vec3][] {
  const P = (q: Pt2): Vec3 => add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z)));
  return [...pl.outline.map((q): [string, Vec3] => ['', P(q)]), ...pl.holes.map((h): [string, Vec3] => ['o', P(h.at)])];
}

/**
 * Points qui disent comment une barre soudée est tournée : aux deux abouts, ceux
 * qui distinguent le dos d'une cornière de ses ailes, le côté ouvert d'un U.
 */
function pointsDeBarre(m: Member): [string, Vec3][] {
  const f = memberFrame(m);
  const P = (s: number, q: Pt2): Vec3 => add(add(m.start, scale(f.ax, s)), add(scale(f.ay, q.y), scale(f.az, q.z)));
  const abouts = [m.cutStart, m.cutEnd].flatMap((c) =>
    pointsDeSection(getProfile(m.profileId)).map((q): [string, Vec3] => ['', P(fibreAbscissa(f, m.start, c, q), q)]),
  );
  return [...abouts, ...m.holes.map((h): [string, Vec3] => ['o', P(h.s, h.at)])];
}

function pointsDeSection(p: Profile): Pt2[] {
  const [y, z] = [p.b / 2, p.h / 2];
  switch (p.shape) {
    case 'I':
      return [{ y: 0, z }, { y: 0, z: -z }];
    case 'U':
    case 'C':
      return [{ y: -p.cy, z }, { y: -p.cy, z: -z }, { y: 0, z: 0 }];
    case 'L':
      return [{ y: -p.cy, z: -p.cz }, { y: p.a2 - p.cy, z: -p.cz }, { y: -p.cy, z: p.a - p.cz }];
    case 'Z':
      return [{ y: p.aile - p.cy, z: -p.cz }, { y: p.t - p.aile2 - p.cy, z: p.h - p.cz }];
    case 'RECT':
      return [{ y, z: 0 }, { y: -y, z: 0 }];
    default:
      return [{ y, z: 0 }, { y: -y, z: 0 }, { y: 0, z }, { y: 0, z: -z }];
  }
}

/**
 * Écriture d'une pièce finie : la barre, et chaque pièce soudée à sa place.
 *
 * ⚠ La barre et ce qu'elle porte se retournent ENSEMBLE. Deux traverses débitées
 * à l'identique, dont l'une reçoit ses échantignolles à droite et l'autre à
 * gauche, sont la même pièce si l'une se retourne sur l'autre barre ET
 * échantignolles comprises, et deux pièces sinon.
 */
export function ecrireAssemblage(
  m: Member,
  pieces: readonly PieceSoudee[],
  cle: (x: PieceSoudee) => string,
): string {
  const b = barreNue(m);
  const cles = pieces.map(cle);
  return plusPetite(
    retournementsDe(b.profil).map((g) => {
      const soudees = pieces.map((x, i) => {
        const points = x.points.map(({ nom, s, at }) => {
          const q = retourner(g, at);
          return `${nom}${auPas(g.sens > 0 ? s : b.longueur - s)},${auPas(q.y)},${auPas(q.z)}`;
        });
        return `${cles[i]}@${points.sort().join(' ')}`;
      });
      return `${ecrire(presenter(b, g))}#${soudees.sort().join(';')}`;
    }),
  );
}
