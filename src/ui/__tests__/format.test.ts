import { describe, expect, it } from 'vitest';
import { metres, mm, num } from '../format';

describe('Nombres affichés à l’écran', () => {
  it('portent un vrai signe moins, comme les sollicitations d’à côté', () => {
    expect(num(-41)).toBe('−41');
    expect(num(-207.53, 1)).toBe('−207,5');
    expect(mm(-1250)).toBe('−1\u202f250');
    expect(metres(-4500)).toBe('−4,50');
  });

  it('ne disent jamais « −0 » : un effort de −0,3 kN arrondi vaut zéro', () => {
    expect(num(-0.3)).toBe('0');
    expect(num(-0.004, 2)).toBe('0,00');
    expect(num(-0)).toBe('0');
    expect(mm(-0.2)).toBe('0');
  });

  it('gardent le signe dès qu’un chiffre reste', () => {
    expect(num(-0.06, 1)).toBe('−0,1');
    expect(num(-0.0125, 3)).toBe('−0,013');
  });
});
