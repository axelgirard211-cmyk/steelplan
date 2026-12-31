import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../defaults';
import { dansLUnite, leftSlopeRad, ridgeHeight, rightSlopeRad, type GridParams } from '../grid';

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

describe('changer l’unité de pente', () => {
  const pentes = (g: GridParams): [number, number] => [g.slope, g.slopeRight];

  it('garde la toiture, et change le nombre', () => {
    // ⚠ Le nombre restait : 10 % devenaient 10 degrés, et le faîtage montait de 76 cm sans un mot.
    const D = DEFAULT_PROJECT.grid;
    const deg = dansLUnite(D, 'degres');
    expect(deg.slopeUnit).toBe('degres');
    expect(deg.slope).toBe(5.711);
    expect(ridgeHeight(deg)).toBeCloseTo(ridgeHeight(D), 0);
    expect(dansLUnite({ ...D, slopeUnit: 'degres', slope: 45 }, 'pourcent').slope).toBe(100);
  });

  it('revient au nombre de départ, versant droit compris', () => {
    for (const slope of [3, 5, 6, 7.5, 8, 10, 12, 15, 33.3, 40, 100, 0]) {
      for (const [u, v] of [['pourcent', 'degres'], ['degres', 'pourcent']] as const) {
        const g: GridParams = { ...G, slopeUnit: u, slope: Math.min(slope, 75), slopeRight: 25 };
        expect(pentes(dansLUnite(dansLUnite(g, v), u)), `${slope} ${u}`).toEqual(pentes(g));
      }
    }
  });

  it('ne change rien quand l’unité est déjà la bonne', () => {
    expect(dansLUnite(G, 'pourcent')).toBe(G);
  });
});
