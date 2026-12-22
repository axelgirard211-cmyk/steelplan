/**
 * POUTRE SUR DEUX APPUIS, sous une charge répartie et des charges ponctuelles.
 *
 * Solution exacte, par superposition : c'est la lisse qui tient les montants d'une
 * ouverture, chargée par son bardage sur toute sa longueur et par eux en deux points.
 */

export interface ChargePonctuelle {
  /** Abscisse depuis le premier appui (mm). */
  readonly s: number;
  /** Intensité (N), dans le sens de la charge répartie. */
  readonly v: number;
}

export interface EffortsDePoutre {
  /** Moment le plus grand, du signe de la charge (N·mm). */
  readonly moment: number;
  /** Effort tranchant le plus grand, en valeur absolue (N). */
  readonly tranchant: number;
  /** Flèche la plus grande, en valeur absolue (mm). */
  readonly fleche: number;
}

/** Tronçons où l'on cherche la flèche maximale : à cette finesse, moins de 0,1 % d'écart. */
const TRONCONS = 60;

export function surDeuxAppuis(portee: number, q: number, charges: readonly ChargePonctuelle[], ei: number): EffortsDePoutre {
  const L = portee;
  const r0 = (q * L) / 2 + charges.reduce((t, c) => t + (c.v * (L - c.s)) / L, 0);
  const r1 = (q * L) / 2 + charges.reduce((t, c) => t + (c.v * c.s) / L, 0);
  const moment = (x: number): number => r0 * x - (q * x * x) / 2 - charges.reduce((t, c) => t + (x > c.s ? c.v * (x - c.s) : 0), 0);

  // Le moment est extrême au droit d'une charge, ou là où l'effort tranchant s'annule.
  const abscisses = charges.map((c) => c.s);
  let v = r0;
  let x = 0;
  for (const c of [...charges].sort((a, b) => a.s - b.s).concat({ s: L, v: 0 })) {
    const nul = q !== 0 ? x + v / q : NaN;
    if (nul > x && nul < c.s) abscisses.push(nul);
    v -= q * (c.s - x) + c.v;
    x = c.s;
  }
  const extreme = abscisses.map(moment).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);

  /** Flèche à l'abscisse x : formules du cours, une charge à la fois. */
  const fleche = (x: number): number => {
    const repartie = (q * x * (L ** 3 - 2 * L * x * x + x ** 3)) / 24;
    const ponctuelles = charges.reduce((t, c) => {
      // Symétrie : on se place toujours entre l'appui et la charge.
      const [a, d] = x <= c.s ? [L - c.s, x] : [c.s, L - x];
      return t + (c.v * a * d * (L * L - a * a - d * d)) / (6 * L);
    }, 0);
    return (repartie + ponctuelles) / ei;
  };
  const fleches = Array.from({ length: TRONCONS + 1 }, (_, i) => Math.abs(fleche((i * L) / TRONCONS)));
  return { moment: extreme, tranchant: Math.max(Math.abs(r0), Math.abs(r1)), fleche: Math.max(...fleches) };
}
