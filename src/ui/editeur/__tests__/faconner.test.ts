import { describe, expect, it } from 'vitest';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { pt, type DrawEntity } from '../../../core/drawing/scene';
import { cadre, essai, ligne, mot, pres, rond } from './essai';

type Ligne = Extract<DrawEntity, { kind: 'ligne' }>;
type Polyligne = Extract<DrawEntity, { kind: 'polyligne' }>;
const lignes = (l: readonly EntiteDessin[]): Ligne[] => l.filter((e): e is Ligne => e.kind === 'ligne');
const proche = (p: { x: number; y: number }, x: number, y: number): void => {
  expect(p.x).toBeCloseTo(x, 12);
  expect(p.y).toBeCloseTo(y, 12);
};

describe('ajuster', () => {
  it('au point d’intersection exact de traits obliques', () => {
    /*
     * Cible y = 0 de x = 0 à 10. Coupantes obliques :
     *  (2, −3)→(5, 3) : y = 0 pour t = 1/2, donc x = 3,5 ;
     *  (6, −1)→(8, 1) : y = 0 pour t = 1/2, donc x = 7.
     * Un clic en x = 5 retire [3,5 ; 7] et laisse [0 ; 3,5] et [7 ; 10].
     */
    const e = essai([ligne(0, 0, 10, 0), ligne(2, -3, 5, 3), ligne(6, -1, 8, 1)]);
    e.tape('AJ');
    e.clic(5, 0.1);
    const [g, d] = lignes(e.dessin());
    proche(g!.a, 0, 0);
    proche(g!.b, 3.5, 0);
    proche(d!.a, 7, 0);
    proche(d!.b, 10, 0);
    // La commande reste ouverte pour le tronçon suivant, comme en DAO.
    expect(e.s.lire().commande).toBe('Ajuster');
  });

  it('un bout : il ne reste qu’un morceau', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(2, -3, 5, 3), ligne(6, -1, 8, 1)]);
    e.tape('AJ');
    e.clic(9, 0);
    expect(e.dessin()).toHaveLength(3);
    proche(lignes(e.dessin())[0]!.b, 7, 0);
  });

  it('un côté de contour, un cercle, un arc', () => {
    const e = essai([cadre(0, 0, 20, 10), ligne(5, -5, 5, 5), ligne(15, -5, 15, 5), rond(50, 0, 5), ligne(40, 0, 60, 0)]);
    e.tape('AJ');
    e.clic(10, 0);
    // Le contour s'ouvre là, et garde tout le reste d'un seul tenant.
    const contour = e.dessin()[0] as Polyligne;
    expect(contour.fermee).toBe(false);
    expect([pres(contour.points[0], 15, 0), pres(contour.points.at(-1), 5, 0)]).toEqual([true, true]);
    e.clic(50, 5);
    expect(e.dessin().some((x) => x.kind === 'arc' && Math.abs(Math.abs(x.a1 - x.a0) - Math.PI) < 1e-9)).toBe(true);
  });

  it('refuse quand rien ne coupe, et dit quoi faire', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(0, 2, 10, 2), ligne(-5, -1, 15, -1), ligne(3, 0.6, 7, 0.6)]);
    e.tape('AJ');
    e.clic(5, 0);
    expect(e.depot.faites()).toEqual([]);
    expect(e.journal()).toMatch(/aucun autre trait ne croise/);
    expect(e.s.lire().commande).toBe('Ajuster');
  });

  it('refuse un texte, et ce qui n’est pas là', () => {
    const e = essai([mot(0, 0, 'P1')]);
    e.tape('AJ');
    e.clic(1, 1);
    expect(e.journal()).toMatch(/une ligne, un contour, un cercle ou un arc/);
    e.clic(50, 50);
    expect(e.journal()).toMatch(/Aucun objet sous le pointeur/);
  });

  it('avec Maj, il prolonge', () => {
    const e = essai([ligne(4, 0, 5, 0), ligne(7, -5, 7, 5)]);
    e.tape('AJ');
    e.clic(4.9, 0, { maj: true });
    proche(lignes(e.dessin())[0]!.b, 7, 0);
    expect(e.depot.faites()).toEqual(['Prolonger']);
  });
});

describe('prolonger', () => {
  it('une ligne oblique, jusqu’à l’intersection exacte', () => {
    // y = x/2 prolongée jusqu'à x = 6 : (6, 3).
    const e = essai([ligne(0, 0, 2, 1), ligne(6, -10, 6, 10), ligne(9, -10, 9, 10)]);
    e.tape('PR');
    e.clic(1.9, 0.95);
    proche(lignes(e.dessin())[0]!.a, 0, 0);
    proche(lignes(e.dessin())[0]!.b, 6, 3);
  });

  it('par le bout le plus proche du clic', () => {
    const e = essai([ligne(0, 0, 2, 1), ligne(-4, -10, -4, 10), ligne(6, -10, 6, 10)]);
    e.tape('PR');
    e.clic(0.1, 0.05);
    proche(lignes(e.dessin())[0]!.a, -4, -2);
    proche(lignes(e.dessin())[0]!.b, 2, 1);
  });

  it('refuse des traits parallèles, ou de l’autre côté', () => {
    for (const autres of [[ligne(0, 3, 2, 4), ligne(10, 0, 14, 2)], [ligne(-4, -10, -4, 10)]]) {
      const e = essai([ligne(0, 0, 2, 1), ...autres]);
      e.tape('PR');
      e.clic(1.9, 0.95);
      expect(e.depot.faites()).toEqual([]);
      expect(e.journal()).toMatch(/aucun trait à rencontrer/);
    }
  });
});

