import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../defaults';
import { accorderPignon } from '../frame';
import { validateProject } from '../validate';

const f = DEFAULT_PROJECT.frame;
const erreurs = (frame: typeof f): string[] =>
  validateProject({ ...DEFAULT_PROJECT, frame }).filter((i) => i.level === 'erreur').map((i) => i.path);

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
