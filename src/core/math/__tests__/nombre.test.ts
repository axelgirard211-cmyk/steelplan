import { describe, expect, it } from 'vitest';
import { decimal, milliers } from '../nombre';
import { depasse } from '../tolerance';

describe('nombres écrits sur les plans', () => {
  it('écrit la virgule et le vrai signe moins', () => {
    expect(decimal(0.543, 2)).toBe('0,54');
    expect(decimal(-12.35, 1)).toBe('−12,3');
    expect(decimal(1250, 0)).toBe('1250');
  });

  it('ne met pas de signe devant un zéro à l’arrondi près', () => {
    // Le moment d'un pied articulé : −10⁻¹⁴ kN·m.
    expect(decimal(-1e-14, 1)).toBe('0,0');
    expect(decimal(-0.04, 1)).toBe('0,0');
    expect(decimal(-0.06, 1)).toBe('−0,1');
  });

  it('sépare les milliers d’une espace insécable, sans toucher aux décimales', () => {
    expect(milliers(36_056)).toBe('36\u00a0056');
    expect(milliers(980.4)).toBe('980');
    expect(milliers(1293.64, 1)).toBe('1\u00a0293,6');
    expect(milliers(209.84, 1)).toBe('209,8');
    expect(milliers(1234.56789, 4)).toBe('1\u00a0234,5679');
    // Un effort peut être négatif, ou nul à l'arrondi près.
    expect(milliers(-1234.4)).toBe('−1\u00a0234');
    expect(milliers(-0.2)).toBe('0');
  });
});

describe('comparaison au-delà des arrondis', () => {
  it('ne départage pas deux taux égaux à la seizième décimale', () => {
    expect(depasse(0.1 + 0.2, 0.3)).toBe(false);
    expect(depasse(0.3, 0.1 + 0.2)).toBe(false);
    expect(depasse(0.301, 0.3)).toBe(true);
  });

  it('range bien les négatifs', () => {
    expect(depasse(-80, -81)).toBe(true);
    expect(depasse(-81, -80)).toBe(false);
  });
});
