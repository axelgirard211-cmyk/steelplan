import { describe, expect, it } from 'vitest';
import { inscrire } from '../barre/suites';

/** Au 1:10, 3 mm d'un nombre au suivant, dans une ligne qui en reçoit `places`. */
const ecrire = (file: readonly number[], places: number) => inscrire(file, (x) => x, (x) => x / 10, 3, 3 * (places - 1));
const lire = (file: readonly number[], places: number): string[] => ecrire(file, places).map((x) => x.texte);
const reseau = (de: number, pas: number, n: number): number[] => Array.from({ length: n }, (_, i) => de + i * pas);

describe('une file de cotes où les nombres se gênent', () => {
  it('garde tous ses nombres tant qu’ils tiennent chacun en face de son trou', () => {
    expect(lire([50, 100, 150, 200, 250], 5)).toEqual(['50', '100', '150', '200', '250']);
    expect(lire(reseau(0, 40, 10), 40)).toHaveLength(10);
    expect(lire(reseau(0, 20, 10), 40)).toEqual(['0', '9 × 20', '180']);
  });

  it('dit d’un nombre des trous au même pas, entre le premier et le dernier', () => {
    expect(lire([35, ...reseau(500, 50, 100), 5965], 40)).toEqual(['35', '500', '99 × 50', '5450', '5965']);
    // Le nombre se place au milieu de la suite qu'il décrit.
    expect(ecrire(reseau(0, 50, 101), 40)[1]).toEqual({ u: 250, texte: '100 × 50' });
  });

  it('écrit le pas au dixième quand le millimètre rond ne retombe pas sur le total', () => {
    expect(lire(reseau(0, 33.3, 61), 20)).toEqual(['0', '60 × 33,3', '1998']);
  });

  it('enchaîne deux pas différents, et laisse leurs nombres à quatre trous', () => {
    const quatre = [3000, 3070, 3140, 3210];
    expect(lire([...reseau(0, 25, 41), ...reseau(1080, 80, 21), ...quatre], 20)).toEqual(['0', '40 × 25', '1000', '21 × 80', '2680', '3000', '3070', '3140', '3210']);
  });

  it('sans régularité, garde ce qui tient d’un bout à l’autre et compte le reste', () => {
    const quelconques = Array.from({ length: 90 }, (_, i) => i * i);
    const l = lire(quelconques, 30);
    expect(l).toHaveLength(30);
    expect([l[0], l[28], l[29]]).toEqual(['0', '7921', '+ 61 autres']);
  });

  it('une suite garde ses deux bouts quand les points isolés manquent de place', () => {
    const quelconques = Array.from({ length: 60 }, (_, i) => 10_000 + i * i);
    const l = lire([...reseau(0, 50, 80), ...quelconques], 20);
    expect(l.slice(0, 3)).toEqual(['0', '79 × 50', '3950']);
    expect(l).toHaveLength(20);
    expect(l.at(-1)).toBe('+ 44 autres');
  });
});
