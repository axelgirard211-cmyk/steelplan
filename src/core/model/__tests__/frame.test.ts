import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { DEFAULT_PROJECT } from '../defaults';
import { accorderPignon, portiquesDuBatiment } from '../frame';
import type { ProjectParams } from '../project';
import { sansObjet } from '../sansObjet';
import { validateProject } from '../validate';

const f = DEFAULT_PROJECT.frame;
const erreursDe = (p: ProjectParams): string[] => validateProject(p).filter((i) => i.level === 'erreur').map((i) => i.path);
const erreurs = (frame: typeof f): string[] => erreursDe({ ...DEFAULT_PROJECT, frame });

describe('portique de pignon distinct', () => {
  // ⚠ Cocher la case suspendait le dessin : le profil gardé pour les pignons, un IPE 300,
  // n'a pas la hauteur des poteaux en IPE 400, et les lisses n'y tiendraient plus dans un plan.
  it('part du poteau courant quand le profil gardé n’a pas sa hauteur', () => {
    const coche = { ...f, distinctGableFrame: true, gableColumnProfile: 'IPE 300', gableRafterProfile: 'IPE 270' };
    expect(erreurs(coche)).toEqual(['frame.gableColumnProfile']);
    const accorde = accorderPignon(coche);
    expect(accorde.gableColumnProfile).toBe(f.columnProfile);
    expect(accorde.gableRafterProfile).toBe('IPE 270');
    expect(erreurs(accorde)).toEqual([]);
  });

  it('garde un profil différent de même hauteur', () => {
    const p = { ...f, distinctGableFrame: true, columnProfile: 'HEB 300', gableColumnProfile: 'IPE 300' };
    expect(accorderPignon(p)).toEqual(p);
  });

  it('ne touche à rien quand les pignons sont ceux du bâtiment', () => {
    expect(accorderPignon(f)).toEqual(f);
  });
});

describe('les portiques que l’on nomme', () => {
  const distinct = { ...f, columnProfile: 'HEB 300', rafterProfile: 'IPE 360', distinctGableFrame: true, gableColumnProfile: 'IPE 300', gableRafterProfile: 'IPE 270' };
  const [courant, pignon] = [{ poteau: 'HEB 300', traverse: 'IPE 360' }, { poteau: 'IPE 300', traverse: 'IPE 270' }];
  const de = (frame: typeof f, nBays = 5): ReturnType<typeof portiquesDuBatiment> => portiquesDuBatiment({ frame, grid: { nBays } });

  it('le pignon s’ajoute aux portiques courants quand il a ses profils', () => {
    expect(de(distinct)).toEqual({ courant, pignon });
    expect(de({ ...distinct, distinctGableFrame: false })).toEqual({ courant, pignon: null });
  });

  it('coché, mais des mêmes profils, il ne se nomme pas à part', () => {
    const memes = { ...distinct, gableColumnProfile: 'HEB 300', gableRafterProfile: 'IPE 360' };
    expect(de(memes)).toEqual({ courant, pignon: null });
    // Sous une ferme, le profil de traverse ne pose rien : seuls les poteaux comptent.
    expect(de({ ...memes, enabled: false, gableRafterProfile: 'IPE 270' }).pignon).toBeNull();
  });

  it('d’une seule travée, les deux portiques sont ceux du bâtiment', () => {
    expect(de(distinct, 1)).toEqual({ courant, pignon: null });
  });
});

describe('un bâtiment d’une seule travée n’a pas de portique courant dont distinguer ses pignons', () => {
  const abri = { ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, nBays: 1 } };
  const coche = { ...abri, frame: { ...f, distinctGableFrame: true, gableColumnProfile: 'IPE 400', gableRafterProfile: 'IPE 240' } };

  it('la case restée cochée ne change rien à ce qui se construit', () => {
    // ⚠ Elle relevait tout l'ouvrage de 60 mm, pour aligner ses traverses sur celle d'un portique absent.
    expect(buildProject(coche).members).toEqual(buildProject(abri).members);
    expect(buildProject(coche).plates).toEqual(buildProject(abri).plates);
  });

  it('et aucun de ses réglages n’y a d’objet, pas même son interrupteur', () => {
    for (const c of ['frame.distinctGableFrame', 'frame.gableColumnProfile', 'frame.gableRafterProfile']) expect(sansObjet(c, coche), c).toBe(true);
    const cinq = { ...coche, grid: DEFAULT_PROJECT.grid };
    for (const c of ['frame.distinctGableFrame', 'frame.gableColumnProfile', 'frame.gableRafterProfile']) expect(sansObjet(c, cinq), c).toBe(false);
    // Un poteau de pignon d'une autre hauteur n'y bloque donc rien.
    expect(erreursDe({ ...coche, frame: { ...coche.frame, gableColumnProfile: 'IPE 300' } })).toEqual([]);
  });
});
