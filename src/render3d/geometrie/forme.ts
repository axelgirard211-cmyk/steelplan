import type { Mouvement } from '../../core/edition3d/mouvement';
import type { Vec3 } from '../../core/math/vec3';
import type { Solide } from './solide';

/** Placement d'une forme dans le bâtiment : son repère, direct et orthonormé. */
export interface Pose {
  readonly x: Vec3;
  readonly y: Vec3;
  readonly z: Vec3;
  readonly o: Vec3;
}

/** La même place, emmenée par un mouvement. */
export const mener = ({ x, y, z, o }: Pose, m: Mouvement): Pose => ({ x: m.direction(x), y: m.direction(y), z: m.direction(z), o: m.point(o) });

/**
 * Une pièce à dessiner : une forme et son placement.
 *
 * `cle` décrit ENTIÈREMENT la forme : deux pièces de même clé se dessinent avec
 * le même solide, taillé une fois. ⚠ Tout ce qui change la forme doit y figurer ;
 * un perçage oublié dans la clé donnerait à une barre les trous d'une autre.
 */
export interface Forme {
  readonly cle: string;
  readonly tailler: () => Solide;
  readonly pose: Pose;
}

/** Longueur dans une clé, au centième de millimètre. */
export const mm = (v: number): string => (Math.round(v * 100) / 100 + 0).toString();

/** Pente ou composante de direction dans une clé. */
export const pente = (v: number): string => (Math.round(v * 1e5) / 1e5 + 0).toString();
