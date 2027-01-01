import { describe, expect, it } from 'vitest';
import { Regle } from '../../../core/drawing/regle';
import { pt } from '../../../core/drawing/scene';
import { lireSaisie } from '../../dao/saisie';
import { pointSaisi } from '../commandes/saisie';
import { cadre, essai, feuille, ligne, pres, rond } from './essai';

/** Au 1:20, 1 000 mm réels font 50 mm de papier. */
describe('saisie au clavier', () => {
  const lu = (texte: string, base: [number, number] | null, pointeur: [number, number] | null = null): unknown => pointSaisi(lireSaisie(texte), base && pt(...base), pointeur && pt(...pointeur), new Regle({ echelle: 20 }));

  it('lit les déplacements, le polaire et la distance directe en mm réels', () => {
    expect(lu('@1000,0', [10, 10])).toEqual(pt(60, 10));
    expect(lu('1000,0', [10, 10])).toEqual(pt(60, 10));
    expect(lu('400', [0, 0], [0, 30])).toEqual(pt(0, 20));
    expect(lu('x-200', [10, 10])).toEqual(pt(0, 10));
    expect(lu('y200', [10, 10])).toEqual(pt(10, 20));
    const p = lu('1000<90', [0, 0]) as { x: number; y: number };
    expect([p.x, p.y].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0, 50]);
  });

  it('lit « x,y » sur la feuille, en mm papier, quand rien n’est commencé ou avec « # »', () => {
    expect(lu('100,50', null)).toEqual(pt(100, 50));
    expect(lu('#100,50', [10, 10])).toEqual(pt(100, 50));
  });

  it('refuse ce qui ne désigne pas un point', () => {
    for (const [t, base] of [['@10,10', null], ['z500', [0, 0]], ['1,2,3', [0, 0]], ['abc', [0, 0]], ['400', [0, 0]]] as const) expect(lu(t, base as [number, number] | null), t).toBeNull();
  });
});

describe('ligne', () => {
  it('enchaîne les segments, et « C » ferme sur le premier point', () => {
    const e = essai();
    e.tape('L');
    e.clic(0, 0);
    e.clic(10, 0);
    e.tape('@0,200', 'C');
    const l = e.dessin();
    expect(l).toHaveLength(3);
    expect(l[1]).toMatchObject({ kind: 'ligne', a: { x: 10, y: 0 }, b: { x: 10, y: 10 }, layer: 'contour' });
    expect(l[2]).toMatchObject({ a: { x: 10, y: 10 }, b: { x: 0, y: 0 } });
    expect(e.s.lire().commande).toBeNull();
  });

  it('« U » reprend le dernier segment, et l’on repart d’avant lui', () => {
    const e = essai();
    e.tape('L', '0,0', '@200,0', '@0,200', 'U', '@0,-200', '');
    expect(e.dessin()).toHaveLength(2);
    expect(e.dernier()).toMatchObject({ a: { x: 10, y: 0 }, b: { x: 10, y: -10 } });
  });

  it('ne trace pas un trait sans longueur', () => {
    const e = essai();
    e.tape('L');
    e.clic(5, 5);
    e.clic(5, 5);
    expect(e.dessin()).toHaveLength(0);
    expect(e.s.lire().demande?.base).toEqual(pt(5, 5));
  });

  it('va dans le calque choisi', () => {
    const e = essai();
    e.s.regler({ calque: 'axe' });
    e.tape('L', '0,0', '@200,0', '');
    expect(e.dernier()).toMatchObject({ layer: 'axe' });
  });

  it('propose de suivre le trait d’où elle part, et sa perpendiculaire', () => {
    const e = essai([ligne(0, 0, 30, 40)]);
    e.tape('L');
    e.clic(30, 40);
    expect(e.s.lire().demande?.axes?.map((a) => [a.nom, Math.round(a.dir.x * 100) / 100, Math.round(a.dir.y * 100) / 100])).toEqual([
      ['le long du trait', 0.6, 0.8],
      ['perpendiculaire', -0.8, 0.6],
    ]);
  });
});

