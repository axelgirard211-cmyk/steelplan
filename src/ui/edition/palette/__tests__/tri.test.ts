import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../../core/build/buildProject';
import { boulonsDe } from '../../../../core/edition3d/ensemble';
import { DEFAULT_PROJECT } from '../../../../core/model/defaults';
import { commun, coteCommune, enNombre } from '../../../dao/valeurs';
import { groupesDe, sortesDe, trier } from '../tri';

const M = buildProject(DEFAULT_PROJECT);
const [BOULON] = boulonsDe(M).keys();

describe('sélection rangée pour la palette', () => {
  it('une sorte d’objet par fiche', () => {
    const t = trier(M, ['2-PG', '2-TG', '2-PG-PLA', '2-JG', BOULON as string, 'inconnue']);
    expect(t.barres.map((b) => b.id)).toEqual(['2-PG', '2-TG']);
    expect(t.toles.map((b) => b.id)).toEqual(['2-PG-PLA']);
    expect(t.jarrets.map((b) => b.id)).toEqual(['2-JG']);
    expect(t.boulons.map((b) => b.id)).toEqual([BOULON]);
    expect(sortesDe(t)).toBe(4);
    expect(sortesDe(trier(M, []))).toBe(0);
  });

  it('les genres se comptent, le plus nombreux d’abord, et se reprennent à part', () => {
    const l = groupesDe(M, ['2-JG', '2-PG', '2-PD', '3-PG', BOULON as string]);
    expect(l[0]).toEqual({ nom: 'Poteau', ids: ['2-PG', '2-PD', '3-PG'] });
    expect(l.map((g) => g.nom)).toEqual(['Poteau', 'Jarret', 'Boulon']);
    expect(enNombre('Poteau', 3)).toBe('Poteau × 3');
    expect(enNombre('Poteau', 1)).toBe('Poteau');
  });

  it('une valeur commune se montre, une valeur qui varie se tait', () => {
    expect(commun(['S235', 'S235'])).toBe('S235');
    expect(commun(['S235', 'S275'])).toBeNull();
    expect(commun([])).toBeNull();
    // La poussière des calculs n'est pas une différence ; ni un zéro négatif, une cote.
    expect(coteCommune([5000.00001, 4999.99998])).toBe(5000);
    expect(Object.is(coteCommune([-0.00001]), 0)).toBe(true);
  });
});
