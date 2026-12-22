import type { BoltPlacement } from '../../../core/build/bolts';
import type { Haunch, Plate, StructuralModel } from '../../../core/build/types';
import { boulonsDe } from '../../../core/edition3d/ensemble';
import { genreDe } from '../../../core/edition3d/inventaire';
import { lexique } from '../../../core/edition3d/lexique';
import type { Member } from '../../../core/geometry/member';
import type { Weld } from '../../../core/geometry/weld';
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

/** Une partie de la sélection que l'on peut prendre à part : « Poteau × 4 ». */
export interface Groupe {
  readonly nom: string;
  readonly ids: readonly string[];
}

/** Les genres d'une sélection, le plus nombreux d'abord. */
export function groupesDe(m: StructuralModel, ids: readonly string[]): Groupe[] {
  const genre = genreDe(m);
  const l = new Map<string, string[]>();
  for (const id of ids) {
    const g = genre(id);
    const nom = g ? nomDuGenre(g) : 'Boulon';
    const x = l.get(nom);
    if (x) x.push(id);
    else l.set(nom, [id]);
  }
  return [...l].map(([nom, x]) => ({ nom, ids: x })).sort((a, b) => b.ids.length - a.ids.length);
}

/** « Poteau », ou « Poteau × 4 ». */
export const enNombre = (nom: string, n: number): string => (n === 1 ? nom : `${nom} × ${n}`);

/** La valeur que ces pièces ont en commun ; `null` si elles diffèrent. */
export function commun<T>(l: readonly T[]): T | null {
  const [a] = l;
  return a !== undefined && l.every((x) => x === a) ? a : null;
}

/** Une cote lue au dixième : assez pour l'atelier, et sans la poussière des calculs. */
export const auDixieme = (v: number): number => Math.round(v * 10) / 10 + 0;

/** La cote que ces pièces ont en commun, au dixième. */
export const coteCommune = (l: readonly number[]): number | null => commun(l.map(auDixieme));
