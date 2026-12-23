import { describe, expect, it } from 'vitest';
import { inscription, type Annotation } from '../../../core/drawing/annotations';
import { pt } from '../../../core/drawing/scene';
import { nommer } from '../nommer';
import { cadre, essai, feuille, ligne, rond, type Essai } from './essai';

const lu = (e: Essai): string => inscription(e.dernier() as Annotation);

describe('cote', () => {
  it('entre deux points, sa ligne là où l’on clique', () => {
    const e = essai();
    e.tape('COT');
    e.clic(0, 0);
    e.clic(30, 0);
    e.clic(15, 8);
    expect(e.dernier()).toMatchObject({ kind: 'cote', a: { x: 0, y: 0 }, b: { x: 30, y: 0 }, decalage: 8, texte: '', layer: 'cotation' });
    expect(e.dernier()).not.toHaveProperty('direction');
    // 30 mm de papier au 1:20.
    expect(lu(e)).toBe('600');
  });

  it('alignée, elle suit la pente ; « H » et « V » la redressent', () => {
    const e = essai();
    const poser = (...mots: string[]): string => {
      e.tape('COT', '0,0', '#30,40', ...mots);
      e.clic(-20, 60);
      return lu(e);
    };
    expect(poser()).toBe('1000');
    expect(poser('H')).toBe('600');
    expect(poser('V')).toBe('800');
  });

  it('la distance de la ligne se tape, du côté où est le pointeur', () => {
    const e = essai();
    e.tape('COT', '0,0', '#30,0');
    e.vise(15, -4);
    e.tape('200');
    expect(e.dernier()).toMatchObject({ decalage: -10 });
  });

  it('cote un trait entier : le côté de contour que l’on clique', () => {
    const e = essai([cadre(0, 0, 40, 20)]);
    e.tape('COT', 'O');
    e.clic(40, 6);
    e.clic(50, 10);
    expect(lu(e)).toBe('400');
  });

  it('un texte imposé peut contenir la mesure', () => {
    const e = essai();
    e.tape('COT', '0,0', '#30,0', 'T', '2 × <>');
    e.clic(15, 8);
    expect(e.dernier()).toMatchObject({ texte: '2 × <>' });
    expect(lu(e)).toBe('2 × 600');
    e.tape('COT', '0,0', '#30,0', 'T', 'L. variable');
    e.clic(15, 8);
    expect(lu(e)).toBe('L. variable');
  });

  it('refuse deux origines confondues', () => {
    const e = essai();
    e.tape('COT', '0,0');
    e.clic(0, 0);
    expect(e.journal()).toMatch(/se confondent/);
    e.clic(30, 0);
    e.clic(15, 8);
    expect(e.dessin()).toHaveLength(1);
  });

  it('sa ligne s’aligne sur les cotes voisines, et sur elles seules', () => {
    const e = essai();
    e.tape('COT', '0,0', '#30,0');
    expect(e.s.lire().demande?.accroche).toBe('cotes');
  });
});

describe('cote droite', () => {
  it('se lit à l’horizontale au-dessus des deux points, à la verticale à côté', () => {
    const e = essai();
    const poser = (x: number, y: number): string => {
      e.tape('DLI', '0,0', '#30,40');
      e.clic(x, y);
      return lu(e);
    };
    expect(poser(15, 60)).toBe('600');
    expect(e.dernier()).toMatchObject({ direction: 0, decalage: 60 });
    expect(poser(-12, 20)).toBe('800');
    expect(e.dernier()).toMatchObject({ direction: Math.PI / 2 });
    expect((e.dernier() as { decalage: number }).decalage).toBeCloseTo(12, 9);
  });
});

