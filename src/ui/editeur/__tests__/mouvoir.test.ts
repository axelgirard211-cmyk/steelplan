import { describe, expect, it } from 'vitest';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { pt, type DrawEntity } from '../../../core/drawing/scene';
import { cadre, essai, feuille, ligne, mot, pres, rond, type Essai } from './essai';

type Ligne = Extract<DrawEntity, { kind: 'ligne' }>;
const choisie = (e: Essai): EntiteDessin | undefined => e.planche().objet(e.s.selection()[0])?.source;

describe('déplacer, copier', () => {
  it('demande ce qu’il faut déplacer si rien n’est choisi', () => {
    const e = essai([ligne(0, 0, 1, 0)]);
    e.tape('D');
    expect(e.s.lire().demande?.attend).toBe('selection');
    e.clic(0.5, 0);
    e.tape('', '0,0', '@1000,-200');
    expect(e.dernier()).toMatchObject({ a: { x: 50, y: -10 }, b: { x: 51, y: -10 } });
  });

  it('déplace de la valeur tapée, en mm réels, et garde la sélection', () => {
    const e = essai([ligne(0, 0, 1, 0), ligne(0, 5, 1, 5)]);
    e.choisir(0);
    e.tape('M');
    e.clic(0, 0);
    e.tape('@1000,-200');
    expect(choisie(e)).toMatchObject({ a: { x: 50, y: -10 } });
    expect(e.dessin()).toHaveLength(2);
    expect(e.depot.faites()).toEqual(['Déplacer 1 objet']);
  });

  it('le déplacement se tape aussi d’emblée, sans point de base', () => {
    const e = essai([ligne(0, 0, 1, 0)]);
    e.choisir(0);
    e.tape('D', '@0,200');
    expect(e.dernier()).toMatchObject({ a: { x: 0, y: 10 } });
    e.tape('D', '100<180');
    expect(e.dernier()).toMatchObject({ a: { x: -5, y: 10 } });
  });

  it('revenu à sa place, l’objet n’a pas bougé : rien ne s’inscrit', () => {
    const e = essai([ligne(0, 0, 1, 0)]);
    e.choisir(0);
    e.tape('D', '@0,0');
    expect(e.depot.faites()).toEqual([]);
  });

  it('copie autant de fois que l’on clique, toujours depuis la même base', () => {
    const e = essai([ligne(0, 0, 1, 0)]);
    e.choisir(0);
    e.tape('CO');
    e.clic(0, 0);
    e.clic(10, 0);
    e.clic(20, 0);
    e.tape('');
    expect(e.dessin().map((l) => (l as Ligne).a.x)).toEqual([0, 10, 20]);
    expect(e.s.lire().commande).toBeNull();
  });
});

