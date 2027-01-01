import { describe, expect, it } from 'vitest';
import { planDuBatiment } from '../../../core/edition3d/plan';
import { distance, v3, type Vec3 } from '../../../core/math/vec3';
import { lireNombre, lireNombres, lireSaisie } from '../../dao/saisie';
import { pointSaisi } from '../commandes/saisie';

const SOL = planDuBatiment('horizontal', v3(0, 0, 0));
const PORTIQUE = planDuBatiment('portique', v3(6000, 0, 0));
const base = v3(1000, 2000, 3000);

const lu = (texte: string, b: Vec3 | null = base, pointeur: Vec3 | null = null, plan = SOL): Vec3 | null => pointSaisi(lireSaisie(texte), b, pointeur, plan);

describe('saisie au clavier', () => {
  it.each([
    ['10,20,30', v3(1010, 2020, 3030)],
    ['@10,20,30', v3(1010, 2020, 3030)],
    ['#10,20,30', v3(10, 20, 30)],
    ['@ -10, 20, 0', v3(990, 2020, 3000)],
    ['z500', v3(1000, 2000, 3500)],
    ['Z-12.5', v3(1000, 2000, 2987.5)],
    ['@y=40', v3(1000, 2040, 3000)],
    ['100<90', v3(1000, 2100, 3000)],
    ['12,5;7,5', v3(1012.5, 2007.5, 3000)],
    ['1500 , 0 , 0 mm', v3(2500, 2000, 3000)],
  ])('lit « %s » depuis un point de départ', (texte, attendu) => {
    const q = lu(texte);
    expect(q && distance(q, attendu)).toBeLessThan(1e-9);
  });

  it('lit deux valeurs dans le plan de travail', () => {
    expect(lu('100,250', base, null, PORTIQUE)).toEqual(v3(1000, 2100, 3250));
    // Absolues, elles partent de l'origine du plan.
    expect(lu('#100,250', base, null, PORTIQUE)).toEqual(v3(6000, 100, 250));
  });

  it('prend une distance seule vers le pointeur, et la refuse sans lui', () => {
    expect(lu('300', base, v3(1000, 9000, 3000))).toEqual(v3(1000, 2300, 3000));
    expect(lu('300')).toBeNull();
    expect(lu('300', base, base)).toBeNull();
  });

  it('sans point de départ, des coordonnées sont celles du bâtiment ; « @ » n’a pas de sens', () => {
    expect(lu('10,20,30', null)).toEqual(v3(10, 20, 30));
    expect(lu('@10,20,30', null)).toBeNull();
    expect(lu('z500', null)).toBeNull();
  });

  it('laisse passer les mots', () => {
    expect(lireSaisie(' déplacer ')).toEqual({ type: 'mot', texte: 'déplacer' });
    expect(lireSaisie('X')).toEqual({ type: 'mot', texte: 'X' });
    expect(lu('X')).toBeNull();
  });

  it('lit un nombre à la virgule, et un format à la croix', () => {
    expect([lireNombre('12,5'), lireNombre('1 200 mm'), lireNombre('-3.25'), lireNombre('abc'), lireNombre('')]).toEqual([12.5, 1200, -3.25, null, null]);
    expect([lireNombres('200x300'), lireNombres('200 × 300'), lireNombres('200,300'), lireNombres('200')]).toEqual([[200, 300], [200, 300], [200, 300], null]);
  });
});
