import { describe, expect, it } from 'vitest';
import { ajuster, couper, estUneCourbe, prolonger } from '../coupes2d';
import { pt, type DrawEntity, type Pt } from '../scene';

type Arc = Extract<DrawEntity, { kind: 'arc' }>;
const ligne = (x0: number, y0: number, x1: number, y1: number): Extract<DrawEntity, { kind: 'ligne' }> => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour' });
const poly = (points: Pt[], fermee = false): DrawEntity => ({ kind: 'polyligne', points, fermee, layer: 'contour' });
const cercle: DrawEntity = { kind: 'cercle', c: pt(0, 0), r: 10, layer: 'axe' };
const carre = poly([pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)], true);

/** Les points au nanomètre près : les croisements se calculent, ils ne tombent pas juste. */
const net = <T,>(x: T): T => JSON.parse(JSON.stringify(x, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 + 0 : v))) as T;
const bout = (e: unknown, a: 'a0' | 'a1'): number[] => {
  const x = e as Arc;
  return [x.c.x + x.r * Math.cos(x[a]), x.c.y + x.r * Math.sin(x[a])].map((v) => Math.round(v * 1e6) / 1e6 + 0);
};

describe('ajuster et prolonger', () => {
  const croix = [ligne(3, -5, 3, 5), ligne(7, -5, 7, 5)];

  it('retire le tronçon cliqué entre les deux traits qui l’encadrent', () => {
    const r = ajuster(ligne(0, 0, 10, 0), pt(5, 0.2), croix);
    expect(r).toHaveLength(2);
    expect(r?.[0]).toMatchObject({ a: { x: 0 }, b: { x: 3 } });
    expect(r?.[1]).toMatchObject({ a: { x: 7 }, b: { x: 10 } });
  });

  it('retire un bout qui dépasse', () => {
    const r = ajuster(ligne(0, 0, 10, 0), pt(9, 0), croix);
    expect(r).toEqual([{ kind: 'ligne', a: pt(0, 0), b: pt(7, 0), layer: 'contour' }]);
  });

  it('ne fait rien sans trait qui coupe', () => {
    expect(ajuster(ligne(0, 20, 10, 20), pt(5, 20), [ligne(0, 0, 10, 0)])).toBeNull();
  });

  it('prolonge jusqu’au premier trait rencontré, par le bout le plus proche du clic', () => {
    expect(prolonger(ligne(4, 0, 5, 0), pt(4.9, 0), croix)).toMatchObject({ a: { x: 4 }, b: { x: 7 } });
    expect(prolonger(ligne(4, 0, 5, 0), pt(4.1, 0), croix)).toMatchObject({ a: { x: 3 }, b: { x: 5 } });
    expect(prolonger(ligne(8, 0, 9, 0), pt(8.9, 0), croix)).toBeNull();
  });

  it('prolonge jusqu’à un cercle', () => {
    const r = prolonger(ligne(0, 0, 1, 0), pt(0.9, 0), [{ kind: 'cercle', c: pt(10, 0), r: 2, layer: 'contour' }]);
    expect(r).toMatchObject({ b: { x: expect.closeTo(8, 9) } });
  });
});

describe('ajuster autre chose qu’une ligne', () => {
  it('coupe une polyligne ouverte en deux, sommets compris', () => {
    const l = poly([pt(0, 0), pt(10, 0), pt(10, 10), pt(20, 10)]);
    expect(ajuster(l, pt(10, 5), [ligne(4, -5, 4, 5), ligne(15, 5, 15, 15)])).toMatchObject([
      { points: [pt(0, 0), pt(4, 0)], fermee: false },
      { points: [pt(15, 10), pt(20, 10)], fermee: false },
    ]);
  });

  it('ouvre un contour fermé entre deux traits, en passant par son départ s’il le faut', () => {
    const traits = [ligne(4, -5, 4, 5), ligne(-5, 4, 5, 4)];
    expect(net(ajuster(carre, pt(1, 0), traits))).toMatchObject([{ points: [pt(4, 0), pt(10, 0), pt(10, 10), pt(0, 10), pt(0, 4)], fermee: false }]);
    expect(net(ajuster(carre, pt(10, 5), traits))).toMatchObject([{ points: [pt(0, 4), pt(0, 0), pt(4, 0)], fermee: false }]);
  });

  it('ne sait pas où couper un contour fermé qu’un seul trait touche', () => {
    expect(ajuster(carre, pt(1, 0), [ligne(4, -5, 4, 5)])).toBeNull();
    // Deux bouts de segments au même endroit ne font qu’un croisement.
    expect(ajuster(carre, pt(1, 0), [ligne(0, 0, -5, -5)])).toBeNull();
  });

  it('fait un arc d’un cercle, du côté que l’on n’a pas cliqué', () => {
    const [reste, ...rien] = ajuster(cercle, pt(0, 10), [ligne(-20, 0, 20, 0)]) as DrawEntity[];
    expect(rien).toHaveLength(0);
    expect(reste).toMatchObject({ kind: 'arc', r: 10, layer: 'axe' });
    expect([bout(reste, 'a0'), bout(reste, 'a1')]).toEqual([[-10, 0], [10, 0]]);
    expect((reste as Arc).a1 - (reste as Arc).a0).toBeCloseTo(Math.PI, 9);
  });

  it('raccourcit un arc là où un autre le croise', () => {
    const arc: DrawEntity = { kind: 'arc', c: pt(0, 0), r: 10, a0: 0, a1: Math.PI, layer: 'contour' };
    const [reste] = ajuster(arc, pt(-9.9, 1), [{ kind: 'cercle', c: pt(-10, 10), r: 10, layer: 'contour' }]) as DrawEntity[];
    expect([bout(reste, 'a0'), bout(reste, 'a1')]).toEqual([[10, 0], [0, 10]]);
  });
});

