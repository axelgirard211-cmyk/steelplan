/**
 * FENÊTRE SUR UN PARCOURS — la part d'un joint que couvre un cordon plus court que lui.
 *
 * Le joint est une suite de tronçons, connus par leurs longueurs : les rives d'une tôle,
 * les côtés d'une section. Cinq centimètres de cordon demandés sur un tour de soixante
 * n'en montrent que cinq, là où on les a posés.
 */
export interface Morceau {
  /** Rang du tronçon, et ce qu'on en garde, de 0 à 1. */
  readonly i: number;
  readonly t0: number;
  readonly t1: number;
}

/**
 * Les tronçons, ou leurs bouts, à moins d'une demi-`longueur` de l'abscisse `centre`.
 * Fermé, le parcours tourne ; ouvert, la fenêtre glisse pour y tenir. À deux pour cent
 * près — un périmètre de catalogue contre un tracé à facettes —, c'est le joint entier.
 */
export function fenetre(longueurs: readonly number[], centre: number, longueur: number, ferme: boolean): Morceau[] {
  const total = longueurs.reduce((t, l) => t + l, 0);
  if (longueur > 0.98 * total - 1) return longueurs.map((_, i) => ({ i, t0: 0, t1: 1 }));
  const debut = ferme ? centre - longueur / 2 : Math.max(0, Math.min(total - longueur, centre - longueur / 2));
  const out: Morceau[] = [];
  for (const tour of ferme ? [-total, 0, total] : [0]) {
    let s = tour;
    longueurs.forEach((l, i) => {
      const [x, y] = [Math.max(s, debut), Math.min(s + l, debut + longueur)];
      if (y - x > 0.01) out.push({ i, t0: (x - s) / l, t1: (y - s) / l });
      s += l;
    });
  }
  return out;
}
