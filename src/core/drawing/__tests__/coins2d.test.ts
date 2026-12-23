import { describe, expect, it } from 'vitest';
import { auCoin, tousLesCoins, type Coin } from '../coins2d';
import { pt, type DrawEntity, type Pt } from '../scene';

type Arc = Extract<DrawEntity, { kind: 'arc' }>;
type Polyligne = Extract<DrawEntity, { kind: 'polyligne' }>;
const ligne = (x0: number, y0: number, x1: number, y1: number): Extract<DrawEntity, { kind: 'ligne' }> => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour' });
const poly = (points: Pt[], fermee = false): Polyligne => ({ kind: 'polyligne', points, fermee, layer: 'cachee' });
const net = <T,>(x: T): T => JSON.parse(JSON.stringify(x, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 + 0 : v))) as T;
const sur = (a: Arc, t: number): Pt => net(pt(a.c.x + a.r * Math.cos(a.a0 + t * (a.a1 - a.a0)), a.c.y + a.r * Math.sin(a.a0 + t * (a.a1 - a.a0))));

const h = ligne(0, 0, 10, 0);
const v = ligne(12, 2, 12, 20);

describe('coin de deux lignes', () => {
  it('les amène à l’angle vif, quand le rayon est nul', () => {
    const c = net(auCoin({ e: h, p: pt(9, 0) }, { e: v, p: pt(12, 5) }, { rayon: 0 }) as Coin);
    expect(c).toMatchObject({ premier: { a: pt(0, 0), b: pt(12, 0) }, second: { a: pt(12, 0), b: pt(12, 20) }, entre: null });
  });

  it('les arrondit : l’arc touche les deux lignes, tangent', () => {
    const c = auCoin({ e: h, p: pt(9, 0) }, { e: v, p: pt(12, 5) }, { rayon: 3 }) as Coin;
    expect(net([c.premier, c.second])).toMatchObject([{ b: pt(9, 0) }, { a: pt(12, 3) }]);
    const arc = c.entre as Arc;
    expect(net(arc)).toMatchObject({ kind: 'arc', c: pt(9, 3), r: 3, layer: 'contour' });
    expect([sur(arc, 0), sur(arc, 1)]).toEqual([pt(9, 0), pt(12, 3)]);
    // Le petit arc, pas les trois quarts de tour.
    expect(Math.abs(arc.a1 - arc.a0)).toBeCloseTo(Math.PI / 2, 9);
  });

  it('garde le côté où l’on a cliqué, quand elles se croisent', () => {
    const croix = ligne(4, -10, 4, 10);
    const bas = net(auCoin({ e: h, p: pt(9, 0) }, { e: croix, p: pt(4, -5) }, { rayon: 0 }) as Coin);
    expect(bas).toMatchObject({ premier: { a: pt(4, 0), b: pt(10, 0) }, second: { a: pt(4, -10), b: pt(4, 0) } });
  });

  it('les relie par un pan coupé, les distances dans l’ordre des clics', () => {
    const c = net(auCoin({ e: h, p: pt(9, 0) }, { e: v, p: pt(12, 5) }, { d1: 2, d2: 5 }) as Coin);
    expect(c).toMatchObject({ premier: { b: pt(10, 0) }, second: { a: pt(12, 5) }, entre: { kind: 'ligne', a: pt(10, 0), b: pt(12, 5) } });
  });

  it('ferme deux parallèles par un demi-cercle, comme un trou oblong', () => {
    const c = auCoin({ e: ligne(0, 0, 10, 0), p: pt(9, 0) }, { e: ligne(14, 6, 2, 6), p: pt(12, 6) }, { rayon: 1 }) as Coin;
    expect(net([c.premier, c.second])).toMatchObject([{ a: pt(0, 0), b: pt(10, 0) }, { a: pt(10, 6), b: pt(2, 6) }]);
    const arc = c.entre as Arc;
    expect([sur(arc, 0), sur(arc, 0.5), sur(arc, 1)]).toEqual([pt(10, 0), pt(13, 3), pt(10, 6)]);
    const gauche = (auCoin({ e: ligne(0, 0, 10, 0), p: pt(1, 0) }, { e: ligne(14, 6, 2, 6), p: pt(12, 6) }, { rayon: 1 }) as Coin).entre as Arc;
    expect(sur(gauche, 0.5)).toEqual(pt(-3, 3));
  });

  it('dit pourquoi il ne se fait pas', () => {
    const cercle: DrawEntity = { kind: 'cercle', c: pt(0, 0), r: 5, layer: 'contour' };
    expect(auCoin({ e: h, p: pt(9, 0) }, { e: cercle, p: pt(5, 0) }, { rayon: 1 })).toBe('nature');
    expect(auCoin({ e: h, p: pt(9, 0) }, { e: v, p: pt(12, 5) }, { rayon: 50 })).toBe('trop-grand');
    expect(auCoin({ e: h, p: pt(9, 0) }, { e: ligne(0, 4, 10, 4), p: pt(9, 4) }, { d1: 1, d2: 1 })).toBe('paralleles');
    expect(auCoin({ e: h, p: pt(9, 0) }, { e: ligne(20, 0, 30, 0), p: pt(21, 0) }, { rayon: 1 })).toBe('alignes');
    expect(auCoin({ e: h, p: pt(9, 0) }, { e: poly([pt(12, 0), pt(12, 5), pt(20, 5)], true), p: pt(12, 2) }, { rayon: 1 })).toBe('fermee');
  });
});

