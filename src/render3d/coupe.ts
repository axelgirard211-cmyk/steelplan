import type { Plan } from './geometrie/tranche';

/** Coupe dynamique : un plan qui rabote la scène pour voir l'intérieur. */
export interface ClipConfig {
  readonly axis: 'x' | 'y' | 'z';
  /** Position du plan en mm dans le repère du modèle. */
  readonly position: number;
  readonly flipped: boolean;
}

/** Le plan d'une coupe : la matière est retirée du côté de sa normale. */
export function planDe({ axis, position, flipped }: ClipConfig): Plan {
  const s = flipped ? -1 : 1;
  const sur = (axe: ClipConfig['axis']): number => (axis === axe ? s : 0);
  return { n: { x: sur('x'), y: sur('y'), z: sur('z') }, d: s * position };
}
