import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { getProfile } from '../../catalog/index';
import { runChecks } from '../../checks/index';
import type { Hole } from '../../geometry/holes';
import { DEFAULT_PROJECT as P } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { buildSheets } from '../buildSheets';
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
    expect(t).toMatchObject({ ligne: { y: 0, z: 0, nom: 'l’axe du profil' }, haut: [], bas: [-20, 20], ame: [32] });
  });

  it('prend le talon d’une cornière', () => {
    const l = getProfile('L 120x120x12');
    if (l.shape !== 'L') throw new Error('cornière attendue');
    const t = traceEnTravers(barre(l.id, [{ at: { y: -l.cy + 6, z: 65 - l.cz }, through: 'y' }]));
    expect(t.ligne.nom).toBe('le talon');
    expect(t.ame).toEqual([65]);
  });

  it('prend le dos de l’âme d’un U, et le milieu de sa hauteur', () => {
    const u = getProfile('UPE 180');
    if (u.shape !== 'U') throw new Error('U attendu');
    const t = traceEnTravers(barre(u.id, [{ at: { y: 38 - u.cy, z: 85 }, through: 'z' }, { at: { y: 0, z: -40 }, through: 'y' }]));
    expect(t.ligne.nom).toBe('le dos de l’âme');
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
    expect([-37.5, 37.5, 37.48].map(nombreDeTrace)).toEqual(['37,5', '37,5', '37,5']);
    expect([-20, 20.000001, 133.9, 37.3].map(nombreDeTrace)).toEqual(['20', '20', '134', '37']);
  });
});

describe('plan d’assemblage d’un montant en U', () => {
  const p: ProjectParams = {
    ...P,
    ouvertures: {
      enabled: true,
      profile: 'UPE 160',
      grade: 'S235',
      items: [{ id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 }],
    },
  };
  const model = buildProject(p);
  const montant = model.members.find((m) => m.role === 'chevetre' && getProfile(m.profileId).shape === 'U' && m.assemblage.startsWith('CH1'));
  const planche = buildSheets(model, p, buildBom(p, model), runChecks(p, model)).find((s) => s.id === `fabrication-${montant?.assemblage}`);
  const textes = (planche?.scene.entities ?? []).flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));

  it('cote sa platine depuis le dos de l’âme, qu’on touche', () => {
    // Elle le déborde de 10 vers le passage, et ses deux tiges tombent à 41 et 139 du côté du
    // bardage. Partir du centre de gravité, à 22,7 mm du dos, ne se retrouve pas sur la barre.
    expect(textes).toContain('VUES DE BOUT ET COUPES — cotes depuis le dos de l’âme');
    for (const t of ['10', '41', '139', '190']) expect(textes, t).toContain(t);
  });

  it('le dit dans ses notes', () => {
    expect(textes.join(' ')).toContain('coupes cotées depuis le dos de l’âme');
  });
});
