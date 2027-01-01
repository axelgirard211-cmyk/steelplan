import { describe, expect, it } from 'vitest';
import type { Member } from '../../geometry/member';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { TEMPLATES } from '../../model/templates';
import { buildProject } from '../buildProject';
import { abreger, employes } from '../employes';

const barre = (profileId: string, role: Member['role'] = 'poteau', grade = 'S235'): Member => ({ ...(buildProject(DEFAULT_PROJECT).members[0] as Member), profileId, role, grade } as Member);

describe('ce qu’une charpente emploie', () => {
  it('cite le plus répandu d’abord, et dans l’ordre des tailles à égalité', () => {
    const l = [barre('IPE 400'), barre('HEA 300'), barre('HEA 300'), barre('IPE 80'), barre('IPE 360', 'traverse')];
    expect(employes(l, ['poteau'])).toEqual(['HEA 300', 'IPE 80', 'IPE 400']);
    expect(employes(l, ['poteau', 'traverse'], (m) => m.grade)).toEqual(['S235']);
    expect(employes(l, ['panne'])).toEqual([]);
  });

  it('sans retouche, chaque gabarit emploie les profils de ses réglages', () => {
    for (const t of TEMPLATES) {
      const p = t.build();
      const { members } = buildProject(p);
      expect(employes(members, ['poteau']), t.id).toEqual([p.frame.columnProfile]);
      expect(employes(members, ['traverse']), t.id).toEqual(p.frame.enabled ? [p.frame.rafterProfile] : []);
      expect(employes(members, ['membrure-sup']), t.id).toEqual(p.truss.enabled ? [p.truss.topChordProfile] : []);
      expect(employes(members, ['panne']), t.id).toEqual(p.secondary.purlins.enabled ? [p.secondary.purlins.profile] : []);
    }
  });

  it('abrège une longue liste en disant combien elle en tait', () => {
    expect(abreger(['a', 'b', 'c', 'd'])).toEqual(['a', 'b', 'c', 'd']);
    expect(abreger(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c', '2 autres']);
    expect(abreger([])).toEqual([]);
  });
});