describe('rotation, miroir, échelle', () => {
  it('tourne de l’angle tapé', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    e.tape('RO', '0,0', '90');
    const l = e.dernier() as Ligne;
    expect(pres(l.b, 0, 10)).toBe(true);
  });

  it('ou d’une direction à une autre, en gardant l’original', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    e.tape('RO', '0,0', 'C');
    e.clic(5, 5);
    e.clic(0, 8);
    expect(e.dessin()).toHaveLength(2);
    const l = e.dernier() as Ligne;
    expect(pres(l.b, 10 * Math.SQRT1_2, 10 * Math.SQRT1_2)).toBe(true);
  });

  it('la direction se prend aussi au milieu de deux points', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    e.tape('RO', '0,0', 'M2');
    e.clic(8, -5);
    e.clic(8, 5);
    e.clic(0, 8);
    expect(pres((e.dernier() as Ligne).b, 0, 10)).toBe(true);
  });

  it('refuse un miroir dont les deux points se confondent', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    e.tape('MI');
    e.clic(5, 5);
    e.clic(5, 5);
    expect(e.depot.faites()).toEqual([]);
    expect(e.journal()).toMatch(/ne donnent pas d’axe/);
    e.clic(5, 10);
    e.tape('');
    expect(e.dessin()).toMatchObject([{ a: { x: 0 } }, { a: { x: 10 }, b: { x: 0 } }]);
  });

  it('un miroir ne retourne pas les textes', () => {
    const e = essai([mot(10, 10, 'P12')]);
    e.choisir(0);
    e.tape('MI', '0,0', '#0,10', 'O');
    const t = e.dernier();
    if (t?.kind !== 'texte') throw new Error('pas de texte');
    expect(t.texte).toBe('P12');
    // Il occupe la place symétrique, et se lit toujours de gauche à droite.
    const { min, max } = e.planche().objets[0]!.boite;
    expect(t.rotation).toBe(0);
    expect(max.x).toBeCloseTo(-10, 6);
    expect(min.x).toBeLessThan(-10);
  });

  it('met à l’échelle du facteur tapé, ou jusqu’à une longueur connue', () => {
    const e = essai([rond(1, 0, 1)]);
    e.choisir(0);
    e.tape('SC', '0,0', '2');
    expect(choisie(e)).toMatchObject({ c: { x: 2 }, r: 2 });
    // Le cercle a 40 mm de rayon ; ce qui en mesure 40 en mesurera 100.
    e.tape('SC', '0,0', 'R', '40', '100');
    expect(choisie(e)).toMatchObject({ c: { x: 5 }, r: 5 });
  });

  it('refuse un texte démesuré, qui rendrait le projet impossible à rouvrir', () => {
    const e = essai([mot(10, 10, 'P12')]);
    e.choisir(0);
    e.tape('SC', '0,0', '500');
    expect(e.depot.faites()).toEqual([]);
    expect(e.journal()).toMatch(/refusé.*trop grand/);
  });

  it('une cote mise à l’échelle remesure', () => {
    const e = essai();
    e.tape('COT', '0,0', '#30,0');
    e.clic(15, 8);
    e.choisir(0);
    e.tape('SC', '0,0', '2');
    expect(e.dernier()).toMatchObject({ b: { x: 60, y: 0 }, texte: '' });
  });
});

describe('étirer', () => {
  it('tire les sommets pris dans la fenêtre, et laisse les autres', () => {
    const e = essai([cadre(0, 0, 40, 20), ligne(40, 10, 60, 10), ligne(0, 30, 10, 30)]);
    e.tape('ET');
    e.fenetre(45, 25, 35, -5);
    e.tape('', '@200,0');
    expect(e.dessin()).toMatchObject([
      { points: [pt(0, 0), pt(50, 0), pt(50, 20), pt(0, 20)] },
      { a: { x: 50, y: 10 }, b: { x: 60, y: 10 } },
      { a: { x: 0, y: 30 } },
    ]);
    expect(e.depot.faites()).toEqual(['Étirer 2 objets']);
  });

  it('un objet cliqué part tout entier', () => {
    const e = essai([cadre(0, 0, 40, 20), rond(20, 10, 3)]);
    e.tape('S');
    e.fenetre(45, 25, 35, -5);
    e.clic(23, 10);
    e.tape('');
    e.clic(0, 0);
    e.clic(10, 0);
    expect(e.dessin()).toMatchObject([{ points: [pt(0, 0), pt(50, 0), pt(50, 20), pt(0, 20)] }, { c: { x: 30, y: 10 }, r: 3 }]);
  });

  it('dit quand la fenêtre ne prend aucun sommet', () => {
    const e = essai([ligne(0, 0, 40, 0)]);
    e.tape('ET');
    e.fenetre(25, 5, 15, -5);
    e.tape('', '@200,0');
    expect(e.depot.faites()).toEqual([]);
    expect(e.journal()).toMatch(/ne contient aucun sommet/);
  });
});

describe('réseau', () => {
  it('en ligne : le nombre compte l’original', () => {
    const e = essai([rond(0, 0, 1)]);
    e.choisir(0);
    e.tape('AR', 'L', '@200,0', '4');
    expect(e.dessin().map((c) => (c as { c: { x: number } }).c.x)).toEqual([0, 10, 20, 30]);
    expect(e.depot.faites()).toEqual(['Réseau de 1 objet']);
  });

  it('en rangées et colonnes', () => {
    const e = essai([rond(0, 0, 1)]);
    e.choisir(0);
    e.tape('AR', 'R', '@0,200', '2', '@400,0', '3');
    const l = e.dessin().map((c) => (c as { c: { x: number; y: number } }).c);
    expect(l).toHaveLength(6);
    expect(new Set(l.map((c) => `${c.x},${c.y}`))).toEqual(new Set(['0,0', '0,10', '20,0', '20,10', '40,0', '40,10']));
  });

  it('autour d’un point : un tour entier ne repose pas le dernier sur le premier', () => {
    const e = essai([rond(10, 0, 1)]);
    e.choisir(0);
    e.tape('AR', 'P', '0,0', '4', '360');
    const l = e.dessin().map((c) => (c as { c: { x: number; y: number } }).c);
    expect(l).toHaveLength(4);
    expect([pres(l[1], 0, 10), pres(l[2], -10, 0), pres(l[3], 0, -10)]).toEqual([true, true, true]);
  });

  it('refuse d’écrire des milliers d’objets d’un coup', () => {
    const e = essai([rond(0, 0, 1)]);
    e.choisir(0);
    e.tape('AR', 'R', '@0,200', '100', '@400,0', '100');
    expect(e.dessin()).toHaveLength(1);
    expect(e.journal()).toMatch(/c’est trop/);
  });
});

