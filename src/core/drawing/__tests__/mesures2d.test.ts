import { describe, expect, it } from 'vitest';
import { valeurDe, type CoteDessin } from '../annotations';
import { dInclinaison, deLongueur, dOuverture, inclinaisonDe, longueurDe, mesuree, ouvertureDe, placeDe, placeeEn, sensDe, surfaceDe } from '../mesures2d';
import { poigneesDe } from '../operations2d';
import { pt, type DrawEntity } from '../scene';

type De<K extends DrawEntity['kind']> = Extract<DrawEntity, { readonly kind: K }>;

const ligne = (x0: number, y0: number, x1: number, y1: number): De<'ligne'> => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour' });
const carre: De<'polyligne'> = { kind: 'polyligne', points: [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)], fermee: true, layer: 'contour' };
const arc: De<'arc'> = { kind: 'arc', c: pt(0, 0), r: 10, a0: 0, a1: Math.PI / 2, layer: 'contour' };
const cote = (direction?: number): CoteDessin => ({ kind: 'cote', a: pt(0, 0), b: pt(30, 40), decalage: 12, texte: '', layer: 'cotation', echelle: 1, ...(direction === undefined ? {} : { direction }) });

describe('longueur et aire', () => {
  it('se lisent sur ce qui en a', () => {
    expect(longueurDe(ligne(0, 0, 3, 4))).toBe(5);
    expect(longueurDe(carre)).toBe(40);
    expect(longueurDe({ ...carre, fermee: false })).toBe(30);
    expect(longueurDe(arc)).toBeCloseTo(5 * Math.PI, 12);
    expect(longueurDe(cote())).toBeNull();
    expect(surfaceDe(carre)).toBe(100);
    expect(surfaceDe({ ...carre, fermee: false })).toBeNull();
    expect(surfaceDe({ kind: 'cercle', c: pt(5, 5), r: 10, layer: 'contour' })).toBeCloseTo(100 * Math.PI, 9);
    // Un trou dessiné plus gros que nature se mesure à sa taille.
    expect(surfaceDe({ kind: 'cercle', c: pt(5, 5), r: 10, reel: 2, layer: 'contour' })).toBeCloseTo(4 * Math.PI, 9);
    expect(surfaceDe({ kind: 'hachure', contour: carre.points, trous: [[pt(2, 2), pt(4, 2), pt(4, 4), pt(2, 4)]], pas: 2, angle: 45, layer: 'hachure' })).toBe(96);
  });
});

describe('une ligne prend la mesure que l’on écrit', () => {
  it('sa longueur, sans bouger son départ ni tourner', () => {
    expect(deLongueur(ligne(1, 1, 4, 5), 10)).toEqual(ligne(1, 1, 7, 9));
    expect(deLongueur(ligne(2, 2, 2, 2), 5)).toEqual(ligne(2, 2, 7, 2));
  });

  it('sa direction, et un quart de tour tombe juste', () => {
    expect(inclinaisonDe(ligne(0, 0, 0, -5))).toBe(270);
    expect(inclinaisonDe(ligne(0, 0, 5, -1e-13))).toBe(0);
    expect(dInclinaison(ligne(1, 1, 11, 1), 90)).toEqual(ligne(1, 1, 1, 11));
    expect(dInclinaison(ligne(1, 1, 11, 1), -90)).toEqual(ligne(1, 1, 1, -9));
    expect(inclinaisonDe(dInclinaison(ligne(0, 0, 7, 0), 33))).toBeCloseTo(33, 9);
  });
});

describe('un arc garde son sens', () => {
  it('à l’endroit comme à rebours', () => {
    expect(ouvertureDe(arc)).toBeCloseTo(90, 9);
    expect(dOuverture(arc, 180).a1).toBeCloseTo(Math.PI, 12);
    expect(dOuverture({ ...arc, a1: -Math.PI / 2 }, 180).a1).toBeCloseTo(-Math.PI, 12);
  });
});

describe('une cote se mesure dans un autre sens', () => {
  it('et sa ligne reste où elle est', () => {
    const e = cote();
    expect([sensDe(e), valeurDe(e)]).toEqual(['alignee', 50]);
    const h = mesuree(e, 'horizontale');
    expect([sensDe(h), valeurDe(h)]).toEqual(['horizontale', 30]);
    expect(poigneesDe(h)[2]?.p.y).toBeCloseTo(poigneesDe(e)[2]?.p.y ?? NaN, 9);
    const v = mesuree(e, 'verticale');
    expect([sensDe(v), valeurDe(v)]).toEqual(['verticale', 40]);
    expect(poigneesDe(v)[2]?.p.x).toBeCloseTo(poigneesDe(e)[2]?.p.x ?? NaN, 9);
    // Revenue à la distance de ses points, elle est comme on l'avait posée.
    const r = mesuree(mesuree(e, 'alignee'), 'alignee');
    expect('direction' in r).toBe(false);
    expect(r.decalage).toBeCloseTo(12, 9);
    expect(sensDe(cote(0.3))).toBe('autre');
  });
});

describe('une entité se place par ses coordonnées', () => {
  it('l’une, l’autre ou les deux', () => {
    expect(placeDe(arc)).toEqual({ nom: 'Centre', p: pt(0, 0) });
    expect(placeDe(carre)).toBeNull();
    expect(placeeEn(ligne(1, 2, 4, 6), { x: 10 })).toEqual(ligne(10, 2, 13, 6));
    expect(placeeEn(ligne(1, 2, 4, 6), { x: 0, y: 0 })).toEqual(ligne(0, 0, 3, 4));
    expect(placeeEn(carre, { x: 4 })).toBe(carre);
  });
});