describe('polyligne', () => {
  it('se pose d’un seul tenant à Entrée', () => {
    const e = essai();
    e.tape('pl');
    e.clic(0, 0);
    e.clic(10, 0);
    e.clic(10, 5);
    expect(e.dessin()).toHaveLength(0);
    e.tape('');
    expect(e.dessin()).toEqual([{ kind: 'polyligne', points: [pt(0, 0), pt(10, 0), pt(10, 5)], fermee: false, layer: 'contour' }]);
    expect(e.depot.faites()).toEqual(['Polyligne']);
  });

  it('se ferme en revenant à son départ, auquel le pointeur se prend', () => {
    const e = essai();
    e.tape('PL', '0,0', '@200,0', '@0,200');
    expect(e.s.lire().demande?.ebauche).toEqual([{ kind: 'polyligne', points: [pt(0, 0), pt(10, 0)], fermee: false, layer: 'contour' }]);
    e.clic(0, 0);
    expect(e.dernier()).toMatchObject({ fermee: true, points: [pt(0, 0), pt(10, 0), pt(10, 10)] });
  });

  it('un seul point n’en fait pas une', () => {
    const e = essai();
    e.tape('PL', '0,0', '');
    expect(e.dessin()).toHaveLength(0);
    expect(e.depot.faites()).toEqual([]);
  });
});

describe('rectangle, polygone', () => {
  it('rectangle, au coin opposé tapé', () => {
    const e = essai();
    e.tape('REC', '0,0', '@400,200');
    expect(e.dernier()).toMatchObject({ kind: 'polyligne', fermee: true, points: [pt(0, 0), pt(20, 0), pt(20, 10), pt(0, 10)] });
  });

  it('rectangle par son centre', () => {
    const e = essai();
    e.tape('REC', 'C', '50,50', '200,100');
    expect(e.dernier()).toMatchObject({ points: [pt(40, 45), pt(60, 45), pt(60, 55), pt(40, 55)] });
  });

  it('refuse un rectangle plat, et redemande', () => {
    const e = essai();
    e.tape('REC', '0,0', '@400,0');
    expect(e.journal()).toMatch(/serait plat/);
    e.tape('@400,200');
    expect(e.dessin()).toHaveLength(1);
  });

  it('un rayon tapé pose le polygone sur un côté horizontal', () => {
    const e = essai();
    e.tape('PG', '4', '100,100', '200');
    const p = e.dernier();
    if (p?.kind !== 'polyligne') throw new Error('pas de polygone');
    // Un carré inscrit dans un cercle de 10 mm : demi-côté 10/√2.
    const c = 10 / Math.SQRT2;
    expect(p.points).toHaveLength(4);
    for (const q of p.points) expect([Math.abs(q.x - 100), Math.abs(q.y - 100)].every((v) => Math.abs(v - c) < 1e-9)).toBe(true);
  });

  it('par le milieu d’un côté, la distance est celle des côtés au centre', () => {
    const e = essai();
    e.tape('PG', '6', '0,0', 'M', '200');
    const p = e.dernier();
    if (p?.kind !== 'polyligne') throw new Error('pas de polygone');
    // Hexagone de 10 mm d'apothème : 20 mm sur plats, et ses sommets à 10/cos 30°.
    expect(Math.min(...p.points.map((q) => q.y))).toBeCloseTo(-10, 9);
    expect(Math.max(...p.points.map((q) => q.y))).toBeCloseTo(10, 9);
    expect(Math.hypot(p.points[0]!.x, p.points[0]!.y)).toBeCloseTo(10 / Math.cos(Math.PI / 6), 9);
    expect(e.s.reglages().cotes).toBe(6);
  });
});

describe('cercle, arc', () => {
  it('prend le rayon, ou le diamètre, en mm réels', () => {
    const e = essai();
    e.tape('C', '50,50', '200', 'C', '50,50', 'D', '200');
    expect(e.dessin()).toMatchObject([{ kind: 'cercle', r: 10 }, { kind: 'cercle', r: 5 }]);
  });

  it('par un diamètre, par trois points', () => {
    const e = essai();
    e.tape('C', '2P', '0,0', '@200,0');
    expect(e.dernier()).toMatchObject({ kind: 'cercle', c: { x: 5, y: 0 }, r: 5 });
    e.tape('C', '3P');
    e.clic(10, 0);
    e.clic(0, 10);
    e.clic(-10, 0);
    const c = e.dernier();
    if (c?.kind !== 'cercle') throw new Error('pas de cercle');
    expect(pres(c.c, 0, 0)).toBe(true);
    expect(c.r).toBeCloseTo(10, 9);
  });

  it('arc par trois points, qui ne peuvent pas être alignés', () => {
    const e = essai();
    e.tape('A');
    e.clic(10, 0);
    e.clic(0, 10);
    e.clic(-10, 20);
    expect(e.journal()).toMatch(/alignés/);
    e.clic(-10, 0);
    const a = e.dernier();
    if (a?.kind !== 'arc') throw new Error('pas d’arc');
    expect(a.r).toBeCloseTo(10, 9);
    expect(a.a1 - a.a0).toBeCloseTo(Math.PI, 9);
  });

  it('arc par son centre : dans le sens trigonométrique, ou de l’angle tapé', () => {
    const e = essai();
    e.tape('A', 'C', '0,0', '@200,0');
    e.clic(0, -5);
    expect(e.dernier()).toMatchObject({ kind: 'arc', r: 10, a0: 0 });
    expect((e.dernier() as { a1: number }).a1).toBeCloseTo((3 * Math.PI) / 2, 9);
    e.tape('A', 'C', '0,0', '@200,0', '-90');
    expect((e.dernier() as { a1: number }).a1).toBeCloseTo(-Math.PI / 2, 9);
  });
});

