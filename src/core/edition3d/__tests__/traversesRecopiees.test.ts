import { beforeAll, describe, expect, it } from 'vitest';
import { colisage, remedesHorsGabarit } from '../../bom/colisage';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import type { StructuralModel } from '../../build/types';
import { runChecks } from '../../checks/index';
import { buildSheets } from '../../drawing/buildSheets';
import type { Sheet } from '../../drawing/sheet';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { getTemplate } from '../../model/templates';
import { copier } from '../copier';
import { effacer } from '../effacer';
import { translation } from '../mouvement';

/**
 * LES TRAVERSES EN DEUX TRONÇONS, TOUTES RECOPIÉES À LA MAIN, au même endroit.
 *
 * ⚠ Leur joint se lisait sur leurs noms, que la copie change. Le rapport prenait celui d'un toit à
 * une pente pour un faîtage, le dossier perdait sa planche, la grue se choisissait sur un tronçon.
 */
const enDeux = (p: ProjectParams): ProjectParams => ({ ...p, connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true } } });

/** File après file, les traverses s'effacent et celles d'une autre file viennent à leur place. */
function recopiees(p: ProjectParams): ProjectParams {
  const { nBays, baySpacing } = p.grid;
  const deLaFile = (f: number): string[] => buildProject(p).members.filter((b) => b.role === 'traverse' && b.id.startsWith(`${f}-`)).map((b) => b.id);
  let q = p;
  let modeles: readonly string[] = deLaFile(0);
  const remplacer = (f: number, de: number): void => {
    q = { ...q, ...effacer(q, buildProject(q), deLaFile(f)) };
    const { freeMembers, retouches3d, crees } = copier(q, buildProject(q), modeles, [translation(v3((f - de) * baySpacing, 0, 0))]);
    q = { ...q, freeMembers, retouches3d };
    if (f === nBays) modeles = crees;
  };
  for (let f = 1; f <= nBays; f++) remplacer(f, 0);
  remplacer(0, nBays);
  return q;
}

interface Cas {
  readonly p: ProjectParams;
  readonly m: StructuralModel;
  readonly planches: readonly Sheet[];
}
const cas = (p: ProjectParams): Cas => {
  const m = buildProject(p);
  return { p, m, planches: buildSheets(m, p, buildBom(p, m)) };
};
const textes = (s: Sheet): string[] => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));

describe('traverses en deux tronçons recopiées à la main', () => {
  let avant: Cas;
  let apres: Cas;
  beforeAll(() => {
    // Sans poutre au vent : une traverse recopiée emporte ses goussets, qui n'ont rien à faire ici.
    const g = getTemplate('auvent-monopente')!.build();
    const p = enDeux({ ...g, bracing: { ...g.bracing, roof: { ...g.bracing.roof, enabled: false } } });
    [avant, apres] = [cas(p), cas(recopiees(p))];
  });

  it('tiennent la place des autres, joints compris', () => {
    expect(apres.m.members.filter((b) => b.role === 'traverse').every((b) => b.id.startsWith('LIBRE-'))).toBe(true);
    for (const k of ['memberCount', 'plateCount', 'boltCount', 'weldCount', 'markCount'] as const) expect(apres.m.stats[k], k).toBe(avant.m.stats[k]);
    expect(apres.m.constats).toEqual([]);
  });

  it('se vérifient à leur joint, qui n’est pas un faîtage', () => {
    const lignes = ({ p, m }: Cas): string[] => runChecks(p, m).assemblages.map((a) => `${a.id} ${a.ratio.toFixed(3)}`).sort();
    expect(lignes(apres)).toEqual(lignes(avant));
    expect(lignes(apres).some((l) => l.startsWith('raccord'))).toBe(true);
  });

  it('gardent la planche de leur joint, et le poids de la traverse entière à lever', () => {
    const joint = ({ planches }: Cas): string | undefined => planches.find((s) => s.id === 'detail-raccord')?.titre;
    expect(joint(avant)).toMatch(/joint de la traverse$/);
    expect(joint(apres)).toBe(joint(avant));
    const levee = ({ planches }: Cas): string | undefined => planches.flatMap(textes).find((t) => t.startsWith('Une traverse, ses deux tronçons'));
    expect(levee(avant)).toBeDefined();
    expect(levee(apres)).toBe(levee(avant));
  });

  it('ne se voient pas conseiller d’être coupées en deux : c’est fait, ou le réglage n’y peut rien', () => {
    const P = DEFAULT_PROJECT;
    const large: ProjectParams = { ...P, grid: { ...P.grid, nBays: 2, span: 60_000 } };
    const remedes = (p: ProjectParams): string => remedesHorsGabarit(colisage(buildProject(p))).join(' ');
    expect(remedes(large)).toContain('en deux tronçons');
    for (const p of [enDeux(large), recopiees(enDeux(large)), recopiees(large)]) {
      expect(remedes(p)).not.toContain('en deux tronçons');
      expect(remedes(p)).toMatch(/TR.* : convoi exceptionnel/);
    }
  });
});
