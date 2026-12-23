import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { piece, retoucher } from '../../build/retouches/__tests__/outils';
import { getProfile } from '../../catalog/index';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import { changer } from '../proprietes';

const M = buildProject(D);

describe('un jarret se taille dans un I', () => {
  it('garde le sien quand on copie sur lui les propriétés d’une cornière, et en prend la nuance', () => {
    const { retouches3d } = changer(D, M, ['3-JG', '3-TG'], { profil: 'L 80x80x8', nuance: 'S355' });
    expect(retouches3d.jarrets).toEqual({ '3-JG': { nuance: 'S355' } });
    expect(retouches3d.barres).toEqual({ '3-TG': { profil: 'L 80x80x8', nuance: 'S355' } });
    expect(changer(D, M, ['3-JG'], { profil: 'IPE 400' }).retouches3d.jarrets).toEqual({ '3-JG': { profil: 'IPE 400' } });
  });

  it('reste sous sa traverse quand elle devient un tube, sans prendre son profil', () => {
    const avant = piece(M.haunches, '3-JG');
    const tube = retoucher(D, { barres: { '3-TG': { profil: 'CHS 219.1x6.3' } } });
    const h = piece(tube.haunches, '3-JG');
    expect(h.profileId).toBe(avant.profileId);
    // Taillé sous le tube : c'est de lui qu'il part, et le genou garde sa hauteur.
    const [i, rond] = [getProfile(avant.profileId).h, getProfile('CHS 219.1x6.3').h];
    expect(h.sousAxe).toBeCloseTo(rond / 2, 6);
    expect(h.rootDepth + rond).toBeCloseTo(avant.rootDepth + i, 6);
    // Dans une autre poutre, il en prend le profil.
    expect(piece(retoucher(D, { barres: { '3-TG': { profil: 'IPE 300' } } }).haunches, '3-JG').profileId).toBe('IPE 300');
  });

  it('ignore le profil d’une cornière écrit dans un fichier', () => {
    const m = retoucher(D, { jarrets: { '3-JG': { profil: 'L 80x80x8' } } });
    expect(piece(m.haunches, '3-JG').profileId).toBe(piece(M.haunches, '3-JG').profileId);
  });
});
