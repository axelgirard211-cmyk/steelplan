import { listerBoulons, type BoltPlacement } from '../build/bolts';
import type { StructuralModel } from '../build/types';

/**
 * DÉSIGNER UN BOULON.
 *
 * Il n'est écrit nulle part dans le projet : il vient de trous qui se font face. On le désigne
 * pourtant comme une pièce, par l'endroit où porte sa tête, et ce que l'on en fait s'écrit dans
 * ses trous.
 */
const PREFIXE_BOULON = 'BOULON@';

export const estUnBoulon = (id: string): boolean => id.startsWith(PREFIXE_BOULON);

const dixieme = (v: number): string => String(Math.round(v * 10) / 10 + 0);

export const idDuBoulon = ({ at }: Pick<BoltPlacement, 'at'>): string => `${PREFIXE_BOULON}${dixieme(at.x)}|${dixieme(at.y)}|${dixieme(at.z)}`;

const BOULONS = new WeakMap<StructuralModel, ReadonlyMap<string, BoltPlacement>>();

/** Les boulons du modèle, par identifiant. */
export function boulonsDe(m: StructuralModel): ReadonlyMap<string, BoltPlacement> {
  let l = BOULONS.get(m);
  if (!l) BOULONS.set(m, (l = new Map(listerBoulons(m.members, m.plates).map((b) => [idDuBoulon(b), b]))));
  return l;
}
