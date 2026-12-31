import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { compareReperes } from '../../build/marks';
import { TEMPLATES } from '../../model/templates';
import { runChecks } from '../index';

describe('ordre du rapport', () => {
  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s : du plus chargé au moins chargé, et à taux égal dans l’ordre des repères', (_, t) => {
    // ⚠ Les deux potelets symétriques d'un pignon ont le même taux, à la douzième décimale près :
    // c'est elle qui mettait PT3 devant PT1, et MS5 entre MS1 et MS3.
    const p = t.build();
    const { lines, assemblages } = runChecks(p, buildProject(p));
    for (const liste of [lines.map((l) => ({ id: l.mark, ratio: l.ratio })), assemblages]) {
      expect(liste.length).toBeGreaterThan(1);
      for (const [i, b] of liste.entries()) {
        const a = liste[i - 1];
        if (!a) continue;
        if (Math.abs(a.ratio - b.ratio) < 1e-9) expect(compareReperes(a.id, b.id), `${a.id} avant ${b.id}`).toBeLessThan(0);
        else expect(a.ratio, `${a.id} avant ${b.id}`).toBeGreaterThan(b.ratio);
      }
    }
  });
});
