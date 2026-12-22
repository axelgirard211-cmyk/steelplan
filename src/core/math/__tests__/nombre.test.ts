import { describe, expect, it } from 'vitest';
import { decimal } from '../nombre';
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
