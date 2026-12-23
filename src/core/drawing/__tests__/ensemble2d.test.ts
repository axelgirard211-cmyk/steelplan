import { describe, expect, it } from 'vitest';
import { traitsDAnnotation } from '../annotations';
import { decomposer, etirer, joindre } from '../ensemble2d';
import { donner, semblables, surLeCalque } from '../proprietes2d';
import type { EntiteDessin } from '../retouches';
import { pt, type DrawEntity, type Pt } from '../scene';

type Arc = Extract<DrawEntity, { kind: 'arc' }>;
const ligne = (x0: number, y0: number, x1: number, y1: number): Extract<DrawEntity, { kind: 'ligne' }> => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour' });
const net = <T,>(x: T): T => JSON.parse(JSON.stringify(x, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 + 0 : v))) as T;
const carre: DrawEntity = { kind: 'polyligne', points: [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)], fermee: true, layer: 'axe' };
const cote = (x: Partial<Extract<EntiteDessin, { kind: 'cote' }>> = {}): EntiteDessin => ({ kind: 'cote', a: pt(0, 0), b: pt(10, 0), decalage: 5, texte: '', layer: 'cotation', ...x });

describe('décomposer', () => {
  it('fait des lignes d’une polyligne, et les traits d’une cote', () => {
    const l = decomposer(carre, 10);
    expect(l).toHaveLength(4);
    expect(l?.[3]).toEqual({ kind: 'ligne', a: pt(0, 10), b: pt(0, 0), layer: 'axe' });
    const c = decomposer(cote(), 20);
    expect(c?.find((e) => e.kind === 'texte')).toMatchObject({ texte: '200' });
    expect(c?.every((e) => e.kind !== 'cote')).toBe(true);
  });

  it('fait des lignes d’une hachure, et rien d’une ligne', () => {
    const h = decomposer({ kind: 'hachure', contour: [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)], trous: [], pas: 2, angle: 0, layer: 'hachure' }, 1);
    expect(h?.length).toBeGreaterThan(3);
    expect(h?.every((e) => e.kind === 'ligne' && e.layer === 'hachure')).toBe(true);
    expect(decomposer(ligne(0, 0, 1, 0), 1)).toBeNull();
  });
});

describe('joindre', () => {
  it('coud des lignes bout à bout, dans n’importe quel sens, et ferme le contour', () => {
    const r = joindre([ligne(0, 0, 10, 0), ligne(10, 10, 10, 0), ligne(30, 30, 40, 40), ligne(0, 0, 10, 10)]);
    expect(r).toEqual([{ entite: { kind: 'polyligne', points: [pt(0, 0), pt(10, 0), pt(10, 10)], fermee: true, layer: 'contour' }, de: [0, 1, 3] }]);
  });

  it('refait une seule ligne de tronçons alignés, même espacés', () => {
    expect(joindre([ligne(0, 0, 4, 0), ligne(20, 0, 6, 0)])).toEqual([{ entite: ligne(0, 0, 20, 0), de: [0, 1] }]);
    // ⚠ Mais pas quand la sélection porte autre chose : deux rectangles côte à côte ne se rejoignent pas.
    expect(joindre([ligne(0, 0, 4, 0), ligne(6, 0, 20, 0), ligne(50, 50, 50, 60)])).toEqual([]);
  });

  it('ôte le sommet où rien ne tourne', () => {
    expect(joindre([ligne(0, 0, 4, 0), ligne(4, 0, 9, 0), ligne(9, 0, 9, 5)])).toMatchObject([{ entite: { points: [pt(0, 0), pt(9, 0), pt(9, 5)] }, de: [0, 1, 2] }]);
  });

  it('garde la courbe d’un arc entre deux lignes', () => {
    const arc: DrawEntity = { kind: 'arc', c: pt(10, 5), r: 5, a0: -Math.PI / 2, a1: Math.PI / 2, layer: 'contour' };
    const [r] = joindre([ligne(0, 0, 10, 0), arc, ligne(10, 10, 0, 10)]);
    const points = (r?.entite as Extract<DrawEntity, { kind: 'polyligne' }>).points;
    expect(r?.de).toEqual([0, 1, 2]);
    expect(points.length).toBeGreaterThan(20);
    for (const p of points.filter((q) => q.x > 10.001)) expect(Math.hypot(p.x - 10, p.y - 5)).toBeCloseTo(5, 6);
  });

  it('ne réunit rien de ce qui ne se touche pas', () => {
    expect(joindre([ligne(0, 0, 1, 0), ligne(1.2, 0, 1.2, 4)])).toEqual([]);
    expect(joindre([carre, ligne(0, 0, -5, 0)])).toEqual([]);
  });
});

