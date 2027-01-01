import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { piece, retoucher } from '../../build/retouches/__tests__/outils';
import { getProfile } from '../../catalog/index';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { translation } from '../mouvement';
import { deplacer } from '../mouvoir';
import { changer } from '../proprietes';

const M = buildProject(D);

describe('un jarret se taille dans un I', () => {
  it('garde le sien quand on copie sur lui les propriétés d’une cornière, et en prend la nuance', () => {
    const { retouches3d } = changer(D, M, ['3-JG', '3-TG'], { profil: 'L 80x80x8', nuance: 'S355' });
    expect(retouches3d.jarrets).toEqual({ '3-JG': { nuance: 'S355' } });
    expect(retouches3d.barres).toEqual({ '3-TG': { profil: 'L 80x80x8', face: 'haut', nuance: 'S355' } });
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

describe('la face par laquelle une barre changée de profil tient aux autres', () => {
  const profiler = (p: ProjectParams, id: string, profil: string): ProjectParams => ({ ...p, ...changer(p, buildProject(p), [id], { profil }) });
  const demi = (id: string): number => getProfile(id).h / 2;
  /** Nu du poteau 2-PG côté lisses, dont l'axe est né sur la file. */
  const nu = (p: ProjectParams): number => {
    const b = piece(buildProject(p).members, '2-PG');
    return b.start.y - demi(b.profileId);
  };

  it('se choisit au changement : le nu extérieur d’un poteau, le dessous d’une panne', () => {
    expect(nu(profiler(D, '2-PG', 'HEA 300'))).toBeCloseTo(nu(D), 6);
    const panne = M.members.find((m) => m.role === 'panne')!.id;
    expect(profiler(D, panne, 'IPE 200').retouches3d.barres[panne]).toEqual({ profil: 'IPE 200', face: 'bas' });
  });

  it('y reste quand on déplace la barre, et quand on change encore son profil', () => {
    const p = profiler(D, '2-PG', 'HEA 300');
    const loin: ProjectParams = { ...p, ...deplacer(p, buildProject(p), ['2-PG'], translation(v3(0, 4000, 0))) };
    expect(nu(loin)).toBeCloseTo(nu(D) + 4000, 3);
    // ⚠ Loin de toute façade, la face se relisait sur l'axe : le poteau reculait à chaque nouveau profil.
    expect(nu(profiler(loin, '2-PG', 'HEA 200'))).toBeCloseTo(nu(D) + 4000, 3);
    expect(profiler(loin, '2-PG', D.frame.columnProfile).retouches3d.barres['2-PG']).not.toHaveProperty('face');
  });

  it('se relit sur la place de la barre dans un fichier qui ne la dit pas', () => {
    const muet = { ...D, ...{ retouches3d: { ...D.retouches3d, barres: { '2-PG': { profil: 'HEA 300' } } } } };
    expect(nu(muet)).toBeCloseTo(nu(D), 6);
  });
});
