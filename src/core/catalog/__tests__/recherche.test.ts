import { describe, expect, it } from 'vitest';
import { PROFILES } from '../index';
import { chercherProfil, profilsProches } from '../recherche';

describe('chercher un profil tel qu’on le tape', () => {
  it('retrouve chaque profil du catalogue sous son propre nom, et sans espace ni majuscule', () => {
    for (const p of PROFILES) {
      expect(chercherProfil(p.id)?.id, p.id).toBe(p.id);
      expect(chercherProfil(p.id.toLowerCase().replace(/\s/g, ''))?.id, p.id).toBe(p.id);
    }
  });

  it.each([
    ['ipe200', 'IPE 200'],
    ['HE 200 B', 'HEB 200'],
    ['he200a', 'HEA 200'],
    ['L50x5', 'L 50x50x5'],
    ['cornière 50×50×5', 'L 50x50x5'],
    ['tube 60,3x3,2', 'CHS 60.3x3.2'],
    ['tube 80x40x3', 'RHS 80x40x3'],
    ['tube 50x50x3', 'SHS 50x50x3'],
    ['pl 100x10', 'Plat 100x10'],
    ['rond 20', 'Rond Ø20'],
    ['Z 200x2', 'Z 200x2.0'],
  ])('%s → %s', (tape, attendu) => {
    expect(chercherProfil(tape)?.id).toBe(attendu);
  });

  it('propose des voisins à qui se trompe de taille, et rien à qui tape n’importe quoi', () => {
    expect(chercherProfil('IPE 210')).toBeUndefined();
    expect(profilsProches('IPE 210')).toContain('IPE 200');
    expect(profilsProches('IPE 210')).toContain('IPE 220');
    expect(profilsProches('200')).toEqual([]);
    expect(chercherProfil('')).toBeUndefined();
  });
});
