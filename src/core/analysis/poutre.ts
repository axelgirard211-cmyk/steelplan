/**
 * POUTRE SUR DEUX APPUIS, sous des charges réparties et ponctuelles.
 *
 * Solution exacte. Une panne ou une lisse n'a qu'une charge uniforme ; un montant
 * d'ouverture reçoit une lisse par niveau et la fermeture sur une partie de sa hauteur, et
 * la lisse qui le tient, son bardage plus deux montants.
 */

export interface ChargePonctuelle {
  /** Abscisse depuis le premier appui (mm). */
  readonly s: number;
  /** Intensité (N). */
  readonly v: number;
}

export interface ChargeRepartie {
  /** Abscisses entre lesquelles elle s'applique (mm). */
  readonly de: number;
  readonly a: number;
  /** Intensité (N/mm). */
  readonly q: number;
}

export interface ChargesDePoutre {
  readonly reparties: readonly ChargeRepartie[];
  readonly ponctuelles: readonly ChargePonctuelle[];
}

export interface EffortsDePoutre {
  /** Moment le plus grand, du signe de la charge (N·mm). */
  readonly moment: number;
  /** Effort tranchant le plus grand, en valeur absolue (N). */
  readonly tranchant: number;
  /** Flèche la plus grande, en valeur absolue (mm). */
  readonly fleche: number;
  /** Réactions des deux appuis (N). */
  readonly appuis: readonly [number, number];
}

/** Charge uniforme sur toute la portée. */
export const uniforme = (portee: number, q: number): ChargesDePoutre => ({ reparties: [{ de: 0, a: portee, q }], ponctuelles: [] });

/** Les mêmes charges, multipliées par un coefficient. */
export const ponderer = (c: ChargesDePoutre, k: number): ChargesDePoutre => ({
  reparties: c.reparties.map((x) => ({ ...x, q: k * x.q })),
  ponctuelles: c.ponctuelles.map((x) => ({ ...x, v: k * x.v })),
});

/** Tronçons où l'on cherche la flèche maximale : à cette finesse, moins de 0,1 % d'écart. */
const TRONCONS = 60;

/** Ce qui dépasse de zéro : une charge ne compte qu'au-delà de son abscisse. */
const plus = (x: number): number => Math.max(0, x);

export function surDeuxAppuis(portee: number, { reparties, ponctuelles }: ChargesDePoutre, ei: number): EffortsDePoutre {
  const L = portee;
  const somme = (f: (c: ChargePonctuelle) => number, g: (c: ChargeRepartie) => number): number =>
    ponctuelles.reduce((t, c) => t + f(c), 0) + reparties.reduce((t, c) => t + g(c), 0);

  const r1 = somme((c) => (c.v * c.s) / L, (c) => (c.q * (c.a ** 2 - c.de ** 2)) / (2 * L));
  const r0 = somme((c) => c.v, (c) => c.q * (c.a - c.de)) - r1;
  const tranchant = (x: number): number => r0 - somme((c) => (x > c.s ? c.v : 0), (c) => c.q * (plus(x - c.de) - plus(x - c.a)));
  const moment = (x: number): number => r0 * x - somme((c) => c.v * plus(x - c.s), (c) => (c.q * (plus(x - c.de) ** 2 - plus(x - c.a) ** 2)) / 2);

  // Le moment est extrême au droit d'une charge, ou là où l'effort tranchant s'annule : il
  // varie en ligne droite d'un bord de charge au suivant.
  const bords = [0, ...ponctuelles.map((c) => c.s), ...reparties.flatMap((c) => [c.de, c.a]), L].sort((a, b) => a - b);
  const extremes = bords.flatMap((x1, i) => {
    const x0 = bords[i - 1] ?? 0;
    const pas = (x1 - x0) / 3;
    const [v1, v2] = [tranchant(x0 + pas), tranchant(x0 + 2 * pas)];
    const nul = v1 === v2 ? x0 : x0 + pas + (v1 * pas) / (v1 - v2);
    return nul > x0 && nul < x1 ? [nul, x1] : [x1];
  });
  const extreme = extremes.map(moment).reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0);

  // Double intégration de −M, la constante annulant la flèche au second appui.
  const courbure = (x: number): number =>
    (-r0 * x ** 3) / 6 + somme((c) => (c.v * plus(x - c.s) ** 3) / 6, (c) => (c.q * (plus(x - c.de) ** 4 - plus(x - c.a) ** 4)) / 24);
  const pente = courbure(L) / L;
  const fleches = Array.from({ length: TRONCONS + 1 }, (_, i) => Math.abs(courbure((i * L) / TRONCONS) - (pente * i * L) / TRONCONS) / ei);
  return { moment: extreme, tranchant: Math.max(Math.abs(r0), Math.abs(r1)), fleche: Math.max(...fleches), appuis: [r0, r1] };
}
