/** Un segment à l'écran (px). */
export interface Ligne {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

/** Rectangle de l'écran (px). */
export interface Cadre {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Ce qu'un cadre laisse voir d'une ligne, rognée côté par côté ; `null` s'il n'en reste rien. */
export function rogner(f: Cadre, { ax, ay, bx, by }: Ligne): Ligne | null {
  let [t0, t1] = [0, 1];
  for (const [p, q] of [
    [ax - bx, ax - f.x0],
    [bx - ax, f.x1 - ax],
    [ay - by, ay - f.y0],
    [by - ay, f.y1 - ay],
  ] as const) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  const [dx, dy] = [bx - ax, by - ay];
  return { ax: ax + t0 * dx, ay: ay + t0 * dy, bx: ax + t1 * dx, by: ay + t1 * dy };
}

/** Le segment entre-t-il dans le cadre ? */
export const traverse = (f: Cadre, ax: number, ay: number, bx: number, by: number): boolean => rogner(f, { ax, ay, bx, by }) !== null;

/** Une fenêtre tirée pour désigner. */
export interface Fenetre extends Cadre {
  /** Tirée vers la gauche : elle prend tout ce qu'elle touche. */
  readonly capture: boolean;
}

export const fenetreEntre = (a: { readonly x: number; readonly y: number }, b: { readonly x: number; readonly y: number }): Fenetre => ({
  x0: Math.min(a.x, b.x),
  y0: Math.min(a.y, b.y),
  x1: Math.max(a.x, b.x),
  y1: Math.max(a.y, b.y),
  capture: b.x < a.x,
});
