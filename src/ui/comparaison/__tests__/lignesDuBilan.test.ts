import { describe, expect, it } from 'vitest';
import { bilan, type Bilan } from '../../../core/comparaison/bilan';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { verdict } from '../lignesDuBilan';

const B = bilan(DEFAULT_PROJECT);
const dire = (x: Partial<Bilan>): string => {
  const { ton, texte } = verdict({ ...B, ...x });
  return `${ton} : ${texte}`;
};

describe('verdict d’une variante', () => {
  it('donne son taux quand tout est vérifié, et passe au rouge au premier défaut', () => {
    expect(dire({})).toMatch(/^ok : Vérifié, taux 0,\d\d$/);
    expect(dire({ enDefaut: 2 })).toBe('erreur : 2 en défaut');
    expect(dire({ horsCalcul: 1 })).toBe('erreur : Un portique non vérifié');
    // Ce qui ne tient pas se dit avant ce qui travaille trop.
    expect(dire({ tombent: 3, sansAppui: 9, enDefaut: 2, horsCalcul: 1 })).toBe('erreur : 3 portiques ne tiennent pas');
    expect(dire({ sansAppui: 9, enDefaut: 2, horsCalcul: 1 })).toBe('erreur : 9 barres sans appui');
    expect(dire({ sansAppui: 1 })).toBe('erreur : Une barre sans appui');
    expect(dire({ erreurs: ['portée nulle'], tombent: 3 })).toBe('erreur : Ne se construit pas');
  });

  it('ne félicite pas une charpente où rien n’est vérifié', () => {
    expect(dire({ sansTaux: true, pieces: 0 })).toBe('neutre : Rien à vérifier');
    expect(dire({ sansTaux: true, pieces: 12 })).toBe('neutre : Aucune pièce vérifiée');
    expect(dire({ sansTaux: true, horsCalcul: 6 })).toBe('erreur : 6 portiques non vérifiés');
  });
});
