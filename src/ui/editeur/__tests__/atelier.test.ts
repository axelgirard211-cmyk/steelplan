import { describe, expect, it } from 'vitest';
import { FORMATS } from '../../../core/drawing/layout';
import { pt, type DrawEntity } from '../../../core/drawing/scene';
import { RegardSurLaFeuille } from '../../../render2d/regard';
import type { Touches } from '../../dao/souris';
import { Atelier } from '../atelier';
import type { Visee2d } from '../commandes/index';
import { cadre, essai, ligne, mot, pres, rond, type Essai } from './essai';

interface Main extends Essai {
  readonly a: Atelier;
  readonly regard: RegardSurLaFeuille;
  /** Ce que l'écran a appris : la forme du pointeur, la visée, les menus ouverts. */
  readonly ecran: { curseur: string; visee: Visee2d | null; menus: number };
  /** Un point du papier, en pixels ; décalé de tant. */
  readonly px: (x: number, y: number, dx?: number, dy?: number) => [number, number];
  readonly clique: (x: number, y: number, t?: Partial<Touches>) => void;
  readonly survole: (x: number, y: number, t?: Partial<Touches>) => void;
  /** Appuie, tire et lâche ; faux s'il n'y avait rien à tirer. */
  readonly tire: (de: readonly [number, number], a: readonly [number, number], t?: Partial<Touches>) => boolean;
}

const T = (t: Partial<Touches> = {}): Touches => ({ maj: false, ctrl: false, doigt: false, ...t });

/** Une feuille sous une vraie main : tout passe par des pixels. */
function main(entites: readonly DrawEntity[]): Main {
  const e = essai(entites);
  const regard = new RegardSurLaFeuille();
  regard.poser(FORMATS.A3);
  regard.mesurer(1680, 1188);
  const ecran: Main['ecran'] = { curseur: '', visee: null, menus: 0 };
  const a = new Atelier(
    { regard, occupee: false, redessiner: () => undefined },
    e.s,
    { surVisee: (v) => (ecran.visee = v), surMenu: () => (ecran.menus += 1), surCurseur: (f) => (ecran.curseur = f) },
    (f) => {
      f();
      return 0;
    },
  );
  const px: Main['px'] = (x, y, dx = 0, dy = 0) => {
    const q = regard.aLEcran(pt(x, y));
    return [q.x + dx, q.y + dy];
  };
  return {
    ...e,
    a,
    regard,
    ecran,
    px,
    clique: (x, y, t) => a.clic(...px(x, y), T(t)),
    survole: (x, y, t) => a.survol(...px(x, y), T(t)),
    tire: (de, vers, t) => {
      const g = a.prend(...px(...de), T(t));
      if (!g) return false;
      g.suivre(...px((de[0] + vers[0]) / 2, (de[1] + vers[1]) / 2), T(t));
      g.suivre(...px(...vers), T(t));
      g.lacher(...px(...vers), T(t));
      return true;
    },
  };
}

describe('désigner sur la planche', () => {
  const DESSIN = [ligne(10, 10, 50, 10), rond(100, 100, 10), mot(200, 200, 'P12')];

  it('un clic choisit, un autre ajoute, Maj retire, le vide lâche tout', () => {
    const e = main(DESSIN);
    const [trait, cercle] = e.planche().objets.map((x) => x.cle);
    e.clique(30, 10);
    expect(e.s.selection()).toEqual([trait]);
    e.clique(110, 100);
    expect(e.s.selection()).toEqual([trait, cercle]);
    e.clique(30, 10, { maj: true });
    expect(e.s.selection()).toEqual([cercle]);
    e.clique(300, 50);
    expect(e.s.selection()).toEqual([]);
  });

  it('au doigt, toucher deux fois rend l’objet, et rien ne survole', () => {
    const e = main(DESSIN);
    e.clique(20, 10, { doigt: true });
    expect(e.s.selection()).toHaveLength(1);
    expect(e.a.dessin.survoles).toEqual([]);
    e.clique(20, 10, { doigt: true });
    expect(e.s.selection()).toEqual([]);
  });

  it('dit ce qui est sous le pointeur, et le montre', () => {
    const e = main(DESSIN);
    e.survole(30, 10);
    expect(e.ecran.curseur).toBe('pointer');
    expect(e.ecran.visee?.sous?.source).toEqual(DESSIN[0]);
    expect(e.a.dessin.survoles).toEqual([DESSIN[0]]);
    e.survole(300, 50);
    expect(e.ecran.curseur).toBe('default');
    e.a.sortie();
    expect(e.ecran.visee).toBeNull();
    expect(e.a.dessin.survoles).toEqual([]);
  });

  it('une fenêtre vers la droite contient, vers la gauche elle capture', () => {
    const e = main([ligne(10, 10, 50, 10), ligne(20, 5, 20, 80)]);
    expect(e.tire([5, 2], [60, 30])).toBe(true);
    expect(e.s.selection()).toHaveLength(1);
    e.s.choisir([]);
    e.tire([60, 30], [5, 2]);
    expect(e.s.selection()).toHaveLength(2);
    e.tire([60, 60], [15, 40], { maj: true });
    expect(e.s.selection()).toHaveLength(1);
  });

  it('un clic droit choisit ce qu’il montre et ouvre le menu ; dans une commande, il valide', () => {
    const e = main(DESSIN);
    e.a.clicDroit(...e.px(30, 10));
    expect(e.s.selection()).toHaveLength(1);
    expect(e.ecran.menus).toBe(1);
    e.s.lancer('ligne');
    e.a.clicDroit(...e.px(30, 60));
    expect(e.s.lire().commande).toBeNull();
    expect(e.ecran.menus).toBe(1);
  });

  it('un double-clic sur un texte le corrige ; ailleurs, il ne fait rien', () => {
    const e = main(DESSIN);
    e.a.doubleClic(...e.px(30, 10));
    expect(e.s.lire().commande).toBeNull();
    e.a.doubleClic(...e.px(202, 201));
    expect(e.s.lire().demande).toMatchObject({ depart: 'P12', libre: true });
    e.tape('P14');
    expect(e.dessin()[2]).toMatchObject({ texte: 'P14' });
  });

  it('un double-clic corrige même là où le premier clic a fait paraître une poignée', () => {
    const e = main(DESSIN);
    const ici = e.px(200, 200, 3, -3);
    e.a.clic(...ici, T());
    expect(e.a.dessin.poigneeSurvolee ?? e.a.dessin.poignees[0]).toBeDefined();
    expect(e.a.doubleClic(...ici)).toBe(true);
    expect(e.s.lire().commande).toBe('Corriger un texte');
    // Dans une commande, deux clics rapprochés sont deux points.
    expect(e.a.doubleClic(...ici)).toBe(false);
  });
});

