/** VALEURS D'UNE SÉLECTION — ce que plusieurs objets ont en commun, tel que la palette l'écrit. */

/** « Poteau », ou « Poteau × 4 ». */
export const enNombre = (nom: string, n: number): string => (n === 1 ? nom : `${nom} × ${n}`);

/** La valeur que ces objets ont en commun ; `null` s'ils n'ont pas la même. */
export function commun<T>(l: readonly T[]): T | null {
  const [a] = l;
  return a !== undefined && l.every((x) => x === a) ? a : null;
}

/** Une cote lue au dixième : assez pour l'atelier, et sans la poussière des calculs. */
export const auDixieme = (v: number): number => Math.round(v * 10) / 10 + 0;

/** La cote que ces objets ont en commun, au dixième. */
export const coteCommune = (l: readonly number[]): number | null => commun(l.map(auDixieme));

/** Des objets choisis qui se ressemblent : ce qu'ils sont, et lesquels. */
export interface Groupe {
  readonly nom: string;
  readonly ids: readonly string[];
}

/** Ces objets rangés par ce qu'ils sont, les plus nombreux d'abord. */
export function ranger(ids: readonly string[], nomDe: (id: string) => string): Groupe[] {
  const l = new Map<string, string[]>();
  for (const id of ids) {
    const nom = nomDe(id);
    const x = l.get(nom);
    if (x) x.push(id);
    else l.set(nom, [id]);
  }
  return [...l].map(([nom, x]) => ({ nom, ids: x })).sort((a, b) => b.ids.length - a.ids.length);
}