describe('raccorder, chanfreiner', () => {
  const equerre = [ligne(0, 0, 40, 0), ligne(0, 0, 0, 40)];

  it('au rayon : les deux traits s’arrêtent où l’arc les touche', () => {
    const e = essai(equerre);
    e.tape('RA', 'R', '200');
    e.clic(30, 0);
    e.clic(0, 30);
    const [a, b] = lignes(e.dessin());
    expect([pres(a!.a, 10, 0), pres(a!.b, 40, 0), pres(b!.a, 0, 10), pres(b!.b, 0, 40)]).toEqual([true, true, true, true]);
    expect(e.dernier()).toMatchObject({ kind: 'arc', layer: 'contour' });
    expect((e.dernier() as { r: number }).r).toBeCloseTo(10, 9);
    expect(e.s.reglages().rayon).toBe(200);
    expect(e.depot.faites()).toEqual(['Raccorder']);
  });

  it('au rayon 0 : l’angle se ferme, vif', () => {
    const e = essai([ligne(5, 0, 40, 0), ligne(0, 10, 0, 40)]);
    e.tape('RA', 'R', '0');
    e.clic(30, 0);
    e.clic(0, 30);
    const [a, b] = lignes(e.dessin());
    expect(e.dessin()).toHaveLength(2);
    expect([pres(a!.a, 0, 0), pres(b!.a, 0, 0)]).toEqual([true, true]);
  });

  it('deux côtés voisins d’un contour : il reste d’un seul tenant', () => {
    const e = essai([cadre(0, 0, 40, 20)]);
    e.tape('CHA', 'D', '100x200');
    e.clic(20, 0);
    e.clic(40, 10);
    const c = e.dernier() as Polyligne;
    expect(e.dessin()).toHaveLength(1);
    // Le pan se dessine à la place de l'angle : 5 mm sur le premier côté, 10 sur le second.
    expect(c).toMatchObject({ kind: 'polyligne', fermee: true });
    expect(c.points).toHaveLength(5);
    expect(c.points.some((p) => pres(p, 35, 0)) && c.points.some((p) => pres(p, 40, 10))).toBe(true);
    expect(c.points.some((p) => pres(p, 40, 0))).toBe(false);
  });

  it('tous les angles d’un contour, d’un coup', () => {
    const e = essai([cadre(0, 0, 40, 20)]);
    e.tape('CHA', 'D', '40', 'P');
    e.clic(20, 0);
    expect((e.dernier() as Polyligne).points).toHaveLength(8);
    expect(e.depot.faites()).toEqual(['Chanfreiner 4 angles']);
  });

  it('dit pourquoi elle ne peut pas', () => {
    const e = essai([ligne(0, 0, 40, 0), ligne(0, 10, 40, 10), rond(60, 0, 3), ligne(0, 0, 0, 5)]);
    e.tape('CHA', 'D', '200');
    e.clic(63, 0);
    expect(e.journal()).toMatch(/une ligne ou un contour/);
    e.clic(30, 0);
    e.clic(30, 10);
    expect(e.journal()).toMatch(/parallèles/);
    e.clic(0, 4);
    expect(e.journal()).toMatch(/trop courts/);
    expect(e.depot.faites()).toEqual([]);
  });

  it('deux parallèles se ferment d’un demi-cercle : un trou oblong', () => {
    const e = essai([ligne(0, 0, 40, 0), ligne(0, 10, 40, 10)]);
    e.tape('RA');
    e.clic(30, 0);
    e.clic(30, 10);
    expect(e.dernier()).toMatchObject({ kind: 'arc', c: { x: 40, y: 5 }, r: 5 });
  });

  it('refuse des distances négatives', () => {
    const e = essai(equerre);
    e.tape('CHA', 'D', '-5');
    expect(e.journal()).toMatch(/une distance, « 10 »/);
    expect(e.s.reglages().pan).toEqual([10, 10]);
  });
});

