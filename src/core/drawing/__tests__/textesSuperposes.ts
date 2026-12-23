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

/**
 * Textes qu'un trait traverse, une fois la planche peinte dans l'ordre donné.
 *
 * Un fond de papier efface ce qui est tracé avant lui ; ce qui vient après barre
 * de nouveau. Frôler n'est pas barrer : le texte est rentré d'un cheveu.
 */
export function textesBarres(entites: readonly DrawEntity[]): string[] {
  const traits = entites.map((e) => (e.layer === 'cadre' || e.layer === 'cartouche' ? [] : segmentsDe(e)));
  return entites.flatMap((e, i) => {
    if (e.kind !== 'texte') return [];
    const coins = coinsDe(e);
    const milieu = { x: (coins[0]!.x + coins[2]!.x) / 2, y: (coins[0]!.y + coins[2]!.y) / 2 };
    let fond = -1;
    for (const [j, z] of entites.entries()) if (j < i && z.kind === 'remplissage' && z.gris === 1 && contient(z.contour, milieu)) fond = j;
    // Rentré de 0,25 mm sur chaque bord, vers le milieu.
    const r = coins.map((q) => ({ x: q.x + (milieu.x - q.x) * Math.min(0.5, 0.35 / Math.hypot(milieu.x - q.x, milieu.y - q.y)), y: q.y + (milieu.y - q.y) * Math.min(0.5, 0.25 / Math.max(0.01, Math.abs(milieu.y - q.y))) }));
    const barre = traits.some((l, j) => j > fond && l.some(([a, b]) => traverse(r, a, b)));
    return barre ? [e.texte] : [];
  });
}

function segmentsDe(e: DrawEntity): [Pt, Pt][] {
  const suite = (l: readonly Pt[], fermee: boolean): [Pt, Pt][] => l.flatMap((q, i): [Pt, Pt][] => (i > 0 ? [[l[i - 1]!, q]] : fermee ? [[l.at(-1)!, q]] : []));
  if (e.kind === 'ligne') return [[e.a, e.b]];
  if (e.kind === 'polyligne') return suite(e.points, e.fermee);
  if (e.kind !== 'cercle' && e.kind !== 'arc') return [];
  const [a0, a1] = e.kind === 'arc' ? [e.a0, e.a1] : [0, 2 * Math.PI];
  return suite(Array.from({ length: 41 }, (_, i) => ({ x: e.c.x + e.r * Math.cos(a0 + ((a1 - a0) * i) / 40), y: e.c.y + e.r * Math.sin(a0 + ((a1 - a0) * i) / 40) })), false);
}

function contient(poly: readonly Pt[], q: Pt): boolean {
  let dedans = false;
  for (const [i, a] of poly.entries()) {
    const b = poly[(i + 1) % poly.length]!;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) dedans = !dedans;
  }
  return dedans;
}

function traverse(poly: readonly Pt[], a: Pt, b: Pt): boolean {
  if (contient(poly, a) || contient(poly, b)) return true;
  const cote = (p: Pt, q: Pt, r: Pt): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return poly.some((p, i) => {
    const q = poly[(i + 1) % poly.length]!;
    return cote(a, b, p) * cote(a, b, q) < 0 && cote(p, q, a) * cote(p, q, b) < 0;
  });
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

/** Points qui bornent une entité. */
export function pointsDe(e: DrawEntity): readonly Pt[] {
  switch (e.kind) {
    case 'ligne':
      return [e.a, e.b];
    case 'polyligne':
      return e.points;
    case 'cercle':
    case 'arc':
      return [{ x: e.c.x - e.r, y: e.c.y }, { x: e.c.x + e.r, y: e.c.y }, { x: e.c.x, y: e.c.y - e.r }, { x: e.c.x, y: e.c.y + e.r }];
    case 'hachure':
    case 'remplissage':
      return e.contour;
    case 'texte':
      return coinsDe(e);
  }
}