describe('cote continue', () => {
  it('enchaîne depuis la dernière cote, sur la même ligne', () => {
    const e = essai();
    e.tape('COT', '0,0', '#30,0');
    e.clic(15, 8);
    e.tape('CCO');
    e.clic(50, 0);
    e.clic(90, 5);
    e.tape('');
    const l = e.dessin();
    expect(l).toHaveLength(3);
    expect(l[1]).toMatchObject({ a: { x: 30, y: 0 }, b: { x: 50, y: 0 }, direction: 0, decalage: 8 });
    // La ligne reste à y = 8, même depuis une origine plus haute.
    expect(l[2]).toMatchObject({ a: { x: 50, y: 0 }, b: { x: 90, y: 5 }, decalage: 8 });
    expect(l.map((c) => inscription(c as Annotation))).toEqual(['600', '400', '800']);
  });

  it('refuse un point au droit du précédent : il n’y a rien à mesurer', () => {
    const e = essai();
    e.tape('COT', '0,0', '#30,0');
    e.clic(15, 8);
    e.tape('CCO');
    e.clic(30, -6);
    expect(e.dessin()).toHaveLength(1);
    expect(e.journal()).toMatch(/rien à mesurer/);
  });

  it('sans cote, demande laquelle prolonger', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.tape('CCO');
    expect(e.s.lire().demande?.attend).toBe('objet');
    e.clic(5, 0);
    expect(e.journal()).toMatch(/cliquez une cote de longueur/);
  });

  it('repart de la cote choisie plutôt que de la dernière', () => {
    const e = essai();
    e.tape('COT', '0,0', '#30,0');
    e.clic(15, 8);
    e.tape('COT', '#100,0', '#120,0');
    e.clic(110, 8);
    e.choisir(0);
    e.tape('CCO');
    e.clic(60, 0);
    expect(e.dernier()).toMatchObject({ a: { x: 30, y: 0 }, b: { x: 60, y: 0 } });
  });
});

describe('cote de rayon, de diamètre', () => {
  it('se lisent à l’échelle', () => {
    const e = essai(feuille([rond(50, 50, 5.5)], 2));
    e.tape('CRA');
    e.clic(55.5, 50);
    e.clic(70, 70);
    expect(e.dernier()).toMatchObject({ kind: 'cote-rayon', c: { x: 50, y: 50 }, r: 5.5, diametre: false });
    expect(lu(e)).toBe('R11');
    expect(nommer(e.dernier() as Annotation)).toBe('Cote de rayon R11');
    e.tape('CDI');
    e.clic(55.5, 50);
    e.clic(70, 70);
    expect(lu(e)).toBe('Ø22');
    expect(nommer(e.dernier() as Annotation)).toBe('Cote de diamètre Ø22');
  });

  it('refusent une ligne', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.tape('CDI');
    e.clic(5, 0);
    expect(e.journal()).toMatch(/un cercle ou un arc/);
  });
});

describe('cote d’angle', () => {
  const equerre = [ligne(0, 0, 40, 0), ligne(0, 0, 0, 40)];

  it('mesure l’angle où l’on pose l’arc, parmi les quatre', () => {
    const e = essai([ligne(-40, 0, 40, 0), ligne(-30, -30, 30, 30)]);
    const poser = (x: number, y: number): string => {
      e.tape('CAN');
      e.clic(30, 0);
      e.clic(20, 20);
      e.clic(x, y);
      return lu(e);
    };
    expect(poser(20, 8)).toBe('45°');
    expect(poser(0, 20)).toBe('135°');
    expect(poser(-20, -8)).toBe('45°');
    expect(poser(0, -20)).toBe('135°');
  });

  it('refuse deux côtés parallèles, et redemande le second', () => {
    const e = essai([...equerre, ligne(0, 10, 40, 10)]);
    e.tape('CAN');
    e.clic(20, 0);
    e.clic(20, 10);
    expect(e.journal()).toMatch(/parallèles/);
    e.clic(0, 25);
    e.clic(10, 10);
    expect(lu(e)).toBe('90°');
  });

  it('par trois points', () => {
    const e = essai();
    e.tape('CAN', 'P', '0,0', '#40,0', '#20,20');
    e.clic(20, 8);
    expect(e.dernier()).toMatchObject({ kind: 'cote-angle', sommet: { x: 0, y: 0 } });
    expect(lu(e)).toBe('45°');
  });
});

describe('après la pose', () => {
  it('le chiffre suit la cote que l’on étire ; un texte qui le contient aussi', () => {
    const e = essai();
    e.tape('COT', '0,0', '#30,0', 'T', '<> hors tout');
    e.clic(15, 8);
    e.tape('ET');
    e.fenetre(35, 5, 25, -5);
    e.tape('', '@200,0');
    expect(e.dernier()).toMatchObject({ b: pt(40, 0) });
    expect(lu(e)).toBe('800 hors tout');
  });
});
