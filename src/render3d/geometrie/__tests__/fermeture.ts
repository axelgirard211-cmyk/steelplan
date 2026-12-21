import type { Solide } from '../solide';

/**
 * Arêtes de triangles sans vis-à-vis : zéro sur un solide fermé.
 *
 * Chaque arête d'une surface fermée est parcourue une fois dans chaque sens. Les
 * sommets sont confondus au cinquantième de millimètre : un flanc et un couvercle
 * n'ont pas la même normale, donc pas le même sommet, au même endroit.
 */
export function aretesOuvertes(s: Solide): number {
  const n = s.positions.length / 3;
  const rang = new Map<string, number>();
  const point = Array.from({ length: n }, (_, i) => {
    const cle = [0, 1, 2].map((c) => Math.round((s.positions[i * 3 + c] as number) * 50)).join(',');
    let r = rang.get(cle);
    if (r === undefined) rang.set(cle, (r = rang.size));
    return r;
  });
  const solde = new Map<number, number>();
  for (let k = 0; k < s.indices.length; k += 3) {
    const t = [0, 1, 2].map((j) => point[s.indices[k + j] as number] as number);
    for (let j = 0; j < 3; j++) {
      const [a, b] = [t[j] as number, t[(j + 1) % 3] as number];
      if (a === b) continue;
      const cle = Math.min(a, b) * rang.size + Math.max(a, b);
      solde.set(cle, (solde.get(cle) ?? 0) + (a < b ? 1 : -1));
    }
  }
  return [...solde.values()].filter((v) => v !== 0).length;
}
