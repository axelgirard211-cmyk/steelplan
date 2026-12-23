import { describe, expect, it } from 'vitest';
import { v3 } from '../../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../../model/defaults';
import type { FreeMember } from '../../../model/project';
import { deplacer } from '../../../edition3d/mouvoir';
import { translation } from '../../../edition3d/mouvement';
import { buildProject } from '../../buildProject';
import { retoucher } from './outils';

/** PIÈCES POSÉES LOIN DU BÂTIMENT : D fait 30 m sur 20, au faîtage à 7 m. */
const panne = (id: string, x: number, y: number, z = 0): FreeMember => ({ id, label: '', profile: 'IPE 160', grade: 'S235', start: v3(x, y, z), end: v3(x + 6000, y, z), rotation: 0, role: 'panne' });
const lointaines = (...freeMembers: FreeMember[]): string[] =>
  buildProject({ ...D, freeMembers }).constats.flatMap((c) => (c.nature === 'lointaine' ? [`${c.piece} : ${c.message}`] : []));

const DIT = 'Cette pièce est à plus de 30 m du bâtiment : les plans d’ensemble rapetissent pour la montrer.';

describe('une pièce loin du bâtiment', () => {
  it('se dit, à sa plus grande dimension près', () => {
    const seule = (x: number, y: number, z = 0): string[] => lointaines(panne('L1', x, y, z));
    for (const [x, y, z] of [[0, 51_000, 0], [62_000, 0, 0], [0, -31_000, 0], [0, 0, 40_000]] as const) expect(seule(x, y, z), `${x}, ${y}, ${z}`).toEqual([`LIBRE-L1 : ${DIT}`]);
    for (const [x, y] of [[0, 49_000], [58_000, 0], [0, -29_000]] as const) expect(seule(x, y), `${x}, ${y}`).toEqual([]);
  });

  it('se dit de la même façon pour toutes, qu’on ait à les montrer ensemble', () => {
    expect(new Set(lointaines(panne('L1', 0, 55_000), panne('L2', 0, 300_000)).map((x) => x.split(' : ')[1])).size).toBe(1);
  });

  it('se dit aussi d’une barre et d’une tôle du générateur que la main y envoie', () => {
    const au = v3(0, 200_000, 0);
    const m = retoucher(D, { barres: { 'PA-g3-1': { debut: au, fin: au } }, toles: { '2-PG-PLP': { deplacement: au } } });
    const loin = m.constats.filter((c) => c.nature === 'lointaine').map((c) => c.piece);
    // Et de ce qui a suivi la panne : ses échantignolles et ses liernes.
    expect(loin).toEqual(expect.arrayContaining(['PA-g3-1', '2-PG-PLP', 'AT-g2-1~1']));
  });

  it('se dit d’une barre dont un seul bout est parti', () => {
    expect(lointaines({ ...panne('L1', 0, 0), end: v3(0, 200_000, 0) })).toEqual([`LIBRE-L1 : ${DIT}`]);
  });

  it('ne se dit d’aucune quand c’est tout le bâtiment qu’on a déplacé', () => {
    const m = buildProject(D);
    const n = buildProject({ ...D, ...deplacer(D, m, [...m.members, ...m.plates, ...m.haunches].map((x) => x.id), translation(v3(0, 200_000, 0))) });
    expect(Math.min(...n.members.map((b) => b.start.y))).toBeGreaterThan(190_000);
    expect(n.constats).toEqual([]);
  });
});
