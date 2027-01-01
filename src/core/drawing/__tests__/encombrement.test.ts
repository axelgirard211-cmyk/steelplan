import { describe, expect, it } from 'vitest';
import { etaler, poserAuMieux } from '../encombrement';
import { DrawScene, pt } from '../scene';

/** ÉCRIRE LÀ OÙ IL RESTE DE LA PLACE — l'ordre des essais dit la préférence. */

const ecrire = (x: number, y: number) => (b: DrawScene): void => {
  b.texte(pt(x, y), '120', { hauteur: 2 });
};
const abscisseDe = (s: DrawScene): number | undefined => {
  const t = s.entities.find((e) => e.kind === 'texte' && e.texte === '120');
  return t?.kind === 'texte' ? t.at.x : undefined;
};

describe('poser au mieux', () => {
  it('garde le premier essai quand rien ne le gêne', () => {
    const s = new DrawScene().ligne(pt(0, 10), pt(100, 10));
    poserAuMieux(s, [ecrire(10, 0), ecrire(30, 0)]);
    expect(abscisseDe(s)).toBe(10);
    expect(s.length).toBe(2);
  });

  it('fuit un trait qui barrerait le nombre', () => {
    const s = new DrawScene().ligne(pt(11, -5), pt(11, 5));
    poserAuMieux(s, [ecrire(10, 0), ecrire(30, 0)]);
    expect(abscisseDe(s)).toBe(30);
  });

  it('préfère un nombre barré à deux nombres l’un sur l’autre', () => {
    const s = new DrawScene().texte(pt(10, 0), '350', { hauteur: 2 }).ligne(pt(31, -5), pt(31, 5));
    poserAuMieux(s, [ecrire(10, 0), ecrire(30, 0)]);
    expect(abscisseDe(s)).toBe(30);
  });

  it('compte aussi ce que ses propres traits barreraient', () => {
    const s = new DrawScene().texte(pt(10, 0), '350', { hauteur: 2 });
    const echelle = (x: number) => (b: DrawScene): void => {
      b.ligne(pt(x, -5), pt(x, 5), 'cotation');
      b.texte(pt(x + 1, 6), '120', { hauteur: 2 });
    };
    poserAuMieux(s, [echelle(11), echelle(30)]);
    expect(abscisseDe(s)).toBe(31);
  });

  /*
   * ⚠ La cote d'un gousset s'écrivait au bout de la barre : ses lignes d'attache passaient à travers le
   * gousset voisin et la platine, et l'on croyait lire la cote de l'un sur l'autre.
   */
  it('ne tire pas ses traits en travers d’une pièce quand une autre place est libre', () => {
    const cote = (x: number) => (b: DrawScene): void => {
      b.ligne(pt(20, 0), pt(x, 0), 'cotation');
      b.texte(pt(x + 1, 0), '120', { hauteur: 2 });
    };
    const tole = [pt(24, -5), pt(26, -5), pt(26, 5), pt(24, 5)];
    const avec = (s: DrawScene): number | undefined => {
      poserAuMieux(s, [cote(30), cote(10)]);
      return abscisseDe(s);
    };
    expect(avec(new DrawScene().polyligne(tole, true, 'contour'))).toBe(11);
    // Le bord de la barre qu'on mesure, un axe ou une arête cachée se barrent.
    expect(avec(new DrawScene().ligne(pt(25, -5), pt(25, 5), 'contour'))).toBe(31);
    expect(avec(new DrawScene().polyligne(tole, true, 'cachee'))).toBe(31);
  });

  it('aime mieux passer en travers d’une pièce que barrer un nombre', () => {
    const s = new DrawScene().polyligne([pt(24, -5), pt(26, -5), pt(26, 5), pt(24, 5)], true, 'contour').ligne(pt(12, -5), pt(12, 5));
    poserAuMieux(s, [
      (b) => b.ligne(pt(20, 0), pt(10, 0)).texte(pt(11, 0), '120', { hauteur: 2 }),
      (b) => b.ligne(pt(20, 0), pt(30, 0)).texte(pt(31, 0), '120', { hauteur: 2 }),
    ]);
    expect(abscisseDe(s)).toBe(31);
  });

  it('reste dans la fenêtre donnée', () => {
    const s = new DrawScene();
    poserAuMieux(s, [ecrire(98, 0), ecrire(30, 0)], { min: pt(0, -10), max: pt(100, 10) });
    expect(abscisseDe(s)).toBe(30);
  });
});

describe('étaler une file de nombres', () => {
  it('ne bouge pas ceux qui ont leur place', () => {
    expect(etaler([0, 5, 12], 3)).toEqual([0, 5, 12]);
  });

  it('ouvre un paquet serré des deux côtés', () => {
    // Les quatre trous d'un appui de panne, au 1:20 : tous les nombres filaient à
    // droite, et l'on lisait 74, 50 et 38 en face des mauvais trous.
    const t = etaler([-3.7, -1.9, 1.9, 3.7], 3);
    expect(t.map((x) => Math.round(x * 100) / 100)).toEqual([-4.5, -1.5, 1.5, 4.5]);
  });

  it('laisse en place le voisin que le paquet n’atteint pas', () => {
    expect(etaler([10, 10, 20], 2)).toEqual([9, 11, 20]);
  });

  it('entraîne le voisin que le paquet atteint', () => {
    expect(etaler([10, 10, 12], 3).map((x) => Math.round(x * 1000) / 1000)).toEqual([7.667, 10.667, 13.667]);
  });

  it('ne descend pas sous la borne donnée', () => {
    expect(etaler([1, 2, 30], 3, 2.6)).toEqual([2.6, 5.6, 30]);
    // Et ne monte pas au-delà du plafond : la file recule, dans l'ordre.
    expect(etaler([1, 28, 29, 30], 3, 0, 30)).toEqual([1, 24, 27, 30]);
  });
});
