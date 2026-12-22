import { describe, expect, it } from 'vitest';
import { TEMPLATES } from '../../model/templates';
import { buildProject } from '../buildProject';

/**
 * UNE PLATINE SE TRACE AU MILLIMÈTRE — le traceur reporte des millimètres entiers
 * depuis le bord. Une rangée à 122,36 mm de la précédente se lisait « 5 × 122 =
 * 612 » sur le plan, ce qui est faux, et ses trous tombaient à un demi-millimètre
 * de ceux du poteau.
 */

const PLATINES = new Set(['platine-pied', 'platine-tete', 'platine-about', 'gousset-tete']);
const entier = (v: number): boolean => Math.abs(v - Math.round(v)) < 1e-6;

describe('platines au millimètre', () => {
  for (const g of TEMPLATES) {
    it(`${g.id} : bords et trous à des millimètres entiers`, () => {
      const model = buildProject(g.build());
      const fausses = new Set<string>();
      let vues = 0;
      for (const pl of model.plates.filter((x) => PLATINES.has(x.kind))) {
        vues++;
        const [ys, zs] = [pl.outline.map((q) => q.y), pl.outline.map((q) => q.z)];
        const [y0, z1] = [Math.min(...ys), Math.max(...zs)];
        const cotes = [Math.max(...ys) - y0, z1 - Math.min(...zs), ...pl.holes.flatMap((h) => [h.at.y - y0, z1 - h.at.z])];
        const faux = cotes.filter((v) => !entier(v));
        if (faux.length > 0) fausses.add(`${pl.mark} (${pl.kind}) : ${[...new Set(faux.map((v) => v.toFixed(2)))].join(', ')}`);
      }
      expect(vues).toBeGreaterThan(0);
      expect([...fausses]).toEqual([]);
    });
  }
});
