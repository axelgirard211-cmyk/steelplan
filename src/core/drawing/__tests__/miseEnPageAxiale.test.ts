import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { getProfile } from '../../catalog/index';
import { runChecks } from '../../checks/index';
import { TEMPLATES } from '../../model/templates';
import { miseEnPageAxiale } from '../barre/axial';
import { buildSheets } from '../buildSheets';

/**
 * VUE INTERROMPUE — on coupe la pièce pour la dessiner PLUS GRAND, jamais sans
 * raison, et jamais assez peu pour qu'elle rapetisse.
 */

const base = { largeur: 224, hauteurProfil: 200, hauteurMaxi: 60, marge: 90 };
/** Des échantignolles de 100 mm, tous les `pas`, sur une barre de longueur `L`. */
const reguliers = (L: number, pas: number) => ({
  sMin: 0,
  sMax: L,
  interets: [{ a: 0, b: 0 }, { a: L, b: L }, ...Array.from({ length: Math.floor(L / pas) }, (_, i) => ({ a: (i + 1) * pas - 50, b: (i + 1) * pas + 50 }))],
});

describe('mise en page axiale', () => {
  it('dessine entière une barre qui tient à cette échelle', () => {
    const ax = miseEnPageAxiale({ ...base, sMin: 0, sMax: 2000, interets: [{ a: 0, b: 0 }, { a: 2000, b: 2000 }] });
    expect(ax.echelle).toBe(10);
    expect(ax.coupures).toEqual([]);
    expect(ax.longueur).toBe(200);
  });

  it('interrompt des vides de deux centimètres et demi plutôt que de diviser l’échelle par deux', () => {
    // Une traverse de 12,25 m, une panne tous les 1,60 m : au 1:50 elle dépasse la
    // feuille de deux centimètres, et finissait au 1:100, sur la moitié de la largeur.
    const ax = miseEnPageAxiale({ ...base, ...reguliers(12250, 1600), hauteurProfil: 1200 });
    expect(ax.echelle).toBe(50);
    expect(ax.longueur).toBeLessThanOrEqual(224);
  });

  it('traite de la même façon des vides égaux', () => {
    const ax = miseEnPageAxiale({ ...base, ...reguliers(12250, 1600), hauteurProfil: 1200 });
    const pas = Array.from({ length: 6 }, (_, i) => ax.x((i + 2) * 1600) - ax.x((i + 1) * 1600));
    for (const p of pas) expect(p).toBeCloseTo(pas[0] as number, 6);
  });

  it('dessine en grand une pièce courte et haute', () => {
    // Un bout d'IPE 360 de 13 cm : deux centimètres de haut au 1:20, seul sur sa feuille.
    const ax = miseEnPageAxiale({ ...base, sMin: 0, sMax: 129, interets: [{ a: 0, b: 129 }], hauteurProfil: 360 });
    expect(ax.echelle).toBe(10);
  });

  it('ne grandit pas sans fin une barre longue', () => {
    // Un tube de 60 mm au 1:1 occuperait la planche sans rien montrer de plus.
    const ax = miseEnPageAxiale({ ...base, sMin: 0, sMax: 6000, interets: [{ a: 0, b: 40 }, { a: 5960, b: 6000 }], hauteurProfil: 60 });
    expect(ax.echelle).toBe(5);
  });
});

describe('échelle des plans de pièce et d’assemblage', () => {
  for (const g of TEMPLATES) {
    it(`${g.id} : chaque barre fait au moins 7 mm de haut sur le papier`, () => {
      const p = g.build();
      const model = buildProject(p);
      const petites: string[] = [];
      for (const s of buildSheets(model, p, buildBom(p, model), runChecks(p, model))) {
        if (s.kind !== 'debit' && s.kind !== 'fabrication') continue;
        const repere = s.id.replace(/^[a-z]+-/, '');
        const m = model.members.find((x) => (s.kind === 'debit' ? x.mark : x.assemblage) === repere);
        expect(m, s.id).toBeDefined();
        const h = getProfile(m?.profileId ?? '').h / s.echelle;
        if (h < 7) petites.push(`${s.id} : ${h.toFixed(1)} mm au 1:${s.echelle}`);
      }
      expect(petites).toEqual([]);
    });
  }
});
