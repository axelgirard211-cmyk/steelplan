import { describe, expect, it } from 'vitest';
import { LONGUEUR_DE_LA_BARRE as L, plancheAVues } from '../../../core/drawing/__tests__/plancheAVues';
import { transformer, translation } from '../../../core/drawing/geometrie2d';
import { longueurDe } from '../../../core/drawing/mesures2d';
import type { Ligne } from '../../../core/drawing/regle';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import { DrawScene, pt, type Saut } from '../../../core/drawing/scene';
import type { Sheet } from '../../../core/drawing/sheet';
import type { Objet } from '../planche';
import { coteLue as cote, essai, feuille, type Essai } from './essai';

/**
 * CE QU'UN GESTE NE CHANGE PAS. Ce que l'on mène ou copie garde ses dimensions en vrai, et ses
 * écarts ; ce que l'on n'a pas touché aussi. ⚠ Des vues à des échelles différentes finissent par
 * se recouvrir, et l'endroit ne dit plus laquelle compte : le trait où l'on prend la cote le dit.
 *
 * Sur la planche d'essai, la platine au 1:10 va de (120 ; 0) à (160 ; 60), son trou en (130 ; 10) ;
 * la barre de (0 ; 120) à (160 ; 130), et saute 3 000 mm entre 70 et 76.
 */
const PLATINE = [1, 2] as const;
const BARRE = [3, 4] as const;

/** Une barre au 1:20 percée de quatre trous, dont la vue saute 3 000 mm entre le deuxième et le troisième, et d'autres au besoin. */
const PERCEE = [0, 1, 2, 3, 4] as const;
function barrePercee(sauts: readonly Saut[] = [], x0 = 0): Sheet {
  const s = new DrawScene();
  s.rectangle(pt(x0, 120), pt(x0 + 160, 130));
  for (const x of [20, 64, 84, 140]) s.trou(pt(x0 + x, 125), 1.1, 0.5);
  s.vue(0, { echelle: 20, sauts: [{ x0: x0 + 70, x1: x0 + 76, reel: 3000 }, ...sauts] });
  return { ...feuille([]), id: 'percee', scene: s };
}
/** Ces objets d'une planche, collés au même endroit sur une feuille blanche. */
function collee(s: Sheet, rangs: readonly number[], echelle = 20): Essai {
  const e = essai(s);
  e.choisir(...rangs);
  e.s.copierAuPressePapiers();
  e.s.ouvrir(feuille([], echelle, 'ailleurs'));
  e.tape('COLLER', 'M');
  return e;
}

/** Longueur réelle de l'objet de ce rang. */
const enVrai = (e: Essai, k: number): number | null => longueurDe(e.planche().regle.enVrai(e.dessin()[k] as Ligne));

