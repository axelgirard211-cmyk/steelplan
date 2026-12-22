import { largeurTexte } from '../metriques';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';

/**
 * Textes d'une planche qui s'écrivent l'un sur l'autre, « a / b ».
 *
 * La boîte de chaque texte est prise à sa largeur vraie en Helvetica, tournée
 * comme lui ; deux boîtes se touchent quand aucune de leurs quatre directions ne
 * les sépare de `jeu` millimètres.
 */
export function textesSuperposes(s: Sheet, jeu = 0): string[] {
  const boites = s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [{ texte: e.texte, coins: coinsDe(e) }] : []));
  const out: string[] = [];
  for (const [i, a] of boites.entries()) {
    for (const b of boites.slice(i + 1)) if (seCroisent(a.coins, b.coins, jeu)) out.push(`${a.texte} / ${b.texte}`);
  }
  return out;
}

/** Les quatre coins du texte, de sa ligne de base au sommet de ses capitales. */
export function coinsDe(e: Extract<DrawEntity, { kind: 'texte' }>): Pt[] {
  const l = largeurTexte(e.texte, e.hauteur, e.gras);
  const x0 = e.ancrage === 'droite' ? -l : e.ancrage === 'centre' ? -l / 2 : 0;
  const y0 = e.ligneDeBase === 'haut' ? -e.hauteur : e.ligneDeBase === 'milieu' ? -e.hauteur / 2 : 0;
  const [c, si] = [Math.cos((e.rotation * Math.PI) / 180), Math.sin((e.rotation * Math.PI) / 180)];
  return [
    [x0, y0],
    [x0 + l, y0],
    [x0 + l, y0 + e.hauteur],
    [x0, y0 + e.hauteur],
  ].map(([x, y]) => ({ x: e.at.x + (x as number) * c - (y as number) * si, y: e.at.y + (x as number) * si + (y as number) * c }));
}

/** Deux rectangles, même tournés, se touchent-ils à `jeu` près ? */
export function seCroisent(a: readonly Pt[], b: readonly Pt[], jeu: number): boolean {
  for (const r of [a, b]) {
    for (const [p, q] of [[r[0], r[1]], [r[1], r[2]]] as [Pt, Pt][]) {
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const [nx, ny] = [(q.x - p.x) / l, (q.y - p.y) / l];
      const [pa, pb] = [a, b].map((z) => z.map((t) => t.x * nx + t.y * ny)) as [number[], number[]];
      if (Math.max(...pa) + jeu <= Math.min(...pb) || Math.max(...pb) + jeu <= Math.min(...pa)) return false;
    }
  }
  return true;
}
