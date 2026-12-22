import { describe, expect, it } from 'vitest';
import { poserAuMieux } from '../encombrement';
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

  it('reste dans la fenêtre donnée', () => {
    const s = new DrawScene();
    poserAuMieux(s, [ecrire(98, 0), ecrire(30, 0)], { min: pt(0, -10), max: pt(100, 10) });
    expect(abscisseDe(s)).toBe(30);
  });
});