describe('ce que l’on n’a pas touché', () => {
  it('se mesure encore, sous une barre que l’on copie par-dessus', () => {
    const e = essai(plancheAVues());
    e.tape('L', '#10,20', '#90,20', '');
    const avant = (): number[] => [cote(e, 10, 20, 90, 20), cote(e, 120, 60, 160, 60), cote(e, 130, 10, 160, 10)];
    expect(avant()).toEqual([1600, 400, 300]);
    e.choisir(...BARRE);
    // Sur l'élévation, puis en travers de la platine et de son trou.
    e.tape('CO', '#0,120', '#-20,15', '#60,5', '');
    expect(avant()).toEqual([1600, 400, 300]);
    expect(cote(e, -20, 15, 140, 15)).toBe(L);
    expect(cote(e, 60, 5, 220, 5)).toBe(L);
  });

  it('se mesure encore, quand la vue où on l’avait dessiné s’en va', () => {
    const e = collee(plancheAVues(), BARRE);
    e.tape('L', '#40,125', '#100,125', '');
    expect(cote(e, 40, 125, 100, 125)).toBe(4080);
    e.choisir(0, 1);
    e.tape('D', '#0,120', '#50,220');
    expect(cote(e, 40, 125, 100, 125)).toBe(4080);
    expect(cote(e, 50, 220, 210, 220)).toBe(L);
  });

  it('et de là à ce qui n’était pas à cette vue, avec tout ce qu’elle sautait entre les deux', () => {
    // Deux coupures : le trait resté n'en traverse qu'une.
    const e = essai(barrePercee([{ x0: 100, x1: 106, reel: 2000 }]));
    e.choisir(...PERCEE);
    e.s.copierAuPressePapiers();
    e.s.ouvrir(feuille([], 20, 'ailleurs'));
    e.tape('C', '#150,125', '1', 'COLLER', 'M', 'L', '#50,125', '#90,125', '');
    expect(cote(e, 50, 125, 150, 125)).toBe((100 - 12) * 20 + 5000);
    e.choisir(1, 2, 3, 4, 5);
    e.tape('D', '#0,120', '#50,220');
    expect(cote(e, 50, 125, 150, 125)).toBe((100 - 12) * 20 + 5000);
  });

  it('et de là à la marge, sous un cadre de feuille que l’on copie avec la barre', () => {
    const s = plancheAVues();
    s.scene.polyligne([pt(-20, 270), pt(390, 270), pt(390, -20), pt(-20, -20)], true, 'cadre');
    const e = essai(s);
    e.tape('L', '#200,120', '#200,140', '');
    expect(cote(e, 160, 120, 200, 120)).toBe(40 * 20);
    // La copie de la barre saute ses 3 000 mm entre 170 et 176, et son cadre entoure toute la feuille.
    e.choisir(...BARRE, 5);
    e.tape('CO', '#0,0', '#100,-90', '');
    expect(cote(e, 160, 120, 200, 120)).toBe(40 * 20);
    // L'élévation vient plus près du trait que ne l'est la barre : c'est à elle, désormais, qu'il se mesure.
    e.choisir(0);
    e.tape('D', '#0,0', '#210,100');
    expect(cote(e, 160, 120, 200, 120)).toBe(40 * 20);
  });

  it('se mesure encore, d’une vue emmenée à moitié, quoi que l’on copie ensuite', () => {
    // Ce qui est parti et ce qui est resté tiennent la même place, à la poussière d'un calcul près.
    for (const dx of [-15, -14.7, -15.1, -17.45]) {
      const e = essai(barrePercee([], 0.3));
      e.choisir(0, 1, 2, 3);
      e.tape('D', '#0,0', `#${dx},0`);
      const deTrouATrou = (): number => cote(e, 64.3 + dx, 125, 84.3 + dx, 125);
      expect(deTrouATrou(), `menée de ${dx}`).toBe((20 - 6) * 20 + 3000);
      e.choisir(0, 1, 2, 3);
      e.tape('CO', '#0,0', '#0,60', '');
      expect(deTrouATrou(), `menée de ${dx}, puis copiée`).toBe((20 - 6) * 20 + 3000);
    }
  });

  it('garde ses écarts, quand on efface ce qui l’entourait', () => {
    const e = collee(barrePercee(), PERCEE);
    expect(cote(e, 64, 125, 84, 125)).toBe(3280);
    e.choisir(0);
    e.tape('E');
    expect(cote(e, 64, 125, 84, 125)).toBe(3280);
    expect(cote(e, 20, 125, 140, 125)).toBe(5280);
  });
});

