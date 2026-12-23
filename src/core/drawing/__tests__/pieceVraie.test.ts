import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { cutAngleDeg, memberFrame, type Member } from '../../geometry/member';
import { roundTenth } from '../../math/tolerance';
import { cross, dot } from '../../math/vec3';
import { TEMPLATES } from '../../model/templates';
import { elementsAFabriquer, piecesDeDebit } from '../sheets/element';

/**
 * LE PLAN D'UNE CORNIÈRE DROITE N'EST PAS CELUI DE LA GAUCHE.
 *
 * ⚠ Le modèle décrit la seconde cornière d'une paire dans un repère en miroir.
 * Lues telles quelles, ses cotes redonnent mot pour mot le plan de la première :
 * deux repères, deux planches, et deux fois la même pièce dessinée. L'atelier
 * livrait deux cornières gauches.
 */

const FERME = TEMPLATES.find((t) => t.id === 'ferme-treillis')!.build();
const direct = (m: Member): boolean => {
  const f = memberFrame(m);
  return dot(cross(f.ax, f.ay), f.az) > 0;
};

describe('la pièce qu’on dessine', () => {
  const model = buildProject(FERME);

  it('est toujours vue dans un repère direct', () => {
    expect(model.members.some((m) => m.mirrored)).toBe(true);
    for (const x of piecesDeDebit(model)) expect(direct(x.membre), x.membre.mark).toBe(true);
    for (const e of elementsAFabriquer(model)) for (const m of [e.membre, ...e.pieces]) expect(direct(m), e.repere).toBe(true);
  });

  it('dessine deux cornières différentes pour la gauche et la droite d’une même paire', () => {
    const [a, b] = ['', '']
      .map((_, i) => model.members.filter((m) => m.role === 'membrure-sup')[i]!)
      .map((m) => piecesDeDebit(model).find((x) => x.membre.mark === m.mark)!.membre);
    // L'aplomb du faîtage est au même bout du bâtiment, donc à l'autre bout de la pièce.
    expect(cutAngleDeg(a!, 'start')).toBe(cutAngleDeg(b!, 'end'));
    expect(cutAngleDeg(a!, 'end')).toBe(cutAngleDeg(b!, 'start'));
    expect(cutAngleDeg(a!, 'start')).not.toBe(cutAngleDeg(a!, 'end'));
  });

  it('est celle de la liste de débit, coupe d’origine et coupe d’extrémité dans le même ordre', () => {
    for (const t of TEMPLATES) {
      const p = t.build();
      const m = buildProject(p);
      const debit = new Map(buildBom(p, m).debit.map((l) => [l.mark, l]));
      for (const { membre } of piecesDeDebit(m)) {
        const l = debit.get(membre.mark)!;
        expect([l.angleStart, l.angleEnd], `${t.id} ${membre.mark}`).toEqual([90 - cutAngleDeg(membre, 'start'), 90 - cutAngleDeg(membre, 'end')].map(roundTenth));
      }
    }
  });
});
