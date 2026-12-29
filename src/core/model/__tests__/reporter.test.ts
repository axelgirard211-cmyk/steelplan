import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT as D } from '../defaults';
import type { ProjectParams } from '../project';
import { reporterChangements } from '../reporter';

/*
 * CE QU'UN CALCUL A CHANGÉ, reporté sur le projet tel qu'il est quand on l'accepte.
 *
 * ⚠ Une proposition de dimensionnement s'appliquait champ par champ : le joint de traverse et
 * les profils de pignon, ajoutés depuis, étaient proposés, vérifiés, puis oubliés.
 */

const propose: ProjectParams = {
  ...D,
  frame: { ...D.frame, columnProfile: 'IPE 360', gableRafterProfile: 'IPE 300' },
  connections: { ...D.connections, splice: { ...D.connections.splice, thickness: 25, bolt: { d: 24, cls: '10.9' } } },
};

describe('reporter ce qu’un calcul a changé', () => {
  it('reprend tout ce qui a changé, où que ce soit', () => {
    expect(reporterChangements(D, propose, D)).toEqual(propose);
  });

  it('garde ce qui a été saisi pendant le calcul', () => {
    const entreTemps: ProjectParams = {
      ...D,
      meta: { ...D.meta, nom: 'Hangar Martin' },
      grid: { ...D.grid, nBays: 7 },
      frame: { ...D.frame, grade: 'S355' },
      ouvertures: { ...D.ouvertures, items: [{ id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 1000, largeur: 4000, hauteur: 4000, allege: 0 }] },
    };
    const r = reporterChangements(D, propose, entreTemps);
    expect(r.frame).toEqual({ ...propose.frame, grade: 'S355' });
    expect(r.connections).toEqual(propose.connections);
    for (const cle of ['meta', 'grid', 'ouvertures'] as const) expect(r[cle], cle).toBe(entreTemps[cle]);
  });

  it('remplace une liste entière, sans la mêler à l’ancienne', () => {
    const travees = (l: readonly number[]): ProjectParams => ({ ...D, bracing: { ...D.bracing, roof: { ...D.bracing.roof, bays: [...l] } } });
    expect(reporterChangements(travees([0, 4]), travees([1]), travees([0, 4])).bracing.roof.bays).toEqual([1]);
    expect(reporterChangements(travees([0, 4]), travees([0, 4]), travees([2, 3])).bracing.roof.bays).toEqual([2, 3]);
  });

  it('rend le projet lui-même quand le calcul n’a rien changé', () => {
    // La proposition revient d'un autre fil : égale, mais jamais identique.
    expect(reporterChangements(D, JSON.parse(JSON.stringify(D)) as ProjectParams, D)).toBe(D);
  });
});
