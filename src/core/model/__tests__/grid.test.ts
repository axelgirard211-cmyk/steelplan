import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../defaults';
import { leftSlopeRad, rightSlopeRad, type GridParams } from '../grid';

const G: GridParams = { ...DEFAULT_PROJECT.grid, slope: 8, slopeRight: 25 };

describe('pente du versant droit', () => {
  it('vaut celle saisie quand les versants sont dissymétriques', () => {
    expect(rightSlopeRad({ ...G, asymmetric: true })).toBeCloseTo(Math.atan(0.25), 12);
  });

  it('suit celle du versant gauche tant que les versants sont symétriques', () => {
    expect(rightSlopeRad({ ...G, asymmetric: false })).toBe(leftSlopeRad(G));
  });

  it('ne garde rien d’une ancienne dissymétrie quand le toit n’a plus qu’une pente', () => {
    // ⚠ Passer d'un toit dissymétrique à un versant unique gardait l'ancienne pente droite :
    // les platines et les pannes étaient calculées sur un versant qui n'existe plus.
    expect(rightSlopeRad({ ...G, roofType: 'monopente', asymmetric: true })).toBe(leftSlopeRad(G));
  });
});
