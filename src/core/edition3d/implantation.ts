import { plateFrame } from '../build/connections/geom';
import type { Plate } from '../build/types';
import { getProfile } from '../catalog/index';
import { cutLengths, memberFrame, type Member } from '../geometry/member';
import type { Vec3 } from '../math/vec3';
import { ligneDeTrace } from '../model/trusquinage';

/**
 * OÙ EST UN TROU SUR SA PIÈCE, coté comme sur le plan de débit : sur une barre, depuis
 * la pointe de l'about d'origine, là où s'accroche le mètre, et depuis la ligne d'où
 * l'atelier trace en travers ; sur une tôle, depuis ses bords.
 *
 * ⚠ Une barre commence rarement à son point de départ théorique : la fiche d'une
 * diagonale donnait ses trous 130 à 240 mm plus loin que son plan. Et le centre de
 * gravité d'une cornière n'est marqué nulle part : on y lisait 27 pour 55 du talon.
 */
export interface Implantation {
  readonly a: number;
  readonly b: number;
  /** La direction que suit chacune des deux cotes. */
  readonly versA: Vec3;
  readonly versB: Vec3;
}

/** D'où se comptent les deux cotes, tel qu'on l'écrit après « depuis ». */
export const originesDe = (x: Member | Plate): readonly [string, string] => ('outline' in x ? ['la gauche', 'le bas'] : ['le départ', ligneDeTrace(getProfile(x.profileId)).nom]);

/** Une abscisse de l'axe, lue au mètre accroché à la pointe de l'about d'origine. */
export const auMetre = (m: Member, s: number): number => s - cutLengths(m).s0;

/** Les cotes du `k`-ième trou d'une barre ou d'une tôle. */
export function implantation(x: Member | Plate, k: number): Implantation {
  if ('outline' in x) {
    const { u, v } = plateFrame(x);
    const at = x.holes[k]?.at ?? { y: 0, z: 0 };
    const bord = (c: 'y' | 'z'): number => Math.min(...x.outline.map((q) => q[c]));
    return { a: at.y - bord('y'), b: at.z - bord('z'), versA: u, versB: v };
  }
  const f = memberFrame(x);
  const t = x.holes[k];
  if (!t) return { a: 0, b: 0, versA: f.ax, versB: f.ay };
  const a = auMetre(x, t.s);
  const ligne = ligneDeTrace(getProfile(x.profileId));
  return t.through === 'z' ? { a, b: t.at.y - ligne.y, versA: f.ax, versB: f.ay } : { a, b: t.at.z - ligne.z, versA: f.ax, versB: f.az };
}