describe('pointer sur la planche', () => {
  it('le pointeur se prend au bout d’un trait, et la vue montre où', () => {
    const e = main([ligne(10, 10, 50, 10)]);
    e.s.lancer('ligne');
    expect(e.ecran.curseur).toBe('crosshair');
    e.a.survol(...e.px(50, 10, 6, -5), T());
    expect(e.a.dessin.visee?.v).toMatchObject({ p: pt(50, 10), nature: 'extremite' });
    e.a.clic(...e.px(50, 10, 6, -5), T());
    e.survole(50, 60);
    expect(e.a.dessin.base).toEqual(pt(50, 10));
    expect(e.a.dessin.fantome.traces).toHaveLength(1);
    expect(e.a.dessin.texte).toMatch(/^1\s000 mm, 90°$/);
  });

  it('appuyer, tirer, lâcher trace d’un seul geste', () => {
    const e = main([]);
    e.s.lancer('ligne');
    e.tire([20, 20], [80, 90]);
    e.s.echapper();
    expect(e.dernier()).toMatchObject({ kind: 'ligne' });
    expect(e.dessin()).toHaveLength(1);
  });

  it('un point posé d’une main qui tremble ne trace rien', () => {
    const e = main([]);
    e.s.lancer('ligne');
    const g = e.a.prend(...e.px(20, 20), T());
    g?.suivre(...e.px(20, 20, 6, 3), T());
    g?.lacher(...e.px(20, 20, 6, 3), T());
    expect(e.dessin()).toHaveLength(0);
    expect(e.s.lire().demande?.base).toBeDefined();
  });

  it('Maj tient la direction en cours, une flèche la tient jusqu’à ce qu’on la rende', () => {
    const e = main([]);
    e.s.lancer('ligne');
    e.clique(100, 100);
    e.survole(180, 100.5);
    expect(e.a.dessin.visee?.v.suivi?.nom).toBe('horizontale');
    e.survole(180, 130, { maj: true });
    expect(e.a.dessin.visee?.v.p).toEqual(pt(180, 100));
    e.survole(180, 130);
    expect(e.a.dessin.visee?.v.suivi).toBeNull();
    expect(e.a.tenir('y')).toBe(true);
    expect(e.a.dessin.visee?.v.p.x).toBeCloseTo(100, 9);
    e.survole(230, 160);
    expect(e.a.dessin.visee?.v.p.x).toBeCloseTo(100, 9);
    e.a.tenir('y');
    expect(e.a.dessin.visee?.v.p.x).toBeCloseTo(230, 9);
  });

  it('sans point de départ, une flèche ne tient rien', () => {
    const e = main([]);
    expect(e.a.tenir('x')).toBe(false);
    e.s.lancer('ligne');
    expect(e.a.tenir('x')).toBe(false);
  });

  it('ce qui se tape se lit près du pointeur, et un texte s’écrit déjà à sa place', () => {
    const e = main([]);
    e.s.lancer('ligne');
    e.clique(100, 100);
    e.survole(150, 120);
    e.a.ecrire('120');
    expect(e.a.dessin.frappe).toBe('120');
    e.s.echapper();
    e.a.ecrire('');
    e.s.lancer('texte');
    e.clique(100, 100);
    e.a.ecrire('Voir coupe');
    expect(e.a.dessin.frappe).toBe('');
    expect(e.a.dessin.fantome.traces).toMatchObject([{ kind: 'texte', texte: 'Voir coupe|' }]);
  });

  it('un objet que l’on désigne s’allume, et ce qui serait ajusté s’efface à demi', () => {
    const e = main([ligne(10, 50, 90, 50), ligne(50, 10, 50, 90)]);
    e.s.lancer('ajuster2d');
    e.survole(80, 50);
    expect(e.a.dessin.survoles).toHaveLength(1);
    expect(e.a.dessin.retires).toHaveLength(1);
    e.clique(80, 50);
    e.s.echapper();
    expect(e.dessin()[0]).toMatchObject({ a: pt(10, 50), b: pt(50, 50) });
  });
});

