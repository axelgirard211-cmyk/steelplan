import { describe, expect, it } from 'vitest';
import { ETAPES, etapeDe } from '../navigation';

describe('étapes du travail', () => {
  it('range chaque onglet sous son étape', () => {
    expect(etapeDe('projet')).toBe('concevoir');
    expect(etapeDe('vue3d')).toBe('concevoir');
    expect(etapeDe('edition')).toBe('concevoir');
    expect(etapeDe('verifications')).toBe('verifier');
    expect(etapeDe('plans')).toBe('plans');
    expect(etapeDe('nomenclatures')).toBe('fabriquer');
  });

  it("laisse le catalogue hors des étapes : c'est un outil", () => {
    expect(etapeDe('catalogue')).toBeNull();
  });

  it('ouvre chaque étape sur un onglet qui lui appartient', () => {
    expect(ETAPES.map((e) => e.id)).toEqual(['concevoir', 'verifier', 'plans', 'fabriquer']);
    for (const e of ETAPES) expect(etapeDe(e.entree)).toBe(e.id);
  });
});