describe('ce que l’on mène ou copie', () => {
  it('garde ses écarts, de part et d’autre de ce que saute sa vue', () => {
    for (const rangs of [PERCEE, [2, 3]]) {
      const e = collee(barrePercee(), rangs);
      expect(cote(e, 64, 125, 84, 125), `${rangs}`).toBe(3280);
      const f = essai(barrePercee());
      f.choisir(...rangs);
      f.tape('D', '#0,0', '#30,-60');
      expect(cote(f, 94, 65, 114, 65), `${rangs}`).toBe(3280);
    }
  });

  it('et ne s’allonge pas de ce qu’elle saute, posé en travers', () => {
    const e = essai(barrePercee());
    expect(cote(e, 20, 125, 64, 125)).toBe(880);
    e.choisir(1, 2);
    e.tape('D', '#20,125', '#50,127');
    expect(cote(e, 50, 127, 94, 127)).toBe(880);
    // Une platine posée à cheval garde ses quatre cents de large.
    const f = essai(plancheAVues());
    f.choisir(...PLATINE);
    f.tape('CO', '#120,0', '#50,105', '');
    expect(cote(f, 50, 105, 90, 105)).toBe(400);
    expect(cote(f, 50, 165, 90, 165)).toBe(400);
  });

  it('garde sa longueur, même parti sans le reste de sa vue', () => {
    const e = essai(plancheAVues());
    e.choisir(3);
    e.tape('D', '#0,120', '#0,200');
    expect(cote(e, 0, 200, 160, 200)).toBe(L);
    // De même sur une feuille où la vue avait déjà été emportée.
    const f = collee(barrePercee(), PERCEE);
    f.choisir(0, 1);
    f.tape('CO', '#0,120', '#0,200', '');
    expect(cote(f, 0, 200, 160, 200)).toBe(L);
    expect(cote(f, 20, 205, 160, 205)).toBe(L - 400);
    expect(cote(f, 0, 120, 160, 120)).toBe(L);
  });

  it('garde jusqu’au bout de barre qui finit dans ce que la vue saute', () => {
    const e = collee(barrePercee(), PERCEE);
    // Trois centièmes de papier dans la coupure : quinze millimètres en vrai.
    e.tape('L', '#0,122', '@1415,0', '');
    e.choisir(5);
    e.tape('D', '#0,122', '#40,222');
    expect(enVrai(e, 5)).toBeCloseTo(1415, 6);
  });

  it('garde sa longueur, même mené d’un côté quand les autres vont de l’autre', () => {
    const s = barrePercee();
    for (const y of [122, 128]) s.scene.ligne(pt(0, y), pt(160, y), 'axe');
    s.scene.vue(0, { echelle: 20, sauts: [{ x0: 70, x1: 76, reel: 3000 }] });
    const e = collee(s, [...PERCEE, 5, 6]);
    const [a, b] = [5, 6].map((k) => e.planche().objets[k] as Objet) as [Objet, Objet];
    // Plus rien n'est sauté là où ils vont.
    e.s.ecrire('Poser', [{ cle: a.cle, par: [transformer(a.source, translation(100, 50))] }, { cle: b.cle, par: [transformer(b.source, translation(-100, 90))] }]);
    expect(enVrai(e, 5)).toBeCloseTo(L, 6);
    expect(enVrai(e, 6)).toBeCloseTo(L, 6);
  });

  it('se mesure au centre d’un trou comme sur son bord, où qu’on l’ait mis', () => {
    const e = essai(plancheAVues());
    e.choisir(...PLATINE);
    e.tape('D', '#120,0', '#20,20');
    expect(cote(e, 30, 30, 60, 30)).toBe(300);
    expect(cote(e, 20, 80, 60, 80)).toBe(400);
  });

  it('ne prête pas son échelle au trait qui passe dessous', () => {
    const e = essai(plancheAVues());
    e.tape('L', '#0,50', '#100,50', '');
    e.choisir(...PLATINE);
    e.tape('D', '#120,0', '#20,20');
    // Deux points de la ligne au 1:20, dans la platine au 1:10 ; puis deux points de la platine.
    expect(cote(e, 25, 50, 55, 50)).toBe(600);
    expect(cote(e, 30, 30, 45, 75)).toBeCloseTo(Math.hypot(150, 450), 0);
  });

  it('ni ne laisse la sienne à ce qu’il recouvrait, une fois effacé', () => {
    const e = essai(plancheAVues());
    e.choisir(0);
    e.tape('E');
    e.choisir(0, 1);
    e.tape('D', '#120,0', '#30,-20');
    // Là où passait le bas de l'élévation, il n'y a plus que la platine.
    expect(cote(e, 40, 0, 60, 0)).toBe(200);
  });
});

