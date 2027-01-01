import { add, dot, normalize, scale, v3, type Vec3 } from '../math/vec3';
import { fibreAbscissa, memberFrame, type CutPlane, type Member, type MemberFrame } from './member';

/**
 * COUPE D'ABOUT DANS LE REPÈRE DE LA BARRE.
 *
 * Un plan de coupe est un plan de l'ESPACE : déplacer la barre sans lui la
 * scierait de travers. Écrite dans le repère de la barre, la coupe la suit
 * partout — déplacée, tournée, retournée en miroir ou recopiée ailleurs.
 */
export interface CoupeDAbout {
  /** De l'about au plan de coupe, sur l'axe, vers l'intérieur de la barre (mm). */
  readonly retrait: number;
  /** Normale vers l'extérieur de la barre : x le long de l'axe, y en largeur, z en hauteur. */
  readonly normale: Vec3;
  /** Coupe franche : la main a détaché cet about, aucun nœud ne le reprend, si près qu'il soit. */
  readonly franche?: true;
}

export type Bout = 'start' | 'end';
export const BOUTS: readonly Bout[] = ['start', 'end'];

/** Sens de l'axe qui sort de la barre par cet about. */
export const sortant = (bout: Bout): 1 | -1 => (bout === 'end' ? 1 : -1);

/** Coupe d'équerre, au ras de l'about. */
export const coupeDroite = (bout: Bout): CoupeDAbout => ({ retrait: 0, normale: v3(sortant(bout), 0, 0) });

/** La coupe d'un about, telle que la porte la barre. */
export function lireCoupe(m: Member, bout: Bout): CoupeDAbout {
  const f = memberFrame(m);
  const plan = bout === 'start' ? m.cutStart : m.cutEnd;
  const s = fibreAbscissa(f, m.start, plan, { y: 0, z: 0 });
  const longueur = dot(v3(m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z), f.ax);
  return {
    retrait: bout === 'start' ? s : longueur - s,
    normale: v3(dot(plan.normal, f.ax), dot(plan.normal, f.ay), dot(plan.normal, f.az)),
  };
}

/** Le plan de coupe qu'elle donne sur une barre de repère `f`, à l'about `q`. */
export function poserCoupe(f: MemberFrame, q: Vec3, bout: Bout, c: CoupeDAbout): CutPlane {
  const { x, y, z } = c.normale;
  return {
    point: add(q, scale(f.ax, -sortant(bout) * c.retrait)),
    normal: normalize(add(scale(f.ax, x), add(scale(f.ay, y), scale(f.az, z)))),
  };
}

/** La normale regarde-t-elle franchement dehors ? Au-delà de 80°, on ne scie plus, on refend. */
export const coupePossible = (c: CoupeDAbout, bout: Bout): boolean => sortant(bout) * normalize(c.normale).x > 0.17;

/**
 * Angles de coupe d'un about (degrés), comme on les règle à la scie : biais vu
 * de face, dans la hauteur du profil, et biais vu de dessus, dans sa largeur.
 */
export function anglesDeCoupe(c: CoupeDAbout, bout: Bout): { readonly hauteur: number; readonly largeur: number } {
  const n = c.normale;
  const x = sortant(bout) * n.x;
  const deg = (v: number): number => (Math.atan2(v, x) * 180) / Math.PI;
  return { hauteur: deg(n.z), largeur: deg(n.y) };
}

/** La coupe de ces deux biais, au même retrait. */
export function coupeAuxAngles(bout: Bout, retrait: number, hauteur: number, largeur: number): CoupeDAbout {
  const tan = (d: number): number => Math.tan((d * Math.PI) / 180);
  return { retrait, normale: normalize(v3(sortant(bout), tan(largeur), tan(hauteur))) };
}