describe('décaler, aligner', () => {
  it('décale à la distance tapée en mm réels, trait après trait', () => {
    const e = essai([ligne(0, 0, 10, 0), rond(50, 50, 10)]);
    e.tape('O', '40');
    e.clic(5, 0);
    e.clic(5, 3);
    // Au 1:20, 40 mm réels font 2 mm de papier.
    expect(e.dernier()).toMatchObject({ kind: 'ligne', a: { x: 0, y: 2 } });
    e.clic(60, 50);
    e.clic(50, 50);
    expect(e.dernier()).toMatchObject({ kind: 'cercle', r: 8 });
    expect(e.s.lire().demande?.attend).toBe('objet');
    expect(e.s.reglages().decalage).toBe(40);
  });

  it('dit quand il ne resterait rien du cercle, et redemande le côté', () => {
    const e = essai([rond(50, 50, 1)]);
    e.tape('O', '40');
    e.clic(51, 50);
    e.clic(50, 50);
    expect(e.journal()).toMatch(/il ne reste rien/);
    e.clic(60, 50);
    expect(e.dernier()).toMatchObject({ r: 3 });
  });

  it('aligne par deux points, avec ou sans mise à l’échelle', () => {
    const poser = (reponse: string): Ligne => {
      const e = essai([ligne(0, 0, 10, 0)]);
      e.choisir(0);
      e.tape('AL', '0,0', '#50,50', '#10,0', '#50,70', reponse);
      return e.dernier() as Ligne;
    };
    const sans = poser('N');
    expect([pres(sans.a, 50, 50), pres(sans.b, 50, 60)]).toEqual([true, true]);
    const avec = poser('O');
    expect([pres(avec.a, 50, 50), pres(avec.b, 50, 70)]).toEqual([true, true]);
  });

  it('un seul couple de points déplace', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    e.tape('AL', '0,0', '#5,5', '');
    expect(e.dernier()).toMatchObject({ a: { x: 5, y: 5 }, b: { x: 15, y: 5 } });
  });
});

describe('le fond blanc d’un repère', () => {
  const fond = (x0: number, y0: number, x1: number, y1: number): DrawEntity => ({ kind: 'remplissage', contour: [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)], trous: [], gris: 1, layer: 'reperage' });
  const repere = (): Essai => essai(feuille([ligne(0, 10, 100, 10), fond(8, 8, 26, 14), mot(10, 10, 'P12', 'reperage')]));

  it('ne se désigne pas : on prend le texte qu’il porte', () => {
    const e = repere();
    expect(e.planche().objets.map((x) => x.source.kind)).toEqual(['ligne', 'texte']);
  });

  it('suit son texte que l’on déplace, tourne, copie ou efface', () => {
    const fonds = (e: Essai): DrawEntity[] => e.planche().affichee.scene.entities.filter((x) => x.kind === 'remplissage');
    const e = repere();
    e.choisir(1);
    e.tape('D', '@0,400');
    expect(fonds(e)).toMatchObject([{ contour: [pt(8, 28), pt(26, 28), pt(26, 34), pt(8, 34)] }]);
    e.tape('CO', '@0,400');
    expect(fonds(e)).toHaveLength(2);
    e.choisir(1);
    e.tape('E');
    expect(fonds(e)).toMatchObject([{ contour: [pt(8, 48), pt(26, 48), pt(26, 54), pt(8, 54)] }]);
    expect(e.dessin().filter((x) => x.kind === 'texte')).toHaveLength(1);
  });
});
