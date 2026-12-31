import { describe, expect, it } from 'vitest';
import { surDeuxAppuis, uniforme, type ChargesDePoutre } from '../poutre';

/** Formulaire de résistance des matériaux : portée 6 m, EI d'un UPE 160. */
const L = 6000;
const EI = 210_000 * 9.11e6;
const sous = (c: Partial<ChargesDePoutre>) => surDeuxAppuis(L, { reparties: [], ponctuelles: [], ...c }, EI);

describe('poutre sur deux appuis', () => {
  it('sous charge répartie : qL²/8, qL/2 et 5qL⁴/384EI', () => {
    const r = surDeuxAppuis(L, uniforme(L, 1.5), EI);
    expect(r.moment).toBeCloseTo((1.5 * L * L) / 8, 3);
    expect(r.tranchant).toBeCloseTo((1.5 * L) / 2, 6);
    expect(r.fleche).toBeCloseTo((5 * 1.5 * L ** 4) / (384 * EI), 4);
  });

  it('sous une charge au milieu : PL/4, P/2 et PL³/48EI', () => {
    const r = sous({ ponctuelles: [{ s: L / 2, v: 5000 }] });
    expect(r.moment).toBeCloseTo((5000 * L) / 4, 3);
    expect(r.tranchant).toBeCloseTo(2500, 6);
    expect(r.fleche).toBeCloseTo((5000 * L ** 3) / (48 * EI), 4);
  });

  it('sous deux charges symétriques : Pa entre elles, Pa(3L² − 4a²)/24EI au milieu', () => {
    const [P, a] = [4000, 965];
    const r = sous({ ponctuelles: [{ s: a, v: P }, { s: L - a, v: P }] });
    expect(r.moment).toBeCloseTo(P * a, 3);
    expect(r.fleche).toBeCloseTo((P * a * (3 * L * L - 4 * a * a)) / (24 * EI), 4);
  });

  it('trouve le maximum là où il est : charge décentrée, puis répartie en plus', () => {
    // Pab/L au droit de la charge ; la flèche, plus près du milieu : Pb(L² − b²)^1,5 / (9√3·EI·L).
    const [P, a] = [5000, 4500];
    const b = L - a;
    const seule = sous({ ponctuelles: [{ s: a, v: P }] });
    expect(seule.moment).toBeCloseTo((P * a * b) / L, 3);
    expect(seule.tranchant).toBeCloseTo((P * a) / L, 6);
    expect(seule.fleche / ((P * b * (L * L - b * b) ** 1.5) / (9 * Math.sqrt(3) * EI * L))).toBeCloseTo(1, 3);
    // Avec 1 N/mm : R0 = 3000 + 1250 = 4250, l'effort tranchant s'annule à 4 250 mm, avant la charge.
    expect(sous({ ...uniforme(L, 1), ponctuelles: [{ s: a, v: P }] }).moment).toBeCloseTo(4250 ** 2 / 2, 3);
  });

  it('sous une charge répartie sur [0, c] : R0 = qc(2L − c)/2L, et R0²/2q là où elle s’annule', () => {
    const [q, c] = [2, 4500];
    const r = sous({ reparties: [{ de: 0, a: c, q }] });
    const r0 = (q * c * (2 * L - c)) / (2 * L);
    expect(r.appuis[0]).toBeCloseTo(r0, 6);
    expect(r.appuis[1]).toBeCloseTo(q * c - r0, 6);
    expect(r.moment).toBeCloseTo((r0 * r0) / (2 * q), 3);
    // Flèche sous la charge : qx/(24·L·EI) × [c²(2L − c)² − 2c·x²(2L − c) + L·x³].
    const y = (x: number): number => ((q * x) / (24 * L * EI)) * (c * c * (2 * L - c) ** 2 - 2 * c * x * x * (2 * L - c) + L * x ** 3);
    expect(r.fleche / Math.max(...Array.from({ length: c }, (_, x) => y(x)))).toBeCloseTo(1, 3);
  });

  it('deux moitiés de charge font une charge entière', () => {
    const r = sous({ reparties: [{ de: 0, a: 2000, q: 1.5 }, { de: 2000, a: L, q: 1.5 }] });
    const entiere = surDeuxAppuis(L, uniforme(L, 1.5), EI);
    expect(r.moment).toBeCloseTo(entiere.moment, 3);
    expect(r.fleche).toBeCloseTo(entiere.fleche, 6);
  });

  it('change de sens avec la charge, et ne rend rien sans elle', () => {
    expect(surDeuxAppuis(L, uniforme(L, -1.5), EI).moment).toBeCloseTo((-1.5 * L * L) / 8, 3);
    expect(sous({})).toEqual({ moment: 0, tranchant: 0, fleche: 0, appuis: [0, 0] });
  });
});
