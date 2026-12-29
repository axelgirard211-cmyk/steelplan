import { describe, expect, it } from 'vitest';
import { DrawScene, pt } from '../../../core/drawing/scene';
import type { Sheet } from '../../../core/drawing/sheet';
import { echelleEcrite } from '../../../core/drawing/titresDeVue';
import { coteLue as cote, essai, feuille, mot, type Essai } from './essai';

/**
 * LE TITRE D'UNE VUE DIT SON ÉCHELLE. ⚠ Une planche se relit à la règle : réduite de moitié avec
 * son titre, une élévation qui annonçait encore « 1:20 » donnait des longueurs deux fois trop courtes.
 *
 * Une élévation de 100 × 100 mm au 1:20, et une platine de 40 × 60 au 1:10, chacune avec son titre.
 */
const [VUE, TITRE, PLATINE, SON_TITRE] = [0, 1, 2, 3];
function planche(...titres: string[]): Sheet {
  const [elevation = 'ÉLÉVATION — 1:20', platine = 'VUE DE FACE — 1:10 — percée'] = titres;
  const s = new DrawScene();
  s.rectangle(pt(0, 0), pt(100, 100));
  s.vue(0, { echelle: 20 });
  s.entite(mot(0, 105, elevation));
  s.rectangle(pt(120, 0), pt(160, 60));
  s.vue(2, { echelle: 10 });
  s.entite(mot(120, 65, platine));
  return { ...feuille([]), id: 'titrees', scene: s };
}
const textes = (e: Essai): string[] => e.dessin().flatMap((x) => (x.kind === 'texte' ? [x.texte] : []));
const agrandir = (e: Essai, k: number): void => e.tape('EC', '#0,0', String(k));

describe('agrandie avec son titre', () => {
  it('une vue y dit l’échelle qu’elle a désormais', () => {
    const e = essai(planche());
    e.choisir(VUE, TITRE);
    agrandir(e, 0.5);
    expect(textes(e)).toContain('ÉLÉVATION — 1:40');
    expect(cote(e, 0, 0, 50, 0)).toBe(2000);
    e.tape('U');
    expect(textes(e)).toContain('ÉLÉVATION — 1:20');
  });

  it('chacune dit la sienne, quand on en agrandit deux', () => {
    const e = essai(planche());
    e.choisir(VUE, TITRE, PLATINE, SON_TITRE);
    agrandir(e, 0.5);
    expect(textes(e).sort()).toEqual(['VUE DE FACE — 1:20 — percée', 'ÉLÉVATION — 1:40']);
    agrandir(e, 2);
    expect(textes(e).sort()).toEqual(['VUE DE FACE — 1:10 — percée', 'ÉLÉVATION — 1:20']);
  });

  it('sans se tromper de vue : un trait pris à la voisine, lui, n’a pas changé d’échelle', () => {
    // La voisine est au 1:20 aussi, tracée la première ; on n'en prend qu'un trait sur trois.
    const s = new DrawScene();
    for (const x of [300, 320, 340]) s.ligne(pt(x, 0), pt(x, 100));
    s.vue(0, { echelle: 20 });
    s.rectangle(pt(0, 0), pt(100, 100));
    s.vue(3, { echelle: 20 });
    s.entite(mot(0, 105, 'ÉLÉVATION — 1:20'));
    const e = essai({ ...feuille([]), id: 'voisines', scene: s });
    e.choisir(0, 3, 4);
    agrandir(e, 0.5);
    expect(textes(e)).toEqual(['ÉLÉVATION — 1:40']);
    expect(cote(e, 150, 0, 150, 50)).toBe(1000);
  });

  it('au dixième quand elle n’est pas ronde, et plus grande que nature', () => {
    expect([20, 40 / 3, 1, 0.5, 0.4, 1000].map(echelleEcrite)).toEqual(['1:20', '1:13,3', '1:1', '2:1', '2,5:1', '1:1000']);
    const e = essai(planche());
    e.choisir(VUE, TITRE);
    agrandir(e, 1.5);
    expect(textes(e)).toContain('ÉLÉVATION — 1:13,3');
    e.choisir(...e.dessin().flatMap((x, i) => (x.kind === 'texte' ? (x.texte.startsWith('É') ? [i] : []) : x.kind === 'polyligne' && x.points[1]?.x === 150 ? [i] : [])));
    agrandir(e, 2 / 3);
    expect(textes(e)).toContain('ÉLÉVATION — 1:20');
  });

  it('un titre que l’on a écrit soi-même aussi ; une pente, une autre échelle et le cartouche, non', () => {
    for (const [avant, apres] of [
      ['1:20', '1:40'],
      ['Coupe éch. 1:20', 'Coupe éch. 1:40'],
      ['Échelle 1:20', 'Échelle 1:40'],
      ['pente 1:20', 'pente 1:20'],
      ['ÉLÉVATION — 1:200', 'ÉLÉVATION — 1:200'],
      ['ÉLÉVATION — 1:5', 'ÉLÉVATION — 1:5'],
    ] as const) {
      const e = essai(planche(avant));
      e.choisir(VUE, TITRE);
      agrandir(e, 0.5);
      expect(textes(e), avant).toContain(apres);
    }
    const s = planche();
    s.scene.entite(mot(300, 10, '1:20', 'cartouche'));
    const e = essai(s);
    e.choisir(VUE, 4);
    agrandir(e, 0.5);
    expect(textes(e)).toContain('1:20');
  });
});

describe('ce que l’on n’a pas agrandi', () => {
  it('garde l’échelle qu’il annonce : le titre seul, la vue déplacée, un trait seul dans la vue', () => {
    const e = essai(planche());
    e.choisir(TITRE);
    agrandir(e, 0.5);
    expect(textes(e)).toContain('ÉLÉVATION — 1:20');

    const f = essai(planche());
    f.choisir(VUE, TITRE);
    f.tape('D', '#0,0', '#30,40');
    f.tape('RO', '#0,0', '90');
    expect(textes(f)).toContain('ÉLÉVATION — 1:20');
  });

  it('une copie agrandie pour de bon est encore à la même échelle', () => {
    const e = essai(planche());
    e.choisir(VUE, TITRE);
    e.tape('EC', '#0,0', 'C', '2');
    expect(textes(e).filter((t) => t.startsWith('É'))).toEqual(['ÉLÉVATION — 1:20', 'ÉLÉVATION — 1:20']);
  });
});

describe('collée sur une planche à une autre échelle', () => {
  const coller = (...tape: string[]): Essai => {
    const e = essai(planche());
    e.choisir(VUE, TITRE);
    e.s.copierAuPressePapiers();
    e.s.ouvrir(feuille([], 50, 'ailleurs'));
    e.tape('COLLER', ...tape);
    return e;
  };

  it('une vue prend celle de la planche, et son titre le dit', () => {
    const e = coller('M');
    expect(textes(e)).toEqual(['ÉLÉVATION — 1:50']);
    expect(e.planche().regle.de(e.dessin().find((x) => x.kind === 'polyligne') as never)).toBe(50);
  });

  it('posée à la même taille sur le papier, elle garde la sienne', () => {
    expect(textes(coller('P', 'M'))).toEqual(['ÉLÉVATION — 1:20']);
  });
});
