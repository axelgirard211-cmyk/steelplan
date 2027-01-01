import { describe, expect, it } from 'vitest';
import { pt, type DrawEntity, type Pt } from '../scene';
import { accrocher, HORIZONTALE, pointsRemarquables, VERTICALE, viser, type Quete } from '../viseur2d';

const ligne = (x0: number, y0: number, x1: number, y1: number): DrawEntity => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour' });
const cercle = (x: number, y: number, r: number): DrawEntity => ({ kind: 'cercle', c: pt(x, y), r, layer: 'contour' });
const arc = (x: number, y: number, r: number, a0: number, a1: number): DrawEntity => ({ kind: 'arc', c: pt(x, y), r, a0, a1, layer: 'contour' });
const quete = (x: Partial<Quete> = {}): Quete => ({ base: null, accrochage: true, ortho: false, verrou: null, axes: [], portee: 1, ...x });
const pres = (a: Pt | undefined, x: number, y: number): void => {
  expect(a?.x).toBeCloseTo(x, 6);
  expect(a?.y).toBeCloseTo(y, 6);
};

describe('se prendre au dessin', () => {
  const croix = [ligne(0, 0, 10, 0), ligne(5, -5, 5, 5)];

  it('s’accroche aux bouts, aux milieux et aux croisements', () => {
    expect(accrocher(pt(9.6, 0.3), croix, 1)).toMatchObject({ nature: 'extremite', p: { x: 10, y: 0 } });
    expect(accrocher(pt(5.2, 4.7), croix, 1)).toMatchObject({ nature: 'extremite' });
    expect(accrocher(pt(5.3, 0.2), croix, 1)).toMatchObject({ nature: 'milieu', p: { x: 5, y: 0 } });
    expect(accrocher(pt(3.3, 0.2), [ligne(0, 0, 10, 0), ligne(3, -1, 3, 9)], 1)).toMatchObject({ nature: 'intersection', p: { x: 3, y: 0 } });
    expect(accrocher(pt(50, 50), croix, 1)).toBeNull();
  });

  it('s’accroche au centre et aux quadrants d’un cercle, aux bouts d’un arc', () => {
    expect(accrocher(pt(0.2, 0.1), [cercle(0, 0, 10)], 1)).toMatchObject({ nature: 'centre', p: { x: 0, y: 0 } });
    expect(accrocher(pt(9.8, 0.3), [cercle(0, 0, 10)], 1)).toMatchObject({ nature: 'quadrant' });
    const quart = arc(0, 0, 10, 0, Math.PI / 2);
    expect(accrocher(pt(0.2, 9.9), [quart], 1)).toMatchObject({ nature: 'extremite' });
    expect(accrocher(pt(-9.9, 0), [quart], 1)).toBeNull();
  });

  it('s’accroche là où une ligne traverse un cercle, et où deux cercles se croisent', () => {
    // La ligne y = 6 coupe le cercle de rayon 10 en x = 8.
    const a = accrocher(pt(8.2, 6.2), [cercle(0, 0, 10), ligne(-20, 6, 20, 6)], 1);
    expect(a?.nature).toBe('intersection');
    pres(a?.p, 8, 6);
    const b = accrocher(pt(6.1, 8.2), [cercle(0, 0, 10), cercle(12, 0, 10)], 1);
    expect(b?.nature).toBe('intersection');
    pres(b?.p, 6, 8);
  });

  it('ne se prend pas au croisement qui tombe hors de l’arc', () => {
    const bas = arc(0, 0, 10, -Math.PI / 2, 0);
    expect(accrocher(pt(8.2, 6.2), [bas, ligne(-20, 6, 20, 6)], 1)).toBeNull();
  });

  it('trouve le pied de la perpendiculaire, depuis le dernier point', () => {
    const a = accrocher(pt(3.2, 0.3), [ligne(0, 0, 10, 0)], 1, pt(3, 20));
    expect(a).toMatchObject({ nature: 'perpendiculaire', p: { x: 3, y: 0 } });
    // Sur un cercle : dans l'alignement de son centre.
    const b = accrocher(pt(0.2, 10.2), [cercle(0, 0, 10)], 0.7, pt(0, 30));
    expect(b?.nature).toBe('quadrant');
    const c = accrocher(pt(6.2, 8.2), [cercle(0, 0, 10)], 1, pt(12, 16));
    expect(c?.nature).toBe('perpendiculaire');
    pres(c?.p, 6, 8);
  });

  it('ne se prend pas au fond blanc d’un repère, qui ne se voit pas', () => {
    const fond = (gris: number): DrawEntity => ({ kind: 'remplissage', contour: [pt(0, 0), pt(4, 0), pt(4, 4)], trous: [], gris, layer: 'texte' });
    expect(pointsRemarquables(fond(1))).toEqual([]);
    expect(pointsRemarquables(fond(0.8))).toHaveLength(3);
  });
});