describe('coin d’une polyligne', () => {
  const carre = poly([pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)], true);

  it('s’accorde à une ligne par son dernier côté', () => {
    const l = poly([pt(0, 10), pt(0, 0), pt(8, 0)]);
    const c = net(auCoin({ e: l, p: pt(7, 0) }, { e: v, p: pt(12, 5) }, { rayon: 0 }) as Coin);
    expect(c).toMatchObject({ premier: { points: [pt(0, 10), pt(0, 0), pt(12, 0)] }, second: { a: pt(12, 0) } });
  });

  it('s’abat entre deux côtés voisins, et reste d’un seul tenant', () => {
    const c = net(auCoin({ e: carre, p: pt(9, 0) }, { e: carre, p: pt(10, 2) }, { d1: 1, d2: 4 }) as Coin);
    expect(c).toMatchObject({ premier: { points: [pt(0, 0), pt(9, 0), pt(10, 4), pt(10, 10), pt(0, 10)], fermee: true, layer: 'cachee' }, second: null, entre: null });
    // Le même coin, pris dans l'autre ordre : la première distance suit le premier clic.
    const inverse = net(auCoin({ e: carre, p: pt(10, 2) }, { e: carre, p: pt(9, 0) }, { d1: 1, d2: 4 }) as Coin);
    expect(inverse).toMatchObject({ premier: { points: [pt(0, 0), pt(6, 0), pt(10, 1), pt(10, 10), pt(0, 10)] } });
    // Celui du départ, entre le dernier côté et le premier.
    const depart = net(auCoin({ e: carre, p: pt(0, 5) }, { e: carre, p: pt(5, 0) }, { d1: 1, d2: 2 }) as Coin);
    expect(depart).toMatchObject({ premier: { points: [pt(0, 1), pt(2, 0), pt(10, 0), pt(10, 10), pt(0, 10)] } });
  });

  it('refuse deux côtés opposés, et un rayon plus grand que le côté', () => {
    expect(auCoin({ e: carre, p: pt(5, 0) }, { e: carre, p: pt(5, 10) }, { rayon: 1 })).toBe('voisins');
    expect(auCoin({ e: carre, p: pt(5, 0) }, { e: carre, p: pt(10, 5) }, { rayon: 12 })).toBe('trop-grand');
  });

  it('s’arrondit partout à la fois, sans sortir de l’arrondi', () => {
    const { entite, faits } = tousLesCoins(carre, { rayon: 2 });
    expect(faits).toBe(4);
    const pres = entite.points.filter((p) => p.x > 8 && p.y > 8);
    expect(pres.length).toBeGreaterThan(5);
    for (const p of pres) expect(Math.hypot(p.x - 8, p.y - 8)).toBeCloseTo(2, 9);
  });

  it('garde vif l’angle d’un côté trop court', () => {
    const marche = poly([pt(0, 0), pt(10, 0), pt(10, 1), pt(20, 1), pt(20, 10)]);
    const { entite, faits } = tousLesCoins(marche, { d1: 2, d2: 2 });
    expect(faits).toBe(1);
    expect(net(entite.points)).toEqual([pt(0, 0), pt(10, 0), pt(10, 1), pt(18, 1), pt(20, 3), pt(20, 10)]);
  });
});
