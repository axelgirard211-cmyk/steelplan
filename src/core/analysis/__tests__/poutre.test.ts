import { describe, expect, it } from 'vitest';
import { surDeuxAppuis } from '../poutre';

/** Formulaire de résistance des matériaux : portée 6 m, EI d'un UPE 160. */
const L = 6000;
const EI = 210_000 * 9.11e6;

describe('poutre sur deux appuis', () => {
  it('sous charge répartie : qL²/8, qL/2 et 5qL⁴/384EI', () => {
    const r = surDeuxAppuis(L, 1.5, [], EI);
    expect(r.moment).toBeCloseTo((1.5 * L * L) / 8, 3);
    expect(r.tranchant).toBeCloseTo((1.5 * L) / 2, 6);
    expect(r.fleche).toBeCloseTo((5 * 1.5 * L ** 4) / (384 * EI), 4);
  });

  it('sous une charge au milieu : PL/4, P/2 et PL³/48EI', () => {
    const r = surDeuxAppuis(L, 0, [{ s: L / 2, v: 5000 }], EI);
    expect(r.moment).toBeCloseTo((5000 * L) / 4, 3);
    expect(r.tranchant).toBeCloseTo(2500, 6);
    expect(r.fleche).toBeCloseTo((5000 * L ** 3) / (48 * EI), 4);
  });

  it('sous deux charges symétriques : Pa entre elles, Pa(3L² − 4a²)/24EI au milieu', () => {
    const [P, a] = [4000, 965];
    const r = surDeuxAppuis(L, 0, [{ s: a, v: P }, { s: L - a, v: P }], EI);
    expect(r.moment).toBeCloseTo(P * a, 3);
    expect(r.fleche).toBeCloseTo((P * a * (3 * L * L - 4 * a * a)) / (24 * EI), 4);
  });

  it('trouve le maximum là où il est : charge décentrée, puis répartie en plus', () => {
    // Pab/L au droit de la charge ; la flèche, plus près du milieu : Pb(L² − b²)^1,5 / (9√3·EI·L).
    const [P, a] = [5000, 4500];
    const b = L - a;
    const seule = surDeuxAppuis(L, 0, [{ s: a, v: P }], EI);
    expect(seule.moment).toBeCloseTo((P * a * b) / L, 3);
    expect(seule.tranchant).toBeCloseTo((P * a) / L, 6);
    expect(seule.fleche / ((P * b * (L * L - b * b) ** 1.5) / (9 * Math.sqrt(3) * EI * L))).toBeCloseTo(1, 3);
    // Avec 1 N/mm : R0 = 3000 + 1250 = 4250, l'effort tranchant s'annule à 4 250 mm, avant la charge.
    expect(surDeuxAppuis(L, 1, [{ s: a, v: P }], EI).moment).toBeCloseTo(4250 ** 2 / 2, 3);
  });

  it('change de sens avec la charge', () => {
    expect(surDeuxAppuis(L, -1.5, [], EI).moment).toBeCloseTo((-1.5 * L * L) / 8, 3);
    expect(surDeuxAppuis(L, 0, [], EI)).toEqual({ moment: 0, tranchant: 0, fleche: 0 });
  });
});