describe('texte, repère', () => {
  it('garde les espaces, et enchaîne les lignes l’une sous l’autre', () => {
    const e = essai();
    e.tape('T', '5,5', 'Nota : platine galvanisée', 'par trempage à chaud', '');
    const [a, b] = e.dessin();
    expect(a).toMatchObject({ kind: 'texte', texte: 'Nota : platine galvanisée', hauteur: 2.5, layer: 'texte', at: { x: 5, y: 5 } });
    expect(b).toMatchObject({ texte: 'par trempage à chaud', at: { x: 5, y: 1 } });
  });

  it('la hauteur et l’angle se règlent avant de poser, et se retiennent', () => {
    const e = essai();
    e.tape('T', 'H', '5', 'A', '90', '50,50', 'un', 'deux', '');
    const [a, b] = e.dessin();
    expect(a).toMatchObject({ hauteur: 5, rotation: 90 });
    // À la verticale, la ligne suivante est à droite de la première.
    expect(b).toMatchObject({ kind: 'texte' });
    expect(pres((b as { at: { x: number; y: number } }).at, 58, 50)).toBe(true);
    expect(e.s.reglages()).toMatchObject({ hauteurTexte: 5, angleTexte: 90 });
  });

  it('un texte vide ne se pose pas', () => {
    const e = essai();
    e.tape('T', '5,5', '');
    expect(e.dessin()).toHaveLength(0);
  });

  it('repère : une flèche, un coude, et ce qu’elle désigne', () => {
    const e = essai();
    e.tape('LR', '10,10', '@200,200', '@100,0', '', 'soudé en atelier');
    expect(e.dernier()).toMatchObject({ kind: 'repere', texte: 'soudé en atelier', points: [pt(10, 10), pt(20, 20), pt(25, 20)], hauteur: 2.5 });
  });
});

describe('hachurer', () => {
  it('ce qu’enferme un contour, trou exclu', () => {
    const e = essai([cadre(0, 0, 40, 20), rond(20, 10, 4)]);
    e.choisir(0, 1);
    e.tape('H');
    const h = e.dernier();
    if (h?.kind !== 'hachure') throw new Error('pas de hachure');
    expect(h.contour).toHaveLength(4);
    expect(h.trous).toHaveLength(1);
    expect(h).toMatchObject({ pas: 2, angle: 45, layer: 'hachure' });
    // Elle est choisie : son pas et son angle se règlent tout de suite dans la palette.
    expect(e.s.selection()).toEqual([e.planche().objets.at(-1)?.cle]);
  });

  it('des lignes qui se touchent par leurs bouts, dans n’importe quel ordre', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(10, 8, 0, 0), ligne(10, 0, 10, 8)]);
    e.choisir(0, 1, 2);
    e.tape('H');
    expect(e.dernier()).toMatchObject({ kind: 'hachure' });
  });

  it('dit quand rien n’est enfermé', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(0, 5, 10, 5)]);
    e.choisir(0, 1);
    e.tape('H');
    expect(e.dessin()).toHaveLength(2);
    expect(e.journal()).toMatch(/n’enferment aucune surface/);
  });
});

describe('au clavier', () => {
  it('dit qu’une commande est inconnue, sans rien faire', () => {
    const e = essai();
    e.tape('XYZ');
    expect(e.depot.faites()).toEqual([]);
    expect(e.journal()).toMatch(/inconnue/);
  });

  it('Échap abandonne la commande en cours sans rien poser', () => {
    const e = essai();
    e.tape('REC', '0,0');
    e.s.echapper();
    expect(e.s.lire()).toMatchObject({ commande: null, demande: null });
    expect(e.dessin()).toHaveLength(0);
  });

  it('un point se prend au milieu de deux autres, ou à un décalage d’un autre', () => {
    const e = essai(feuille([], 10));
    e.tape('C', 'M2', '0,0', '100,0', '100');
    expect(e.dernier()).toMatchObject({ c: { x: 5, y: 0 }, r: 10 });
    e.tape('C', 'DE', '20,20', '40,60', '100');
    expect(e.dernier()).toMatchObject({ c: { x: 24, y: 26 } });
  });
});
