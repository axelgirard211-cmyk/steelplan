import { describe, expect, it } from 'vitest';
import { v3 } from '../../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../../model/defaults';
import type { FreeMember } from '../../../model/project';
import { buildProject } from '../../buildProject';
import { retoucher } from './outils';

/** PIÈCES POSÉES LOIN DU BÂTIMENT : D fait 30 m sur 20, au faîtage à 7 m. */
const panne = (id: string, x: number, y: number, z = 0): FreeMember => ({ id, label: '', profile: 'IPE 160', grade: 'S235', start: v3(x, y, z), end: v3(x + 6000, y, z), rotation: 0, role: 'panne' });
const lointaines = (...freeMembers: FreeMember[]): string[] =>
  buildProject({ ...D, freeMembers }).constats.flatMap((c) => (c.nature === 'lointaine' ? [`${c.piece} : ${c.message}`] : []));

const DIT = 'Cette pièce est à plus de 30 m du bâtiment : les plans d’ensemble rapetissent pour la montrer.';

describe('une pièce loin du bâtiment', () => {
  it('se dit, à sa plus grande dimension près', () => {
    expect(lointaines(panne('L1', 0, 51_000), panne('L2', 20_000, 49_000), panne('L3', 0, -29_000), panne('L4', 55_000, 0), panne('L5', 0, 0, 40_000))).toEqual(
      ['L1', 'L4', 'L5'].map((id) => `LIBRE-${id} : ${DIT}`),
    );
  });

  it('se dit de la même façon pour toutes, qu’on ait à les montrer ensemble', () => {
    expect(new Set(lointaines(panne('L1', 0, 50_000), panne('L2', 0, 300_000)).map((x) => x.split(' : ')[1])).size).toBe(1);
  });

  it('se dit aussi d’une barre et d’une tôle du générateur que la main y envoie', () => {
    const au = v3(0, 200_000, 0);
    const m = retoucher(D, { barres: { 'PA-g3-1': { debut: au, fin: au } }, toles: { '2-PG-PLP': { deplacement: au } } });
    const loin = m.constats.filter((c) => c.nature === 'lointaine').map((c) => c.piece);
    // Et de ce qui a suivi la panne : ses échantignolles et ses liernes.
    expect(loin).toEqual(expect.arrayContaining(['PA-g3-1', '2-PG-PLP', 'AT-g2-1~1']));
  });
});
