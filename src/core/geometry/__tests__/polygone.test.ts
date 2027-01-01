import { describe, expect, it } from 'vitest';
import { contient, cotesDe, jusquA, longueur2, morceaux, rectangleDe } from '../polygone';
import type { Pt2 } from '../section';

const q = (y: number, z: number): Pt2 => ({ y, z });

/** Une tôle en L : creuse, pour que rien ne tienne à la seule convexité. */
const EN_L: readonly Pt2[] = [q(0, 0), q(100, 0), q(100, 40), q(40, 40), q(40, 100), q(0, 100)];

describe('polygones', () => {
  it('tournent la normale de chaque côté vers le dehors, dans un sens de tracé comme dans l’autre', () => {
    for (const poly of [EN_L, [...EN_L].reverse()]) {
      const cotes = cotesDe(poly);
      expect(cotes).toHaveLength(6);
      for (const { a, b, dehors } of cotes) {
        const m = q((a.y + b.y) / 2, (a.z + b.z) / 2);
        expect(Math.hypot(dehors.y, dehors.z)).toBeCloseTo(1, 9);
        expect(contient(poly, q(m.y + dehors.y, m.z + dehors.z))).toBe(false);
        expect(contient(poly, q(m.y - dehors.y, m.z - dehors.z))).toBe(true);
      }
    }
  });

  it('ne font pas un côté de deux sommets confondus, et gardent le rang des autres', () => {
    expect(cotesDe([q(0, 0), q(100, 0), q(100, 0), q(100, 50), q(0, 50)]).map((k) => k.rang)).toEqual([0, 2, 3, 4]);
  });

  it('disent dedans et dehors dans un creux, et à moins d’une marge du bord', () => {
    expect(contient(EN_L, q(20, 70))).toBe(true);
    expect(contient(EN_L, q(70, 70))).toBe(false);
    expect(contient(EN_L, q(101, 20))).toBe(false);
    expect(contient(EN_L, q(101, 20), 2)).toBe(true);
    expect(contient(EN_L, q(103, 20), 2)).toBe(false);
  });

  it('disent la distance à leur matière : zéro dedans, le bord le plus proche dehors, même au fond d’un creux', () => {
    expect(jusquA(EN_L, q(20, 70))).toBe(0);
    expect(jusquA(EN_L, q(130, 20))).toBeCloseTo(30, 9);
    expect(jusquA(EN_L, q(130, -40))).toBeCloseTo(50, 9);
    expect(jusquA(EN_L, q(60, 65))).toBeCloseTo(20, 9);
  });

  it('coupent une droite à leurs bords, en autant de morceaux qu’il en faut', () => {
    const dedans = (a: Pt2, b: Pt2): [Pt2, Pt2][] => morceaux(a, b, EN_L, (x) => contient(EN_L, x));
    const [debout, ...reste] = dedans(q(-50, 60), q(150, 60));
    expect(reste).toEqual([]);
    expect(debout?.map((x) => Math.round(x.y))).toEqual([0, 40]);
    // En biais, la droite sort par le creux et rentre plus loin : vingt-huit millimètres de chaque côté.
    const biais = dedans(q(130, -10), q(-10, 130));
    expect(biais.map(([a, b]) => Math.round(longueur2(a, b)))).toEqual([28, 28]);
    expect(dedans(q(60, 60), q(150, 150))).toEqual([]);
  });

  it('recollent ce qu’un simple passage coupe, et jettent les miettes', () => {
    // La droite z = 40 longe un bord du creux : le sommet la coupe, le métal continue.
    const dans = (z: number): [Pt2, Pt2][] => morceaux(q(-10, z), q(110, z), EN_L, (x) => contient(EN_L, q(x.y, x.z - 0.5)));
    expect(dans(40).map(([a, b]) => [Math.round(a.y), Math.round(b.y)])).toEqual([[0, 100]]);
    expect(morceaux(q(-10, 5), q(110, 5), rectangleDe(0, 0.8, 0, 10), (x) => x.y > 0 && x.y < 0.8)).toEqual([]);
  });
});
