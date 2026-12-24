import { describe, expect, it } from 'vitest';
import { listerBoulons, diametreNominal } from '../../build/bolts';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { buildSheets } from '../../drawing/buildSheets';
import { boulonsDe, changerTout, effacerTout } from '../../edition3d/ensemble';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { Retouche } from '../../edition3d/carnet';
import type { ProjectParams } from '../../model/project';
import { buildBom } from '../index';
import { lotsDeTiges, scellements } from '../scellements';

/**
 * CE QUI SE COMMANDE ET SE SCELLE une fois la main passée.
 *
 * ⚠ Les trous d'une platine de pied portés à Ø37, la 3D et le détail montraient des tiges M30 ;
 * la liste de boulonnerie en commandait des M24, et le plan du maçon en scellait autant.
 */

const M = buildProject(D);
const ANCRAGES = [...boulonsDe(M)].filter(([, b]) => b.kind === 'ancrage');
const duPied = (platine: string): string[] => ANCRAGES.filter(([, b]) => b.pieces.includes(platine)).map(([id]) => id);
const avec = (r: Retouche): ProjectParams => ({ ...D, freeMembers: r.freeMembers, retouches3d: r.retouches3d });
const liste = (p: ProjectParams, piece: 'ancrage' | 'ecrou'): [number, string][] =>
  buildBom(p, buildProject(p))
    .bolts.filter((l) => l.piece === piece)
    .map((l) => [l.count, l.designation]);

/** Les planches de fondations et de pied, et ce qu'on y lit. */
function planches(p: ProjectParams): { ids: string[]; textes: string } {
  const m = buildProject(p);
  const s = buildSheets(m, p, buildBom(p, m), runChecks(p, m)).filter((x) => x.kind === 'fondations' || x.id === 'detail-pied');
  expect(s.filter((x) => /null|NaN|Infinity/.test(JSON.stringify(x.scene.entities))).map((x) => x.id)).toEqual([]);
  return { ids: s.map((x) => x.id), textes: s.flatMap((x) => x.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []))).join(' ¦ ') };
}

describe('tiges d’ancrage', () => {
  it('ont le diamètre qu’appelle leur trou, à la commande comme au scellement', () => {
    const p = avec(changerTout(D, M, duPied('0-PG-PLP'), { percage: 37 }));
    expect(liste(p, 'ancrage')).toEqual([
      [12, 'Tige d’ancrage M24×593 4.6'],
      [44, 'Tige d’ancrage M24×603 4.6'],
      [4, 'Tige d’ancrage M30×615 4.6'],
    ]);
    const { textes } = planches(p);
    for (const t of ['1 pied de poteau, 4 M30', '11 pieds de poteaux, 4 M24', '4 M30 classe 4.6 par pied', '4 tiges de 615 mm', 'trous Ø37']) expect(textes).toContain(t);
  });

  it('se comptent par diamètre quand un seul trou du pied a changé', () => {
    const p = avec(changerTout(D, M, duPied('0-PG-PLP').slice(0, 1), { percage: 37 }));
    const m = buildProject(p);
    const pied = scellements(m, p).find((t) => t.tige.d === 30)!;
    expect(lotsDeTiges(pied)).toEqual([
      { d: 24, nombre: 3, longueur: 603 },
      { d: 30, nombre: 1, longueur: 615 },
    ]);
    // Tige à tige, le scellement et la commande disent la même chose.
    const scellees = scellements(m, p).flatMap((t) => lotsDeTiges(t).map((l): [number, string] => [l.nombre * t.pieds.length, `Tige d’ancrage M${l.d}×${l.longueur} ${t.tige.classe}`]));
    const total = new Map<string, number>();
    for (const [n, d] of scellees) total.set(d, (total.get(d) ?? 0) + n);
    expect([...total].map(([d, n]) => [n, d]).sort()).toEqual(liste(p, 'ancrage').sort());
    const { textes } = planches(p);
    for (const t of ['3 M24 et 1 M30 classe 4.6 par pied', '3 tiges M24 de 603 mm', '1 tige M30 de 615 mm', 'trous Ø30 et Ø37']) expect(textes).toContain(t);
  });

  it('ôtées d’un pied, n’y sont plus à sceller ; ôtées partout, il reste les charges à donner', () => {
    const un = planches(avec(effacerTout(D, M, duPied('0-PG-PLP'))));
    expect(un.textes).toContain('11 pieds de poteaux, 4 M24');
    expect(un.textes).not.toMatch(/\b0 (M|tige)/);
    const tout = avec(effacerTout(D, M, ANCRAGES.map(([id]) => id)));
    expect(liste(tout, 'ancrage')).toEqual([]);
    expect(planches(tout).ids).toEqual(['detail-pied', 'fondations-charges']);
  });

  it('retrouvent depuis le trou le diamètre du réglage, du M8 au M64', () => {
    for (const d of [8, 12, 14, 16, 20, 22, 24, 27, 30, 36, 42, 48, 64]) {
      const p = { ...D, connections: { ...D.connections, columnBase: { ...D.connections.columnBase, anchorDiameter: d } } };
      const m = buildProject(p);
      const poses = listerBoulons(m.members, m.plates).filter((b) => b.kind === 'ancrage');
      expect([...new Set(poses.map(diametreNominal))], `M${d}`).toEqual([d]);
    }
  });
});

describe('écrous de liernes', () => {
  it('suivent le diamètre du rond posé', () => {
    const [une] = M.members.filter((m) => m.role === 'lierne');
    const n = 4 * M.members.filter((m) => m.role === 'lierne').length;
    expect(liste(D, 'ecrou')).toEqual([[n, 'Écrou HM16 classe 8 + rondelle']]);
    expect(liste(avec(changerTout(D, M, [une!.id], { profil: 'Rond Ø20' })), 'ecrou')).toEqual([
      [n - 4, 'Écrou HM16 classe 8 + rondelle'],
      [4, 'Écrou HM20 classe 8 + rondelle'],
    ]);
    // Une cornière à la place du rond n'a pas de filet.
    expect(liste(avec(changerTout(D, M, [une!.id], { profil: 'L 50x50x5' })), 'ecrou')).toEqual([[n - 4, 'Écrou HM16 classe 8 + rondelle']]);
    expect(liste(avec(effacerTout(D, M, [une!.id])), 'ecrou')).toEqual([[n - 4, 'Écrou HM16 classe 8 + rondelle']]);
  });
});
