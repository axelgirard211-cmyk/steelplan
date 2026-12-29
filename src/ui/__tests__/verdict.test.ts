import { describe, expect, it } from 'vitest';
import type { ResumeDesVerifications } from '../../core/checks/types';
import { titreDuVerdict } from '../verdict';

const sain: ResumeDesVerifications = { tauxMax: 0.96, enDefaut: 0, horsDomaine: false, tombent: 0, horsCalcul: 0, sansAppui: 0, sansTaux: false };
const dire = (r: Partial<ResumeDesVerifications>, pieces = true): string => titreDuVerdict({ ...sain, ...r }, pieces);

describe('le verdict, en une ligne', () => {
  it('compte ce qui ne va pas', () => {
    expect(dire({})).toBe('Bâtiment vérifié');
    expect(dire({ tombent: 1 })).toBe('Un portique ne tient pas');
    expect(dire({ tombent: 2 })).toBe('2 portiques ne tiennent pas');
    expect(dire({ sansAppui: 1 })).toBe('Une barre n’a plus d’appui');
    expect(dire({ sansAppui: 24 })).toBe('24 barres n’ont plus d’appui');
    expect(dire({ enDefaut: 1 })).toBe('1 élément à reprendre');
    expect(dire({ enDefaut: 3 })).toBe('3 éléments à reprendre');
    expect(dire({ horsCalcul: 1 })).toBe('Bâtiment vérifié en partie');
  });

  it('retient le pire : ce qui tombe avant les taux', () => {
    const tout = { tombent: 1, sansAppui: 24, horsDomaine: true, enDefaut: 3, horsCalcul: 2 };
    expect(dire(tout)).toBe('Un portique ne tient pas');
    expect(dire({ ...tout, tombent: 0 })).toBe('24 barres n’ont plus d’appui');
    expect(dire({ ...tout, tombent: 0, sansAppui: 0 })).toBe('Ossature hors domaine — non vérifiée');
    expect(dire({ enDefaut: 3, horsCalcul: 2 })).toBe('3 éléments à reprendre');
  });

  it('ne dit pas « vérifié » quand rien ne l’est', () => {
    expect(dire({ sansTaux: true, tauxMax: 0 })).toBe('Aucune pièce n’est vérifiée');
    expect(dire({ sansTaux: true, tauxMax: 0 }, false)).toBe('Rien à vérifier : la charpente n’a pas de pièce');
  });
});