describe('suivre une direction', () => {
  it('rend le point tel quel, loin de tout', () => {
    expect(viser(pt(3, 4), [], quete())).toEqual({ p: pt(3, 4), nature: 'libre', suivi: null });
    expect(viser(pt(13, 14), [], quete({ base: pt(0, 0) }))).toMatchObject({ p: pt(13, 14), nature: 'libre', suivi: null });
  });

  it('colle à l’horizontale et à la verticale quand la main en est tout près', () => {
    expect(viser(pt(30, 0.4), [], quete({ base: pt(0, 0) }))).toEqual({ p: pt(30, 0), nature: 'libre', suivi: HORIZONTALE });
    expect(viser(pt(-0.4, 30), [], quete({ base: pt(0, 0) }))).toEqual({ p: pt(0, 30), nature: 'libre', suivi: VERTICALE });
    // Au départ, la direction ne veut encore rien dire.
    expect(viser(pt(0.5, 0.4), [], quete({ base: pt(0, 0) })).suivi).toBeNull();
  });

  it('suit aussi une direction donnée par la commande', () => {
    const biais = { dir: pt(Math.SQRT1_2, Math.SQRT1_2), nom: 'prolongement' };
    const v = viser(pt(20.2, 20), [], quete({ base: pt(0, 0), axes: [biais] }));
    expect(v.suivi).toBe(biais);
    pres(v.p, 20.1, 20.1);
  });

  it('s’arrête là où la direction suivie croise un trait', () => {
    const v = viser(pt(29.5, 0.4), [ligne(28, -4, 36, 12)], quete({ base: pt(0, 0) }));
    expect(v).toMatchObject({ nature: 'intersection', suivi: HORIZONTALE });
    pres(v.p, 30, 0);
  });

  it('ne va qu’à l’horizontale ou à la verticale en ortho', () => {
    expect(viser(pt(10, 2), [], quete({ base: pt(0, 0), ortho: true })).p).toEqual(pt(10, 0));
    expect(viser(pt(1, -8), [], quete({ base: pt(0, 0), ortho: true })).p).toEqual(pt(0, -8));
  });

  it('laisse l’accrochage l’emporter sur l’ortho', () => {
    expect(viser(pt(10.2, 7.9), [ligne(10, 8, 40, 40)], quete({ base: pt(0, 0), ortho: true })).p).toEqual(pt(10, 8));
  });

  it('tenue, garde sa direction, et y rapporte le point accroché', () => {
    const v = viser(pt(10.2, 7.9), [ligne(10, 8, 40, 40)], quete({ base: pt(0, 0), verrou: HORIZONTALE }));
    expect(v).toEqual({ p: pt(10, 0), nature: 'extremite', suivi: HORIZONTALE });
    expect(viser(pt(25, 80), [], quete({ base: pt(0, 0), verrou: HORIZONTALE })).p).toEqual(pt(25, 0));
  });

  it('se pose sur le trait que la main touche', () => {
    expect(viser(pt(13, 0.3), [ligne(0, 0, 40, 0)], quete())).toEqual({ p: pt(13, 0), nature: 'proche', suivi: null });
    expect(viser(pt(13, 0.9), [ligne(0, 0, 40, 0)], quete()).nature).toBe('libre');
    expect(viser(pt(13, 0.3), [ligne(0, 0, 40, 0)], quete({ accrochage: false })).nature).toBe('libre');
  });
});