describe('couper, joindre, décomposer', () => {
  it('coupe en un point, ou retire ce qui est entre deux', () => {
    const e = essai([ligne(0, 0, 40, 0), ligne(0, 10, 40, 10)]);
    e.tape('CU');
    e.clic(10, 0);
    e.tape('');
    e.tape('CU');
    e.clic(10, 10);
    e.clic(30, 10);
    const l = lignes(e.dessin());
    expect(l.map((x) => [x.a.x, x.b.x, x.a.y])).toEqual([
      [0, 10, 0],
      [10, 40, 0],
      [0, 10, 10],
      [30, 40, 10],
    ]);
  });

  it('un cercle demande deux points', () => {
    const e = essai([rond(0, 0, 10)]);
    e.tape('CU');
    e.clic(10, 0);
    e.tape('');
    expect(e.journal()).toMatch(/un cercle se coupe en deux points/);
    e.tape('CU');
    e.clic(10, 0);
    e.clic(0, 10);
    expect(e.dernier()).toMatchObject({ kind: 'arc' });
  });

  it('joint des traits bout à bout, et le contour se ferme', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(10, 8, 0, 0), ligne(10, 0, 10, 8), ligne(50, 50, 60, 50)]);
    e.s.lancer('tout');
    e.tape('J');
    expect(e.dessin()).toHaveLength(2);
    const c = e.dessin().find((x) => x.kind === 'polyligne') as Polyligne;
    expect(c).toMatchObject({ fermee: true });
    expect(c.points).toHaveLength(3);
    expect(e.depot.faites()).toEqual(['Joindre 3 traits']);
    // La sélection suit : le contour est choisi, et la ligne qui n'a rien rejoint l'est toujours.
    expect(e.s.selection()).toHaveLength(2);
  });

  it('dit quand rien ne se touche', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(0, 5, 10, 5)]);
    e.s.lancer('tout');
    e.tape('J');
    expect(e.journal()).toMatch(/ne se touchent pas/);
  });

  it('décompose un contour, une cote, un repère en traits simples', () => {
    const e = essai([cadre(0, 0, 40, 20)]);
    e.choisir(0);
    e.tape('X');
    expect(lignes(e.dessin())).toHaveLength(4);
    e.tape('COT', '0,30', '#30,30');
    e.clic(15, 40);
    e.choisir(4);
    e.tape('X');
    expect(e.dessin().some((x) => x.kind === 'cote')).toBe(false);
    expect(e.dessin()).toContainEqual(expect.objectContaining({ kind: 'texte', texte: '600' }));
  });

  it('dit quand il n’y a rien à décomposer', () => {
    const e = essai([ligne(0, 0, 40, 0)]);
    e.choisir(0);
    e.tape('X');
    expect(e.depot.faites()).toEqual([]);
    expect(e.journal()).toMatch(/que des traits simples/);
  });
});

describe('corriger un texte', () => {
  it('part de ce qui est écrit', () => {
    const e = essai([mot(0, 0, 'Platine ep. 15')]);
    e.choisir(0);
    e.tape('ED');
    expect(e.s.lire().demande).toMatchObject({ depart: 'Platine ep. 15', libre: true });
    e.tape('Platine ép. 20');
    expect(e.dernier()).toMatchObject({ texte: 'Platine ép. 20', hauteur: 2.5 });
  });

  it('refuse un texte vide, qui ne se verrait plus', () => {
    const e = essai([mot(0, 0, 'A')]);
    e.tape('ED');
    e.clic(0.5, 1);
    e.tape('');
    expect(e.dernier()).toMatchObject({ texte: 'A' });
    expect(e.journal()).toMatch(/Effacez-le plutôt/);
  });

  it('sur une cote, « <> » est la mesure, et la rend', () => {
    const e = essai();
    e.tape('COT', '0,0', '#30,0');
    e.clic(15, 8);
    const corriger = (texte: string): unknown => {
      e.choisir(0);
      e.tape('ED');
      const { depart } = e.s.lire().demande!;
      e.tape(texte);
      return [depart, (e.dernier() as { texte: string }).texte];
    };
    expect(corriger('<> env.')).toEqual(['<>', '<> env.']);
    expect(corriger('<>')).toEqual(['<> env.', '']);
    expect(corriger('')).toEqual(['<>', '']);
  });

  it('ne prend que ce qui est écrit', () => {
    const e = essai([ligne(0, 0, 40, 0)]);
    e.tape('ED');
    e.clic(20, 0);
    expect(e.journal()).toMatch(/cliquez un texte, un repère ou une cote/);
  });
});

describe('ce qu’un trait généré devient', () => {
  it('ses deux morceaux gardent son origine : on peut le rendre d’un coup', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(3, -5, 3, 5), ligne(7, -5, 7, 5)]);
    e.tape('AJ');
    e.clic(5, 0);
    e.tape('');
    const r = e.depot.retouches('essai')!;
    expect(r.ajouts).toHaveLength(2);
    expect(r.ajouts.every((a) => a.origine === r.masques[0])).toBe(true);
    e.choisir(0);
    e.tape('RG');
    expect(e.dessin()).toHaveLength(3);
    expect(e.dessin()[0]).toMatchObject({ a: pt(0, 0), b: pt(10, 0) });
    expect(e.depot.retouches('essai')).toMatchObject({ ajouts: [], masques: [] });
  });
});