describe('agrandi', () => {
  it('une copie deux fois plus petite est deux fois plus courte ; l’original, lui, garde sa longueur', () => {
    const e = collee(plancheAVues(), BARRE);
    e.choisir(0, 1);
    e.tape('EC', '#0,0', 'C', '0.5');
    expect(cote(e, 0, 60, 80, 60)).toBe(L / 2);
    expect(cote(e, 0, 120, 160, 120)).toBe(L);
    e.choisir(0, 1);
    e.tape('EC', '#0,0', '0.75');
    expect(cote(e, 0, 90, 120, 90)).toBe(L);
  });

  it('une copie réduite seule garde la longueur de sa barre, et ne change rien aux autres', () => {
    const e = collee(plancheAVues(), BARRE);
    e.choisir(0, 1);
    e.tape('RE', 'L', '@0,1000', '3');
    e.choisir(4, 5);
    e.tape('EC', '#0,220', '0.5');
    expect(cote(e, 0, 220, 80, 220)).toBe(L);
    expect(cote(e, 0, 120, 160, 120)).toBe(L);
    expect(cote(e, 0, 170, 160, 170)).toBe(L);
  });

  it('une platine au 1:10 garde sa taille, dans une élévation qui l’entoure désormais', () => {
    const e = collee(plancheAVues(), [0, ...PLATINE], 5);
    // Au 1:5, l'élévation fait 400 mm de papier, et la platine est restée où elle était.
    expect(cote(e, 0, 400, 400, 400)).toBe(2000);
    expect(cote(e, 120, 60, 160, 60)).toBe(400);
    expect(cote(e, 130, 10, 160, 10)).toBe(300);
  });
});

describe('refait à la main', () => {
  it('une barre collée que l’on étire s’allonge d’autant, et garde ce que sa vue saute', () => {
    const e = collee(plancheAVues(), BARRE);
    e.tape('ET');
    e.fenetre(150, 110, 170, 140);
    e.tape('', '@400,0');
    expect(cote(e, 0, 120, 180, 120)).toBe(L + 400);
    expect(cote(e, 0, 130, 180, 130)).toBe(L + 400);
  });

  it('de même un axe tout seul, qui en s’allongeant reste semblable à lui-même', () => {
    const s = barrePercee();
    s.scene.ligne(pt(0, 125), pt(160, 125), 'axe');
    s.scene.vue(0, { echelle: 20, sauts: [{ x0: 70, x1: 76, reel: 3000 }] });
    const e = collee(s, [5]);
    e.tape('ET');
    e.fenetre(150, 110, 170, 140);
    e.tape('', '@400,0');
    expect(cote(e, 0, 125, 180, 125)).toBe(L + 400);
  });

  it('un trait dont on dit l’échelle s’y mesure désormais, coupure ou non', () => {
    const dire = (e: Essai, k: number): void => {
      const { cle, source } = e.planche().objets[k] as Objet;
      e.s.ecrire('Échelle', [{ cle, par: [{ ...source, echelle: 50 } as EntiteDessin] }]);
    };
    const e = collee(barrePercee(), PERCEE);
    dire(e, 0);
    expect(enVrai(e, 0)).toBeCloseTo(2 * (160 + 10) * 50, 6);
    // Ses trous, eux, n'ont pas changé.
    expect(cote(e, 64, 125, 84, 125)).toBe(3280);

    // De même celui que recouvre un détail d'une autre échelle.
    const s = barrePercee();
    s.scene.ligne(pt(60, 125), pt(90, 125), 'axe');
    s.scene.vue(0, { echelle: 20, sauts: [{ x0: 70, x1: 76, reel: 3000 }] });
    s.scene.rectangle(pt(50, 121), pt(100, 129));
    s.scene.vue(6, { echelle: 5 });
    const f = essai(s);
    expect(enVrai(f, 5)).toBeCloseTo(24 * 20 + 3000, 6);
    dire(f, 5);
    expect(enVrai(f, 5)).toBeCloseTo(30 * 50, 6);
  });

  it('un trait coupé, ou répété en parallèle, le garde aussi', () => {
    const s = barrePercee();
    s.scene.ligne(pt(0, 125), pt(160, 125), 'axe');
    s.scene.vue(0, { echelle: 20, sauts: [{ x0: 70, x1: 76, reel: 3000 }] });
    const e = collee(s, [...PERCEE, 5]);
    e.tape('L', '#100,100', '#100,140', '', 'AJ');
    e.clic(110, 125);
    e.tape('');
    expect(e.dessin()).toContainEqual(expect.objectContaining({ a: { x: 0, y: 125 }, b: { x: 100, y: 125 } }));
    expect(cote(e, 0, 125, 100, 125)).toBe(4880);
    e.tape('DEC', '200');
    e.clic(0, 125);
    e.clic(10, 150);
    e.tape('');
    expect(cote(e, 0, 135, 100, 135)).toBe(4880);
  });
});
