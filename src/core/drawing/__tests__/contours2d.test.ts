import { describe, expect, it } from 'vitest';
import { contourDe, contoursAHachurer, perimetreDe } from '../contours2d';
import { aireDe } from '../geometrie2d';
import { pt, type DrawEntity } from '../scene';

const ligne = (x0: number, y0: number, x1: number, y1: number): DrawEntity => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour' });
const carre = (x: number, y: number, l: number): DrawEntity => ({ kind: 'polyligne', points: [pt(x, y), pt(x + l, y), pt(x + l, y + l), pt(x, y + l)], fermee: true, layer: 'contour' });
const cercle = (x: number, y: number, r: number): DrawEntity => ({ kind: 'cercle', c: pt(x, y), r, layer: 'contour' });

describe('surfaces', () => {
  it('mesure un contour et un cercle', () => {
    const l = contourDe(carre(0, 0, 10)) ?? [];
    expect([aireDe(l), perimetreDe(l)]).toEqual([100, 40]);
    const c = contourDe(cercle(0, 0, 10)) ?? [];
    expect(Math.abs(aireDe(c))).toBeCloseTo(100 * Math.PI, 0);
    expect(contourDe(ligne(0, 0, 1, 1))).toBeNull();
  });

  it('prend un contour fermé, et ce que des lignes ferment en se touchant', () => {
    expect(contoursAHachurer([carre(0, 0, 10)])).toEqual([{ contour: [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)], trous: [] }]);
    const triangle = contoursAHachurer([ligne(0, 0, 10, 0), ligne(10, 8, 10, 0), ligne(0, 0, 10, 8)]);
    expect(triangle).toHaveLength(1);
    expect(Math.abs(aireDe(triangle[0]?.contour ?? []))).toBeCloseTo(40);
    expect(contoursAHachurer([ligne(0, 0, 10, 0), ligne(10, 0, 10, 8)])).toEqual([]);
  });

  it('laisse vides les trous, et remplit ce qui est dans un trou', () => {
    const l = contoursAHachurer([cercle(5, 5, 1), carre(0, 0, 10), carre(2, 2, 6)]);
    expect(l.map((s) => [Math.round(Math.abs(aireDe(s.contour))), s.trous.length])).toEqual([
      [3, 0],
      [100, 1],
    ]);
  });

  it('ne se troue pas d’un contour dessiné deux fois', () => {
    expect(contoursAHachurer([carre(0, 0, 10), carre(0, 0, 10)])).toEqual([{ contour: [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)], trous: [] }]);
  });
});
