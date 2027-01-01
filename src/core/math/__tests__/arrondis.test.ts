import { describe, expect, it } from 'vitest';
import { auDessus, auDixieme, enDessous } from '../arrondis';

/** Une cote lue sur le modèle sort du calcul à une poussière près : elle ne doit pas changer d'arrondi pour cela. */
describe('arrondir une cote lue sur le modèle', () => {
  const POUSSIERES = [-1e-6, -1e-9, 0, 1e-9, 1e-6];

  it('au-dessus : 167 mm à une poussière près restent 167 mm, et 167,1 en font 168', () => {
    for (const e of POUSSIERES) expect(auDessus(167 + e)).toBe(167);
    expect(auDessus(167.1)).toBe(168);
    for (const e of POUSSIERES) expect(auDessus(170 + e, 10)).toBe(170);
    expect(auDessus(171, 10)).toBe(180);
  });

  it('en dessous : 167 mm à une poussière près restent 167 mm, et 166,9 en font 166', () => {
    for (const e of POUSSIERES) expect(enDessous(167 + e)).toBe(167);
    expect(enDessous(166.9)).toBe(166);
    for (const e of POUSSIERES) expect(enDessous(170 + e, 10)).toBe(170);
    expect(enDessous(169, 10)).toBe(160);
  });

  it('au dixième, pareil des deux côtés d’un axe', () => {
    for (const e of POUSSIERES) expect([auDixieme(12.35 + e), auDixieme(-12.35 + e)]).toEqual([12.4, -12.4]);
    expect(auDixieme(12.34)).toBe(12.3);
  });

  it('ne rend jamais −0, qui ferait deux repères de la même tôle', () => {
    for (const v of [auDessus(-0.5), enDessous(-1e-9), auDixieme(-0.01)]) expect(Object.is(v, 0)).toBe(true);
  });
});
