import { describe, expect, it } from 'vitest';
import { arcPar3Points, decaler, poigneesDe } from '../operations2d';
import { pt, type DrawEntity } from '../scene';

const ligne = (x0: number, y0: number, x1: number, y1: number): Extract<DrawEntity, { kind: 'ligne' }> => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour' });

describe('décaler', () => {
  it('décale une ligne du côté du point visé', () => {
    expect(decaler(ligne(0, 0, 10, 0), 2, pt(5, 3))).toMatchObject({ a: { x: 0, y: 2 }, b: { x: 10, y: 2 } });
    expect(decaler(ligne(0, 0, 10, 0), 2, pt(5, -3))).toMatchObject({ a: { x: 0, y: -2 }, b: { x: 10, y: -2 } });
  });

  it('décale un rectangle vers l’extérieur en raccordant les angles', () => {
    const rect: DrawEntity = { kind: 'polyligne', points: [pt(0, 0), pt(10, 0), pt(10, 5), pt(0, 5)], fermee: true, layer: 'contour' };
    const d = decaler(rect, 1, pt(5, -4)) as Extract<DrawEntity, { kind: 'polyligne' }>;
    expect(d.points.map((p) => [Math.round(p.x * 1e6) / 1e6, Math.round(p.y * 1e6) / 1e6])).toEqual([
      [-1, -1],
      [11, -1],
      [11, 6],
      [-1, 6],
    ]);
  });

  it('agrandit ou réduit un cercle selon le côté', () => {
    const c: DrawEntity = { kind: 'cercle', c: pt(0, 0), r: 10, layer: 'contour' };
    expect(decaler(c, 2, pt(20, 0))).toMatchObject({ r: 12 });
    expect(decaler(c, 2, pt(1, 0))).toMatchObject({ r: 8 });
    expect(decaler(c, 20, pt(1, 0))).toBeNull();
  });
});

describe('arc par trois points', () => {
  it('passe par les trois points, dans le bon sens', () => {
    const a = arcPar3Points(pt(10, 0), pt(0, 10), pt(-10, 0), 'contour') as Extract<DrawEntity, { kind: 'arc' }>;
    expect(a.c.x).toBeCloseTo(0, 9);
    expect(a.c.y).toBeCloseTo(0, 9);
    expect(a.r).toBeCloseTo(10, 9);
    // Demi-cercle supérieur : de 0 à π, sens trigonométrique.
    expect(a.a1 - a.a0).toBeCloseTo(Math.PI, 9);
    const b = arcPar3Points(pt(10, 0), pt(0, -10), pt(-10, 0), 'contour') as Extract<DrawEntity, { kind: 'arc' }>;
    expect(b.a1 - b.a0).toBeCloseTo(-Math.PI, 9);
  });

  it('refuse trois points alignés', () => {
    expect(arcPar3Points(pt(0, 0), pt(1, 1), pt(2, 2), 'contour')).toBeNull();
  });
});

describe('poignées', () => {
  it('étire une ligne par son bout, la déplace par son milieu', () => {
    const [a, , m] = poigneesDe(ligne(0, 0, 10, 0));
    expect(a?.vers(pt(-5, 0))).toMatchObject({ a: { x: -5 }, b: { x: 10 } });
    expect(m?.vers(pt(5, 3))).toMatchObject({ a: { x: 0, y: 3 }, b: { x: 10, y: 3 } });
  });

  it('change le rayon d’un cercle par un quadrant', () => {
    const p = poigneesDe({ kind: 'cercle', c: pt(0, 0), r: 5, layer: 'contour' });
    expect(p).toHaveLength(5);
    expect(p[1]?.vers(pt(8, 0))).toMatchObject({ r: 8 });
    // Dessiné plus gros que nature, il a désormais la taille que l'on voit.
    expect(poigneesDe({ kind: 'cercle', c: pt(0, 0), r: 0.4, reel: 0.22, layer: 'contour' })[1]?.vers(pt(8, 0))).toEqual({ kind: 'cercle', c: pt(0, 0), r: 8, layer: 'contour' });
  });

  it('règle la ligne d’une cote par sa poignée centrale', () => {
    const p = poigneesDe({ kind: 'cote', a: pt(0, 0), b: pt(10, 0), decalage: 5, texte: '', layer: 'cotation', echelle: 20 });
    expect(p[2]?.p).toEqual(pt(5, 5));
    expect(p[2]?.vers(pt(5, 9))).toMatchObject({ decalage: 9 });
  });

  it('élargit un rectangle par le milieu d’un côté', () => {
    const r: DrawEntity = { kind: 'polyligne', points: [pt(0, 0), pt(10, 0), pt(10, 5), pt(0, 5)], fermee: true, layer: 'contour' };
    const droite = poigneesDe(r).find((x) => x.cote && x.p.x === 10);
    expect(droite?.vers(pt(14, 2.5))).toMatchObject({ points: [pt(0, 0), pt(14, 0), pt(14, 5), pt(0, 5)] });
  });

  it('dit de chaque sommet le plus long côté qui y touche ; le plus long de tous se tire toujours', () => {
    const trait = poigneesDe({ kind: 'polyligne', points: [pt(0, 0), pt(10, 0), pt(10, 2), pt(9, 2)], fermee: false, layer: 'contour' }).map((x) => x.trait);
    expect(trait).toEqual([Infinity, Infinity, 2, 1, Infinity, 2, 1]);
    // Fermée, le dernier côté compte aussi.
    expect(poigneesDe({ kind: 'hachure', contour: [pt(0, 0), pt(3, 0), pt(3, 4)], trous: [], angle: 45, pas: 2, layer: 'hachure' }).map((x) => x.trait)).toEqual([Infinity, 4, Infinity, 3, 4, Infinity]);
  });

  it('tire un arc par un bout sans lâcher l’autre', () => {
    const [, a] = poigneesDe({ kind: 'arc', c: pt(0, 0), r: 10, a0: 0, a1: Math.PI, layer: 'contour' });
    const t = a?.vers(pt(12, 3)) as Extract<DrawEntity, { kind: 'arc' }>;
    const sur = (x: number) => [t.c.x + t.r * Math.cos(x), t.c.y + t.r * Math.sin(x)];
    expect(sur(t.a0)[0]).toBeCloseTo(12, 9);
    expect(sur(t.a0)[1]).toBeCloseTo(3, 9);
    expect(sur(t.a1)[0]).toBeCloseTo(-10, 9);
    expect(sur(t.a1)[1]).toBeCloseTo(0, 9);
  });

  it('déplace le chiffre d’un rayon, et la branche d’un angle', () => {
    const rayon = poigneesDe({ kind: 'cote-rayon', c: pt(0, 0), r: 5, vers: pt(8, 8), diametre: false, texte: '', layer: 'cotation', echelle: 20 });
    expect(rayon).toHaveLength(1);
    expect(rayon[0]?.vers(pt(-9, 1))).toMatchObject({ vers: pt(-9, 1), r: 5 });
    const angle = poigneesDe({ kind: 'cote-angle', sommet: pt(0, 0), a: pt(10, 0), b: pt(0, 10), r: 8, texte: '', layer: 'cotation' });
    expect(angle[3]?.p.x).toBeCloseTo(8 * Math.SQRT1_2, 9);
    expect(angle[3]?.vers(pt(3, 4))).toMatchObject({ r: 5 });
  });
});