describe('prolonger autre chose qu’une ligne', () => {
  it('allonge le dernier côté d’une polyligne, pas un contour fermé', () => {
    const l = poly([pt(0, 0), pt(0, 5), pt(5, 5)]);
    expect(prolonger(l, pt(4.8, 5), [ligne(9, 0, 9, 20)])).toMatchObject({ points: [pt(0, 0), pt(0, 5), pt(9, 5)] });
    expect(prolonger(l, pt(0, 0.4), [ligne(-5, -3, 5, -3)])).toMatchObject({ points: [pt(0, -3), pt(0, 5), pt(5, 5)] });
    expect(prolonger(carre, pt(5, 0), [ligne(20, -5, 20, 5)])).toBeNull();
  });

  it('allonge un arc dans son sens, sans faire plus d’un tour', () => {
    const arc: DrawEntity = { kind: 'arc', c: pt(0, 0), r: 10, a0: 0, a1: Math.PI / 2, layer: 'contour' };
    const long = prolonger(arc, pt(0.5, 10), [ligne(-20, 0, 0, 0)]);
    expect([bout(long, 'a0'), bout(long, 'a1')]).toEqual([[10, 0], [-10, 0]]);
    const avant = prolonger(arc, pt(10, 0.5), [ligne(0, -20, 0, 0)]);
    expect([bout(avant, 'a0'), bout(avant, 'a1')]).toEqual([[0, -10], [0, 10]]);
    // Le seul trait qui croise le cercle est déjà dans l'arc.
    expect(prolonger(arc, pt(0.5, 10), [ligne(0, 0, 20, 20)])).toBeNull();
  });
});

describe('couper', () => {
  it('retire ce qui est entre deux points', () => {
    expect(couper(ligne(0, 0, 10, 0), pt(6, 1), pt(4, -1))).toMatchObject([{ a: pt(0, 0), b: pt(4, 0) }, { a: pt(6, 0), b: pt(10, 0) }]);
    expect(couper(ligne(0, 0, 10, 0), pt(6, 1), pt(14, 0))).toMatchObject([{ a: pt(0, 0), b: pt(6, 0) }]);
  });

  it('sépare en un point sans rien perdre', () => {
    expect(couper(poly([pt(0, 0), pt(10, 0), pt(10, 10)]), pt(10, 0), null)).toMatchObject([{ points: [pt(0, 0), pt(10, 0)] }, { points: [pt(10, 0), pt(10, 10)] }]);
    expect(couper(ligne(0, 0, 10, 0), pt(-3, 0), null)).toBeNull();
  });

  it('ouvre un contour fermé à l’endroit cliqué', () => {
    expect(couper(carre, pt(5, 0), null)).toMatchObject([{ points: [pt(5, 0), pt(10, 0), pt(10, 10), pt(0, 10), pt(0, 0), pt(5, 0)], fermee: false }]);
    expect(couper(carre, pt(5, 0), pt(10, 5))).toMatchObject([{ points: [pt(10, 5), pt(10, 10), pt(0, 10), pt(0, 0), pt(5, 0)], fermee: false }]);
  });

  it('demande deux points pour un cercle, et retire dans le sens trigonométrique', () => {
    expect(couper(cercle, pt(10, 0), null)).toBeNull();
    const [reste] = couper(cercle, pt(10, 0), pt(0, 10)) as DrawEntity[];
    expect([bout(reste, 'a0'), bout(reste, 'a1')]).toEqual([[0, 10], [10, 0]]);
    const [autre] = couper(cercle, pt(0, 10), pt(10, 0)) as DrawEntity[];
    expect([bout(autre, 'a0'), bout(autre, 'a1')]).toEqual([[10, 0], [0, 10]]);
  });

  it('ne coupe ni un texte ni une cote', () => {
    const texte: DrawEntity = { kind: 'texte', at: pt(0, 0), texte: 'A', hauteur: 2.5, ancrage: 'gauche', ligneDeBase: 'bas', rotation: 0, gras: false, layer: 'texte' };
    expect(estUneCourbe(texte)).toBe(false);
    expect(couper(texte, pt(0, 0), null)).toBeNull();
  });
});
