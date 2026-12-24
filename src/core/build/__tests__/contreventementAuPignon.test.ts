import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { memberFrame, type Member } from '../../geometry/member';
import { cross, dot, normalize, sub } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import { roofNormal, roofZ } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { isValid, validateProject } from '../../model/validate';
import { buildProject } from '../buildProject';

/**
 * CONTREVENTEMENTS SUR UN PORTIQUE DE PIGNON QUI A SES PROPRES PROFILS.
 *
 * ⚠ Sa traverse, plus basse, est relevée pour aligner son dessus sur les autres : la poutre au
 * vent, dans le plan des traverses courantes, passait sous son axe. Au-delà de 100 mm, plus rien
 * ne la recevait : le tube s'arrêtait en l'air, sans gousset ni message.
 */
const avec = (rafterProfile: string, gableRafterProfile: string, patch: Partial<ProjectParams> = {}): ProjectParams => ({
  ...D,
  frame: {
    ...D.frame,
    columnProfile: 'HEB 300',
    rafterProfile,
    distinctGableFrame: true,
    gableColumnProfile: 'HEB 300',
    gableRafterProfile,
    haunch: { ...D.frame.haunch, enabled: true, depth: 700, length: 2000 },
  },
  ...patch,
});
const enK = (p: ProjectParams): ProjectParams => ({ ...p, bracing: { ...p.bracing, roof: { ...p.bracing.roof, shape: 'k' } } });
const enDeux = (p: ProjectParams): ProjectParams => ({ ...p, connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true } } });

const CAS: readonly (readonly [nom: string, p: ProjectParams])[] = [
  ['IPE 360, pignon en IPE 300', avec('IPE 360', 'IPE 300')],
  ['IPE 600, pignon en IPE 300', avec('IPE 600', 'IPE 300')],
  ['IPE 600, pignon en IPE 270', avec('IPE 600', 'IPE 270')],
  ['IPE 330, pignon en IPE 500', avec('IPE 330', 'IPE 500')],
  ['IPE 600, pignon en IPE 300, poutre au vent en K', enK(avec('IPE 600', 'IPE 300'))],
  ['IPE 600, pignon en IPE 300, traverses en deux tronçons', enDeux(avec('IPE 600', 'IPE 300'))],
  ['IPE 600, pignon en IPE 300, à une pente', avec('IPE 600', 'IPE 300', { grid: { ...D.grid, roofType: 'monopente' } })],
  ['IPE 600, pignon en IPE 300, une seule travée', avec('IPE 600', 'IPE 300', { grid: { ...D.grid, nBays: 1 } })],
];

describe.each(CAS)('contreventements — %s', (_, p) => {
  const m = buildProject(p);
  const parId = new Map(m.members.map((x) => [x.id, x]));
  const tubes = m.members.filter((x) => x.role === 'contreventement');

  it('le projet est recevable', () => {
    expect(isValid(validateProject(p))).toBe(true);
    expect(tubes.length).toBeGreaterThan(0);
  });

  it('chaque diagonale est attachée à ses deux bouts', () => {
    for (const t of tubes) expect(m.plates.filter((pl) => pl.kind === 'plat-tube' && pl.porteur === t.id).length, t.id).toBe(2);
  });

  it('chaque gousset est soudé sur le plat de l’âme, ou sur la semelle', () => {
    for (const g of m.plates.filter((pl) => pl.kind === 'gousset-cv')) {
      const appui = parId.get(g.porteur ?? '') as Member;
      const pr = getProfile(appui.profileId);
      if (pr.shape !== 'I') throw new Error(pr.id);
      const f = memberFrame(appui);
      const n = normalize(cross(g.u, g.v));
      const plan = Math.abs(dot(sub(g.origin, appui.start), n)) + g.thickness / 2;
      expect(plan, `${g.id} sur ${appui.id}`).toBeLessThanOrEqual(Math.abs(dot(n, f.az)) > 0.9 ? pr.h / 2 - pr.tf - pr.r : pr.b / 2);
    }
  });

  it('la poutre au vent reste sous les pannes', () => {
    const h = getProfile(p.frame.rafterProfile).h;
    for (const t of tubes.filter((x) => x.id.startsWith('CVT'))) {
      for (const q of [t.start, t.end]) {
        const n = roofNormal(p.grid, (t.start.y + t.end.y) / 2);
        const auDessus = (q.z - roofZ(p.grid, q.y)) * n.z;
        expect(auDessus + getProfile(t.profileId).h / 2, t.id).toBeLessThan(h / 2);
      }
    }
  });
});
