import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { groupByMark } from '../../build/marks';
import { runChecks } from '../../checks/index';
import { aTracer, traceEnTravers } from '../../drawing/barre/trace';
import { buildSheets } from '../../drawing/buildSheets';
import { cutLengths, memberFrame } from '../../geometry/member';
import { decimal } from '../../math/nombre';
import { add, dot, scale, sub } from '../../math/vec3';
import { TEMPLATES } from '../../model/templates';
import { implantation } from '../implantation';
import { trousDe } from '../percer';

describe('les cotes d’un trou, sur la fiche de sa pièce', () => {
  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s : celles de son plan de débit', (_, t) => {
    const p = t.build();
    const m = buildProject(p);
    const plans = new Map(buildSheets(m, p, buildBom(p, m), runChecks(p, m)).map((s) => [s.id, s]));
    let relus = 0;
    for (const [repere, l] of groupByMark(m.members)) {
      // Le plan est tracé d'après la première barre du repère.
      const b = l[0];
      const plan = plans.get(`debit-${repere}`);
      if (!b || !plan) continue;
      const textes = new Set(plan.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : [])));
      const absents = (l: readonly number[]): string[] => l.map((x) => decimal(x, 0)).filter((x) => !textes.has(x));
      const cotes = b.holes.map((_h, k) => implantation(b, k).a);
      // La seconde cornière d'une paire se débite depuis son autre about.
      const deLAutre = cotes.map((x) => cutLengths(b).horsTout - x);
      expect(absents(b.mirrored ? deLAutre : cotes), repere).toEqual([]);
      // En travers, ce sont les positions que l'atelier trace.
      const { haut, bas, ame } = traceEnTravers(b);
      const tracees = new Set([...haut, ...bas, ...ame]);
      expect(b.holes.map((_h, k) => aTracer(implantation(b, k).b)).filter((x) => !tracees.has(x)), repere).toEqual([]);
      relus += b.holes.length;
    }
    expect(relus).toBeGreaterThan(20);
  });

  it('déplacer un trou de l’écart entre deux cotes l’amène à la seconde', () => {
    const p = TEMPLATES[0]?.build();
    if (!p) throw new Error('aucun projet type');
    const m = buildProject(p);
    const b = m.members.find((x) => x.role === 'poteau' && x.holes.length > 1);
    const [h, suivant] = b ? trousDe(p, m, b.id) : [];
    if (!b || !h || !suivant) throw new Error('un poteau percé est attendu');
    const [i, j] = [implantation(b, 0), implantation(b, 1)];
    const arrivee = add(h.centre, scale(i.versA, j.a - i.a));
    expect(dot(sub(arrivee, suivant.centre), memberFrame(b).ax)).toBeCloseTo(0, 6);
  });
});