describe('étirer', () => {
  const droite = (p: Pt): boolean => p.x > 8;

  it('tire les sommets pris, et laisse les autres', () => {
    expect(etirer(carre, droite, pt(5, 0))).toMatchObject({ points: [pt(0, 0), pt(15, 0), pt(15, 10), pt(0, 10)] });
    expect(etirer(ligne(0, 0, 10, 0), droite, pt(2, 1))).toMatchObject({ a: pt(0, 0), b: pt(12, 1) });
    const loin = ligne(0, 0, 5, 0);
    expect(etirer(loin, droite, pt(5, 0))).toBe(loin);
  });

  it('emporte un cercle et un texte par leur point', () => {
    expect(etirer({ kind: 'cercle', c: pt(9, 0), r: 5, layer: 'contour' }, droite, pt(1, 2))).toMatchObject({ c: pt(10, 2), r: 5 });
    const cercle: EntiteDessin = { kind: 'cercle', c: pt(6, 0), r: 5, layer: 'contour' };
    expect(etirer(cercle, droite, pt(1, 2))).toBe(cercle);
  });

  it('laisse la ligne de cote en place, et la mesure suit', () => {
    expect(etirer(cote(), droite, pt(4, 0))).toMatchObject({ a: pt(0, 0), b: pt(14, 0), decalage: 5 });
    // Les deux origines descendent, la ligne de cote non.
    expect(etirer(cote(), (p) => p.y < 1, pt(0, -3))).toMatchObject({ a: pt(0, -3), b: pt(10, -3), decalage: 8 });
    // La ligne de cote seule s'éloigne.
    expect(etirer(cote(), (p) => p.y > 4, pt(0, 3))).toMatchObject({ a: pt(0, 0), decalage: 8 });
    // Horizontale entre deux points de hauteurs différentes : elle ne s'incline pas.
    expect(etirer(cote({ b: pt(10, 2), direction: 0 }), droite, pt(4, -9))).toMatchObject({ b: pt(14, -7), decalage: 5, direction: 0 });
  });

  it('garde la flèche d’un arc tiré par un bout', () => {
    const arc: DrawEntity = { kind: 'arc', c: pt(0, 0), r: 10, a0: Math.PI, a1: 0, layer: 'contour' };
    const t = etirer(arc, droite, pt(4, 0)) as Arc;
    const milieu = (t.a0 + t.a1) / 2;
    expect(net(pt(t.c.x + t.r * Math.cos(milieu), t.c.y + t.r * Math.sin(milieu)))).toEqual(pt(2, 10));
    expect(net(pt(t.c.x + t.r * Math.cos(t.a1), t.c.y + t.r * Math.sin(t.a1)))).toEqual(pt(14, 0));
  });
});

describe('propriétés', () => {
  const texte: DrawEntity = { kind: 'texte', at: pt(0, 0), texte: 'A', hauteur: 3.5, ancrage: 'gauche', ligneDeBase: 'bas', rotation: 90, gras: true, layer: 'reperage' };

  it('donne le calque, et l’écriture d’un texte à un texte', () => {
    expect(donner(texte, ligne(0, 0, 1, 0))).toMatchObject({ kind: 'ligne', layer: 'reperage' });
    expect(donner(texte, { ...texte, texte: 'B', hauteur: 2, gras: false, layer: 'texte' })).toMatchObject({ texte: 'B', hauteur: 3.5, gras: true, layer: 'reperage' });
  });

  it('laisse à une cote le calque de sa nature', () => {
    expect(donner(texte, cote())).toEqual(cote());
    const c = cote();
    expect(surLeCalque(c, 'contour')).toBe(c);
  });

  it('reconnaît ce qui est du même genre', () => {
    expect(semblables(ligne(0, 0, 1, 0), ligne(5, 5, 9, 9))).toBe(true);
    expect(semblables(ligne(0, 0, 1, 0), { ...ligne(5, 5, 9, 9), layer: 'axe' })).toBe(false);
  });

  it('une cote décomposée a les traits de la cote', () => {
    expect(decomposer(cote(), 5)).toEqual(traitsDAnnotation(cote() as never, 5));
  });
});
