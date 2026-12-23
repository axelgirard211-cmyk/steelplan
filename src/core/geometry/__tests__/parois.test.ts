import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { auMilieuDeSaParoi, dansSaParoi, paroiDuTrou, paroisTraversees } from '../parois';

const arrondi = (l: readonly (readonly [number, number])[]): number[][] => l.map((x) => x.map((v) => Math.round(v * 10) / 10));

describe('les parois que traverse un foret', () => {
  const IPE = getProfile('IPE 200'); // 200 × 100, semelles de 8,5, âme de 5,6

  it('sont les deux semelles d’un I selon la hauteur, et son âme selon la largeur', () => {
    expect(arrondi(paroisTraversees(IPE, 'z', 30))).toEqual([[-100, -91.5], [91.5, 100]]);
    expect(arrondi(paroisTraversees(IPE, 'y', 0))).toEqual([[-2.8, 2.8]]);
    expect(paroisTraversees(IPE, 'z', 51)).toEqual([]);
    // Dans l'axe, le foret descend dans la hauteur de l'âme : une seule paroi, de tout le profil.
    expect(arrondi(paroisTraversees(IPE, 'z', 0))).toEqual([[-100, 100]]);
  });

  it('sont deux pour un tube, d’un côté et de l’autre du vide', () => {
    expect(arrondi(paroisTraversees(getProfile('RHS 200x100x6'), 'z', 0))).toEqual([[-100, -94], [94, 100]]);
  });

  it('un trou est dans la plus proche du point où il est coté', () => {
    expect(arrondi([paroiDuTrou(IPE, { at: { y: 30, z: 100 }, through: 'z' }) ?? [0, 0]])).toEqual([[91.5, 100]]);
    expect(arrondi([paroiDuTrou(IPE, { at: { y: 30, z: -40 }, through: 'z' }) ?? [0, 0]])).toEqual([[-100, -91.5]]);
    expect(paroiDuTrou(IPE, { at: { y: 60, z: 100 }, through: 'z' })).toBeNull();
    expect(auMilieuDeSaParoi(IPE, { at: { y: 30, z: 100 }, through: 'z' })).toEqual({ y: 30, z: 95.75 });
  });

  it('coté sur la face, il y reste ; coté à côté du profil, il rejoint sa semelle', () => {
    expect(dansSaParoi(IPE, { at: { y: 30, z: 100 }, through: 'z' })).toEqual({ y: 30, z: 100 });
    expect(dansSaParoi(IPE, { at: { y: 30, z: 150 }, through: 'z' })).toEqual({ y: 30, z: 95.75 });
    expect(dansSaParoi(IPE, { at: { y: 60, z: 150 }, through: 'z' })).toEqual({ y: 60, z: 150 });
  });
});
