import type { BoltPlacement } from '../../../core/build/bolts';
import type { Haunch, Plate, StructuralModel } from '../../../core/build/types';
import { boulonsDe } from '../../../core/edition3d/ensemble';
import { genreDe } from '../../../core/edition3d/inventaire';
import { lexique } from '../../../core/edition3d/lexique';
import type { Member } from '../../../core/geometry/member';
import type { Weld } from '../../../core/geometry/weld';
import { ranger, type Groupe } from '../../dao/valeurs';
import { nomDuGenre } from '../nommer';

/** Une sélection, rangée par sortes d'objets : chacune a ses propriétés. */
export interface Tri {
  readonly barres: readonly Member[];
  readonly toles: readonly Plate[];
  readonly jarrets: readonly Haunch[];
  readonly cordons: readonly Weld[];
  readonly boulons: readonly { readonly id: string; readonly b: BoltPlacement }[];
}

export function trier(m: StructuralModel, ids: readonly string[]): Tri {
  const lx = lexique(m);
  const boulons = boulonsDe(m);
  return {
    barres: ids.flatMap((id) => lx.barres.get(id) ?? []),
    toles: ids.flatMap((id) => lx.toles.get(id) ?? []),
    jarrets: ids.flatMap((id) => lx.jarrets.get(id) ?? []),
    cordons: ids.flatMap((id) => lx.cordons.get(id) ?? []),
    boulons: ids.flatMap((id) => {
      const b = boulons.get(id);
      return b ? [{ id, b }] : [];
    }),
  };
}

export const sortesDe = (t: Tri): number => Object.values(t).filter((l: readonly unknown[]) => l.length > 0).length;

/** Les genres d'une sélection, le plus nombreux d'abord. */
export function groupesDe(m: StructuralModel, ids: readonly string[]): Groupe[] {
  const genre = genreDe(m);
  return ranger(ids, (id) => {
    const g = genre(id);
    return g ? nomDuGenre(g) : 'Boulon';
  });
}
