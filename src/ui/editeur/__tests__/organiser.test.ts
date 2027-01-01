import { describe, expect, it } from 'vitest';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { pt, type DrawEntity } from '../../../core/drawing/scene';
import { cadre, essai, feuille, ligne, mot, rond, type Essai } from './essai';

const choisis = (e: Essai): (EntiteDessin | undefined)[] => e.s.selection().map((cle) => e.planche().objet(cle)?.source);

describe('effacer, remettre d’origine', () => {
  it('efface d’un coup ce qui est choisi, ou demande quoi', () => {
    const e = essai([ligne(0, 0, 10, 0), ligne(0, 5, 10, 5), rond(50, 50, 5)]);
    e.choisir(0, 1);
    e.tape('E');
    expect(e.dessin()).toHaveLength(1);
    expect(e.s.selection()).toEqual([]);
    e.tape('E');
    e.clic(55, 50);
    e.tape('');
    expect(e.dessin()).toHaveLength(0);
    expect(e.depot.faites()).toEqual(['Effacer 2 objets', 'Effacer 1 objet']);
  });

  it('remet un objet déplacé où la planche le dessinait, et le garde choisi', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    e.tape('D', '@200,0', 'RG');
    expect(choisis(e)).toEqual([ligne(0, 0, 10, 0)]);
    expect(e.depot.faites()).toEqual(['Déplacer 1 objet', 'Remettre d’origine 1 objet']);
  });

  it('dit que ce que l’on a tracé soi-même s’efface', () => {
    const e = essai();
    e.tape('L', '0,0', '@200,0', '');
    e.choisir(0);
    e.tape('RG');
    expect(e.dessin()).toHaveLength(1);
    expect(e.journal()).toMatch(/s’effacent/);
  });
});

describe('choisir', () => {
  const dessin = [ligne(0, 0, 10, 0), ligne(0, 5, 10, 5), ligne(0, 9, 10, 9, 'axe'), rond(50, 50, 5), mot(0, 20, 'P1'), mot(0, 30, 'P12'), mot(0, 40, 'P 1')];

  it('les semblables : même genre, même calque', () => {
    const e = essai(dessin);
    e.choisir(0);
    e.tape('SEM');
    expect(choisis(e)).toHaveLength(2);
    expect(e.journal()).toMatch(/2 objets semblables/);
  });

  it('un repère : le mot entier d’abord, sinon ce qui le contient', () => {
    const e = essai(dessin);
    e.tape('RECH', 'p1');
    // « P 1 » est le même repère, écrit autrement ; « P12 » en est un autre.
    expect(choisis(e).map((x) => (x as { texte: string }).texte)).toEqual(['P1', 'P 1']);
    expect(e.vue.appels).toHaveLength(1);
    e.tape('RECH', '12');
    expect(choisis(e)).toMatchObject([{ texte: 'P12' }]);
    e.tape('RECH', 'zz');
    expect(e.journal()).toMatch(/n’est pas écrit sur cette planche/);
    expect(choisis(e)).toMatchObject([{ texte: 'P12' }]);
  });

  it('tout, puis la sélection d’avant', () => {
    const e = essai(dessin);
    e.choisir(0);
    e.tape('TOUT');
    expect(e.s.selection()).toHaveLength(7);
    e.s.choisir([]);
    e.tape('P');
    expect(e.s.selection()).toHaveLength(7);
  });

  it('tout le dessin, sans le cadre ni le cartouche de la feuille', () => {
    const e = essai([cadre(20, 10, 410, 287, 'cadre'), mot(300, 20, 'Coupe A', 'cartouche'), ligne(50, 100, 150, 100), mot(55, 140, 'TR1')]);
    // Ce que l'on trace soi-même sur le calque du cartouche est du dessin.
    e.s.regler({ calque: 'cartouche' });
    e.tape('LIGNE', '#200,200', '@100,0', '', 'TOUT');
    expect(e.s.selection()).toHaveLength(3);
    expect(e.journal()).toMatch(/3 objets choisis, sans compter le cadre ni le cartouche/);
    e.s.choisir([]);
    e.tape('E', 'TOUT', '');
    expect(e.dessin().map((x) => x.layer)).toEqual(['cadre', 'cartouche']);
    e.tape('TOUT');
    expect(e.s.selection()).toEqual([]);
    expect(e.journal()).toMatch(/Rien n’est dessiné ici, sans compter le cadre ni le cartouche/);
    // Un clic, une fenêtre les prennent encore.
    e.fenetre(420, 297, 0, 0);
    expect(e.s.selection()).toHaveLength(2);
  });

  it('une fenêtre vers la droite contient, vers la gauche touche', () => {
    const e = essai(dessin);
    e.fenetre(-1, -1, 9, 7);
    expect(e.s.selection()).toEqual([]);
    e.fenetre(9, 7, -1, -1);
    expect(e.s.selection()).toHaveLength(2);
    e.fenetre(40, 40, 60, 60);
    expect(e.s.selection()).toHaveLength(3);
  });

  it('un clic ajoute, Maj retire, le vide lâche tout', () => {
    const e = essai(dessin);
    e.clic(5, 0);
    e.clic(5, 5);
    expect(e.s.selection()).toHaveLength(2);
    e.s.cliquer(e.vise(5, 0), 'retirer');
    expect(choisis(e)).toMatchObject([{ a: { y: 5 } }]);
    e.s.cliquer(e.vise(100, 100), 'retirer');
    expect(e.s.selection()).toHaveLength(1);
    e.clic(100, 100);
    expect(e.s.selection()).toEqual([]);
  });
});

