import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import type { Hole } from '../../geometry/holes';
import { nombreDeTrace, traceEnTravers } from '../barre/trace';

/**
 * COTES EN TRAVERS — depuis une ligne que l'atelier peut marquer. L'axe d'un I est
 * au milieu de sa hauteur ; le centre de gravité d'une cornière n'est nulle part :
 * la section d'une membrure cotait son trou « 31 depuis l'axe ».
 */

const barre = (profileId: string, trous: readonly Pick<Hole, 'at' | 'through'>[]) => ({
  profileId,
  holes: trous.map((t): Hole => ({ s: 100, d: 14, part: 'aile', from: 'x', ...t })),
});

describe('origine des cotes en travers', () => {
  it('prend l’axe d’un I, de part et d’autre', () => {
    const t = traceEnTravers(barre('IPE 160', [{ at: { y: -20, z: -77 }, through: 'z' }, { at: { y: 20, z: -77 }, through: 'z' }, { at: { y: 0, z: 32 }, through: 'y' }]));
    expect(t).toMatchObject({ origine: { y: 0, z: 0 }, nom: 'l’axe', haut: [], bas: [-20, 20], ame: [32] });
  });

  it('prend le talon d’une cornière', () => {
    const l = getProfile('L 120x120x12');
    if (l.shape !== 'L') throw new Error('cornière attendue');
    const t = traceEnTravers(barre(l.id, [{ at: { y: -l.cy + 6, z: 65 - l.cz }, through: 'y' }]));
    expect(t.nom).toBe('le talon');
    expect(t.ame).toEqual([65]);
  });

  it('prend le dos de l’âme d’un U, et le milieu de sa hauteur', () => {
    const u = getProfile('UPE 180');
    if (u.shape !== 'U') throw new Error('U attendu');
    const t = traceEnTravers(barre(u.id, [{ at: { y: 38 - u.cy, z: 85 }, through: 'z' }, { at: { y: 0, z: -40 }, through: 'y' }]));
    expect(t.nom).toBe('le dos de l’âme');
    expect(t.haut).toEqual([38]);
    expect(t.ame).toEqual([-40]);
  });

  it('prend le dos de l’âme et la face du dessous d’un Z', () => {
    const z = getProfile('Z 200x2.0');
    if (z.shape !== 'Z') throw new Error('Z attendu');
    const t = traceEnTravers(barre(z.id, [{ at: { y: 34 - z.cy, z: -z.cz + 1 }, through: 'z' }, { at: { y: 0, z: 60 - z.cz }, through: 'y' }]));
    expect(t.bas).toEqual([34]);
    expect(t.ame).toEqual([60]);
  });

  it('écrit le demi-millimètre au lieu de l’arrondir d’un seul côté', () => {
    expect([-37.5, 37.5].map(nombreDeTrace)).toEqual(['37,5', '37,5']);
    expect([-20, 20.000001].map(nombreDeTrace)).toEqual(['20', '20']);
  });
});
