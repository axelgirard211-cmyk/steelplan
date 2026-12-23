import { describe, expect, it } from 'vitest';
import { fenetre, type Morceau } from '../fenetre';

/** Le tour d'une tôle de 100 × 50. */
const TOUR = [100, 50, 100, 50];
const longueur = (l: readonly number[], m: readonly Morceau[]): number => m.reduce((t, { i, t0, t1 }) => t + (t1 - t0) * (l[i] as number), 0);
const lisible = (m: readonly Morceau[]): number[][] => m.map(({ i, t0, t1 }) => [i, Math.round(t0 * 100) / 100, Math.round(t1 * 100) / 100]);

describe('fenêtre sur un joint', () => {
  it('rend le joint entier au cordon qui le couvre, à deux pour cent près', () => {
    for (const l of [300, 296, 500]) expect(lisible(fenetre(TOUR, 10, l, true))).toEqual([[0, 0, 1], [1, 0, 1], [2, 0, 1], [3, 0, 1]]);
  });

  it('glisse pour tenir dans un joint ouvert', () => {
    expect(lisible(fenetre([100], 0, 40, false))).toEqual([[0, 0, 0.4]]);
    expect(lisible(fenetre([100], 50, 40, false))).toEqual([[0, 0.3, 0.7]]);
    expect(lisible(fenetre([100], 95, 40, false))).toEqual([[0, 0.6, 1]]);
  });

  it('passe le départ d’un joint fermé', () => {
    expect(lisible(fenetre(TOUR, 0, 40, true))).toEqual([[3, 0.6, 1], [0, 0, 0.2]]);
    expect(lisible(fenetre(TOUR, 100, 40, true))).toEqual([[0, 0.8, 1], [1, 0, 0.4]]);
  });

  it('garde la longueur demandée, où qu’on la pose', () => {
    for (const ferme of [true, false]) {
      for (let centre = 0; centre <= 300; centre += 12.5) {
        for (const l of [5, 80, 170, 290]) expect(longueur(TOUR, fenetre(TOUR, centre, l, ferme)), `${ferme} ${centre} ${l}`).toBeCloseTo(l, 6);
      }
    }
  });
});