describe('poignées d’une planche', () => {
  it('se montrent sur ce qui est choisi, s’allument, et se tirent', () => {
    const e = main([ligne(10, 10, 50, 10)]);
    e.clique(20, 10);
    expect(e.a.dessin.poignees).toHaveLength(3);
    e.survole(50, 10);
    expect(e.ecran.curseur).toBe('move');
    expect(e.a.dessin.poigneeSurvolee?.p).toEqual(pt(50, 10));
    expect(e.tire([50, 10], [50, 60])).toBe(true);
    expect(e.dessin()).toEqual([ligne(10, 10, 50, 60)]);
    // L'objet garde ses poignées : on peut le tirer encore.
    expect(e.a.dessin.poignees).toHaveLength(3);
  });

  it('s’attrapent aussi d’un clic, et se posent d’un autre', () => {
    const e = main([ligne(10, 10, 50, 10)]);
    e.clique(20, 10);
    e.clique(10, 10);
    expect(e.a.dessin.poigneesPrises).toHaveLength(1);
    expect(e.a.dessin.poignees).toEqual([]);
    e.survole(10, 80);
    expect(e.a.dessin.retires).toHaveLength(1);
    e.clique(10, 80);
    expect(e.dessin()).toEqual([ligne(10, 80, 50, 10)]);
  });

  it('les petits côtés d’un arrondi n’ont les leurs qu’en s’approchant', () => {
    const arrondi = Array.from({ length: 11 }, (_, i) => pt(100 + 5 * Math.sin((i * Math.PI) / 20), 100 - 5 + 5 * Math.cos((i * Math.PI) / 20)));
    const e = main([{ kind: 'polyligne', points: [pt(50, 100), ...arrondi, pt(105, 50)], fermee: false, layer: 'contour' }]);
    e.choisir(0);
    const sousLaMain = (p: { x: number; y: number }): boolean => {
      e.a.survol(...e.px(p.x, p.y), T());
      return e.a.dessin.poigneeSurvolee !== null;
    };
    const milieu = arrondi[5] ?? pt(0, 0);
    expect(sousLaMain(pt(50, 100))).toBe(true);
    expect(sousLaMain(milieu)).toBe(false);
    e.regard.cadrer({ min: pt(98, 92), max: pt(108, 102) });
    expect(sousLaMain(milieu)).toBe(true);
  });

  it('un geste abandonné ne change rien', () => {
    const e = main([ligne(10, 10, 50, 10)]);
    e.clique(20, 10);
    const g = e.a.prend(...e.px(50, 10), T());
    g?.suivre(...e.px(80, 80), T());
    g?.abandonner();
    expect(e.depot.faites()).toEqual([]);
    expect(e.s.lire().commande).toBeNull();
  });
});

describe('ce que l’on mène à la main', () => {
  it('un déplacement montre les objets à leur arrivée', () => {
    const e = main([cadre(10, 10, 50, 40)]);
    e.clique(10, 20);
    e.s.lancer('deplacer');
    e.clique(10, 10);
    e.survole(110, 10);
    const [mene] = e.a.dessin.fantome.traces as [Extract<DrawEntity, { kind: 'polyligne' }>];
    expect([[110, 10], [150, 10], [150, 40], [110, 40]].every(([x, y], k) => pres(mene.points[k], x as number, y as number))).toBe(true);
  });

  it('trop d’objets se mènent par leur boîte', () => {
    const e = main(Array.from({ length: 5200 }, (_, k) => ligne(10 + (k % 100), 10 + Math.floor(k / 100), 10.5 + (k % 100), 10 + Math.floor(k / 100))));
    e.s.lancer('tout');
    e.s.lancer('deplacer');
    e.clique(10, 10);
    e.survole(60, 10);
    expect(e.a.dessin.fantome.traces).toHaveLength(0);
    expect(e.a.dessin.fantome.boites).toHaveLength(1);
  });

  it('un aperçu impossible ne casse rien', () => {
    const e = main([rond(100, 100, 10)]);
    e.clique(110, 100);
    e.s.lancer('rotation');
    e.clique(100, 100);
    expect(() => e.survole(100, 100)).not.toThrow();
  });
});