describe('copier les propriétés', () => {
  it('le calque passe d’un objet à l’autre, pas la forme', () => {
    const e = essai([ligne(0, 9, 10, 9, 'axe'), ligne(0, 0, 10, 0), rond(50, 50, 5)]);
    e.tape('CPROP');
    e.clic(5, 9);
    e.clic(5, 0);
    e.clic(55, 50);
    e.tape('');
    expect(e.dessin()).toMatchObject([{ layer: 'axe' }, { kind: 'ligne', layer: 'axe', a: { x: 0, y: 0 } }, { kind: 'cercle', layer: 'axe', r: 5 }]);
  });

  it('un clic sur un objet choisi les change tous', () => {
    const e = essai([ligne(0, 9, 10, 9, 'axe'), ligne(0, 0, 10, 0), ligne(0, 5, 10, 5)]);
    e.choisir(1, 2);
    e.tape('CPROP');
    e.clic(5, 9);
    e.clic(5, 0);
    expect(e.dessin().every((x) => x.layer === 'axe')).toBe(true);
  });
});

describe('mesurer', () => {
  it('une distance, réelle et sur le papier', () => {
    const e = essai();
    e.tape('DI', '0,0', '#30,40');
    expect(e.journal()).toMatch(/Distance 1\s000 mm — ΔX 600, ΔY 800, angle 53,1°, 50 mm sur le papier/);
  });

  it('l’aire d’un contour choisi, trous déduits', () => {
    const e = essai([cadre(0, 0, 50, 25), rond(25, 12.5, 5)]);
    e.choisir(0, 1);
    e.tape('AA');
    // 1 000 × 500 mm, moins un trou de rayon 100 : 0,5 − 0,0314 m².
    expect(e.journal()).toMatch(/Aire 0,46[89] m²/);
    expect(e.journal()).toMatch(/un trou déduit/);
  });

  it('l’aire de sommets donnés', () => {
    const e = essai();
    e.tape('AA', '0,0', '@100,0', '@0,100', '@-100,0', '');
    expect(e.journal()).toMatch(/Aire 100,0 cm², périmètre 400 mm\./);
  });

  it('dit quand rien n’est enfermé', () => {
    const e = essai([ligne(0, 0, 10, 0)]);
    e.choisir(0);
    e.tape('AA');
    expect(e.journal()).toMatch(/n’enferment aucune surface/);
  });
});

describe('copier d’une planche à l’autre', () => {
  const fond: DrawEntity = { kind: 'remplissage', contour: [pt(8, 8), pt(26, 8), pt(26, 14), pt(8, 14)], trous: [], gris: 1, layer: 'reperage' };
  const deux = (): Essai => {
    const e = essai(feuille([cadre(0, 0, 40, 20), fond, mot(10, 10, 'P12', 'reperage')], 10, 'detail'));
    e.tape('COT', '0,0', '#40,0');
    e.clic(20, -8);
    e.s.lancer('tout');
    e.s.copierAuPressePapiers();
    return e;
  };

  it('garde les dimensions réelles, et des écritures lisibles', () => {
    const e = deux();
    expect(e.journal()).toMatch(/3 objets copiés/);
    e.s.ouvrir(feuille([], 20, 'ensemble'));
    expect(e.s.selection()).toEqual([]);
    e.tape('COLLER');
    e.clic(100, 100);
    const [c, t, k] = e.dessin();
    // 400 × 200 mm : 40 × 20 au 1:10, 20 × 10 au 1:20.
    expect(c).toMatchObject({ points: [pt(100, 100), pt(120, 100), pt(120, 110), pt(100, 110)] });
    expect(t).toMatchObject({ texte: 'P12', at: { x: 105, y: 105 }, hauteur: 2.5 });
    // La cote dit toujours 400, et sa ligne reste à 8 mm.
    expect(k).toMatchObject({ kind: 'cote', a: { x: 100, y: 100 }, b: { x: 120, y: 100 }, decalage: -8 });
    // Le fond du repère, lui, garde ses marges autour du texte.
    const blanc = e.planche().affichee.scene.entities.find((x) => x.kind === 'remplissage') as Extract<DrawEntity, { kind: 'remplissage' }>;
    expect(Math.min(...blanc.contour.map((p) => p.x))).toBeCloseTo(103, 9);
    expect(Math.min(...blanc.contour.map((p) => p.y))).toBeCloseTo(103, 9);
    expect(e.s.selection()).toHaveLength(3);
  });

  it('ou la taille qu’il avait sur le papier', () => {
    const e = deux();
    e.s.ouvrir(feuille([], 20, 'ensemble'));
    e.tape('COLLER', 'P');
    e.clic(100, 100);
    expect(e.dessin()[0]).toMatchObject({ points: [pt(100, 100), pt(140, 100), pt(140, 120), pt(100, 120)] });
  });

  it('dit quand rien n’a été copié', () => {
    const e = essai();
    e.tape('COLLER');
    expect(e.journal()).toMatch(/rien n’a été copié/);
  });
});

describe('zoom', () => {
  it('sur une fenêtre, la feuille, ou la sélection', () => {
    const e = essai([ligne(10, 10, 30, 20)]);
    e.tape('Z');
    e.fenetre(0, 0, 50, 40);
    e.tape('Z', 'T');
    e.choisir(0);
    e.tape('Z', '');
    expect(e.vue.appels).toEqual([{ min: pt(0, 0), max: pt(50, 40) }, null, { min: pt(10, 10), max: pt(30, 20) }]);
  });
});
