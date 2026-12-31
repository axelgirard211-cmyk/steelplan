import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import type { Hole } from '../../geometry/holes';
import { entraxeDesBoulons, holeDiameter } from '../../model/connections';
import { TEMPLATES } from '../../model/templates';
import { buildProject } from '../buildProject';

/**
 * TRUSQUINAGE AU MILLIMÈTRE — une file de trous se trace depuis l'axe ou la rive
 * d'une semelle, le talon d'une cornière, le dos de l'âme d'un U ou d'un C. À
 * 19,5 mm de l'axe dans une semelle de 82, la chaîne de cotes « 22, 39, 22 » en
 * faisait 83, et la section écrivait « 19 » d'un côté et « 20 » de l'autre.
 */

const entier = (v: number): boolean => Math.abs(v - Math.round(v)) < 1e-6;

/** Distances de la file aux lignes d'où on peut la tracer. */
function auTrace(pr: Profile, h: Hole): number[] {
  if (h.through === 'y') return [h.at.z + (pr.shape === 'L' ? pr.cz : 0)];
  if (pr.shape === 'I') return [h.at.y, pr.b / 2 - h.at.y];
  return [h.at.y + (pr.shape === 'L' || pr.shape === 'U' || pr.shape === 'C' || pr.shape === 'Z' ? pr.cy : 0)];
}

describe('trusquinage au millimètre', () => {
  for (const g of TEMPLATES) {
    it(`${g.id} : chaque file de trous à un millimètre entier de sa ligne de trace`, () => {
      const fausses = new Map<string, Set<string>>();
      let vues = 0;
      for (const m of buildProject(g.build()).members) {
        for (const h of m.holes) {
          vues++;
          const d = auTrace(getProfile(m.profileId), h);
          if (d.some(entier)) continue;
          const cle = `${m.role} ${m.profileId}, ${h.part}`;
          fausses.set(cle, (fausses.get(cle) ?? new Set()).add((d[0] as number).toFixed(2)));
        }
      }
      expect(vues).toBeGreaterThan(0);
      expect([...fausses].map(([k, v]) => `${k} : ${[...v].join(', ')}`)).toEqual([]);
    });
  }

  it('écarte deux boulons d’au moins trois diamètres de trou, d’un nombre pair de millimètres', () => {
    for (const d of [12, 14, 16, 20, 22, 24, 27, 30] as const) {
      const b = { d, cls: '8.8' } as const;
      const e = entraxeDesBoulons(b);
      expect(e % 2, `M${d}`).toBe(0);
      expect(e).toBeGreaterThanOrEqual(3 * holeDiameter(b));
      expect(e).toBeLessThan(3 * holeDiameter(b) + 2);
    }
  });
});
