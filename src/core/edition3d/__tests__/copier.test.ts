import { describe, expect, it } from 'vitest';
import { add, distance, scale, v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { roofNormal } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { placeDuTrou } from '../../model/retouches3d';
import { validateProject } from '../../model/validate';
import { buildProject } from '../../build/buildProject';
import { longueurAxe } from '../../build/connections/geom';
import { avecRetouches, piece, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import { copier } from '../copier';
import { piecesDe } from '../lexique';
import { repeter, symetrie, translation } from '../mouvement';
import type { Creation } from '../recopie';

const D = DEFAULT_PROJECT;
const M = buildProject(D);
const TRAVEE = D.grid.baySpacing;
const apres = (p: ProjectParams, r: Creation): StructuralModel => buildProject({ ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d });
const projets = projetsDEpreuve().filter(([nom]) => !nom.includes(',') || /éclissé|pignon distinct/.test(nom));

describe('copier', () => {
  it.each(projets)('double exactement tout le modèle, à côté : %s', (_nom, p) => {
    const m = buildProject(p);
    const loin = Math.max(...m.members.map((b) => b.end.x)) + 20000;
    const r = copier(p, m, piecesDe(m), [translation(v3(loin, 0, 0))]);
    const n = apres(p, r);
    // Le générateur reprend tout : ni platine, ni trou n'est à recopier à la main.
    expect(r.retouches3d.tolesLibres).toEqual([]);
    expect(r.retouches3d.trousDeBarre).toEqual({});
    for (const k of ['memberCount', 'haunchCount', 'plateCount', 'boltCount', 'weldCount'] as const) expect(n.stats[k], k).toBe(2 * m.stats[k]);
    expect(n.stats.massKg).toBeCloseTo(2 * m.stats.massKg, 1);
    // Rien de neuf à dessiner : les mêmes pièces, deux fois plus nombreuses.
    expect(n.stats.markCount).toBe(m.stats.markCount);
    expect(n.constats).toEqual([]);
    expect(validateProject({ ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d })).toEqual(validateProject(p));
  });

  it.each(projets.filter(([nom]) => ['vierge', 'ferme-treillis'].includes(nom)))('garde le repère d’une pièce recopiée seule : %s', (_nom, p) => {
    const m = buildProject(p);
    const vues = new Set<string>();
    for (const b of m.members) {
      if (b.porteur !== null || vues.has(b.assemblage)) continue;
      vues.add(b.assemblage);
      const r = copier(p, m, [b.id], [translation(v3(0, 0, 30000))]);
      const n = apres(p, r);
      const x = piece(n.members, r.crees[0] ?? '');
      expect([x.mark, x.assemblage], b.id).toEqual([piece(n.members, b.id).mark, piece(n.members, b.id).assemblage]);
    }
  });

  it('assemble un portique recopié comme les autres', () => {
    const p = { ...D, grid: { ...D.grid } };
    const l = M.members.filter((b) => b.id.startsWith('2-') && ['poteau', 'traverse', 'console'].includes(b.role)).map((b) => b.id);
    // Au milieu de la travée suivante : aucune panne n'y porte, mais tout le portique se tient.
    const r = copier(p, M, l, [translation(v3(TRAVEE / 2, 0, 0))]);
    const n = apres(p, r);
    const platines = (m: StructuralModel, ids: readonly string[]): string[] => m.plates.filter((pl) => pl.porteur !== null && ids.includes(pl.porteur) && pl.kind !== 'gousset-cv').map((pl) => pl.mark).sort();
    expect(platines(n, r.crees)).toEqual(platines(n, l));
    expect(platines(n, l).length).toBeGreaterThan(6);
  });

  it('partage l’échantignolle d’une panne recopiée dans la travée voisine', () => {
    const pa = piece(M.members, 'PA-g1-1');
    const sans = { ...D, ...avecRetouches(D, { barres: { 'PA-g1-2': { efface: true } } }) };
    const m = buildProject(sans);
    const r = copier(sans, m, ['PA-g1-1'], [translation(v3(TRAVEE, 0, 0))]);
    const n = apres(sans, r);
    const copie = piece(n.members, r.crees[0] ?? '');
    expect(distance(copie.start, add(pa.start, v3(TRAVEE, 0, 0)))).toBeLessThan(0.01);
    // Elle reprend la place de celle qu'on avait effacée : mêmes cornières, mêmes boulons.
    expect(n.members.filter((b) => b.role === 'attache').length).toBe(M.members.filter((b) => b.role === 'attache').length);
    expect(n.stats.boltCount).toBe(M.stats.boltCount);
  });

  it('amène ses échantignolles à une panne recopiée le long du versant', () => {
    const versant = ((n) => v3(0, n.z, -n.y))(roofNormal(D.grid, 100));
    const r = copier(D, M, ['PA-g1-1'], [translation(scale(versant, 700))]);
    const n = apres(D, r);
    const roles = r.crees.map((id) => piece(n.members, id).role).sort();
    expect(roles).toEqual(['attache', 'attache', 'panne']);
    expect(n.stats.boltCount).toBe(M.stats.boltCount + 4);
    expect(n.members.filter((b) => r.crees.includes(b.id) && b.role === 'attache').every((b) => b.porteur !== null)).toBe(true);
  });

  it.each([v3(0, 0, 13), v3(0, 0, -13), v3(0, 15, 0), v3(20, 0, 0)])('laisse à une panne recopiée tout contre elle-même ses échantignolles, et leurs boulons (%o)', (d) => {
    const pour = (m: StructuralModel, id: string): string[] => piece(m.members, id).holes.map((h) => `${h.from} ${h.s.toFixed(0)} ${h.at.y.toFixed(0)}`);
    const r = copier(D, M, ['PA-g8-2'], [translation(d)]);
    const n = apres(D, r);
    for (const id of ['PA-g8-2', 'AT-g7-2', 'AT-g7-3']) expect(pour(n, id), id).toEqual(pour(M, id));
    // La copie se boulonne aux siennes comme l'original aux siennes, et rien d'autre ne s'y boulonne.
    const [panne = '', ...cornieres] = r.crees;
    expect(cornieres).toHaveLength(2);
    expect(new Set(piece(n.members, panne).holes.filter((h) => h.at.z < -50).map((h) => h.from))).toEqual(new Set(cornieres));
    for (const id of cornieres) expect(new Set(pour(n, id)).size, id).toBe(piece(n.members, id).holes.length);
    for (const id of cornieres) expect([...new Set(piece(n.members, id).holes.map((h) => h.from))].filter((x) => x.startsWith('PA')), id).toEqual([]);
  });

  it('ne perce pas deux fois l’échantignolle sur laquelle une seconde panne vient au même endroit', () => {
    // Soixante millimètres plus haut, ses propres cornières seraient en l'air : elle retrouve celles de l'original.
    const r = copier(D, M, ['PA-g8-2'], [translation(v3(0, 0, 60))]);
    expect(r.crees).toHaveLength(1);
    const n = apres(D, r);
    for (const id of ['AT-g7-2', 'AT-g7-3']) expect(piece(n.members, id).holes.length, id).toBe(piece(M.members, id).holes.length);
  });

  it('ne double pas une pièce déjà là', () => {
    // Un réseau de deux travées : le premier portique recopié tombe sur le second.
    const l = M.members.filter((b) => /^[12]-/.test(b.id)).map((b) => b.id);
    const pas = translation(v3(TRAVEE, 0, 0));
    const r = copier(D, M, l, [1, 2].map((n) => repeter(pas, n)));
    const n = apres(D, r);
    expect(n.members.filter((b) => b.role === 'poteau').length).toBe(M.members.filter((b) => b.role === 'poteau').length);
    expect(r.crees).toEqual([]);
    expect(r.doubles).toBeGreaterThan(0);
  });

  it('emporte tout ce que la main avait changé de l’original', () => {
    const l = longueurAxe(piece(M.members, '2-PG'));
    const trou = piece(M.members, '2-PG').holes[0];
    if (!trou) throw new Error('le poteau d’épreuve n’est pas percé');
    const p = avecRetouches(D, {
      barres: { '2-PG': { nuance: 'S355' } },
      toles: { '2-PG-PLP': { epaisseur: 40, nuance: 'S355' } },
      trousDeBarre: { '2-PG': { rebouches: [placeDuTrou(trou, l)], ajoutes: [{ s: 1500, at: { y: 0, z: 0 }, d: 22, through: 'y' }] } },
      soudures: { '2-PG-PLP-SO': { gorge: 9 } },
    });
    const m = buildProject(p);
    const r = copier(p, m, ['2-PG'], [translation(v3(TRAVEE / 2, 0, 0))]);
    const n = apres(p, r);
    const [copie, original] = [piece(n.members, r.crees[0] ?? ''), piece(n.members, '2-PG')];
    expect([copie.grade, copie.mark, copie.assemblage]).toEqual(['S355', original.mark, original.assemblage]);
    expect(copie.holes.length).toBe(original.holes.length);
    expect(piece(n.plates, `${copie.id}-PLP`).thickness).toBe(40);
    expect(piece(n.welds, `${copie.id}-PLP-SO`).throat).toBe(9);
    // Le trou rebouché laisse seul celui de la platine d'en face ; la copie n'ajoute aucune remarque.
    expect(m.constats.map((c) => c.piece)).toEqual(['2-PG-PLA']);
    expect(n.constats).toEqual(m.constats);
  });

  it('retourne une demi-ferme en miroir', () => {
    const milieu = D.grid.span / 2;
    const p = avecRetouches(D, { barres: { '2-TD': { efface: true }, '2-PD': { efface: true }, '2-CD': { efface: true } } });
    const m = buildProject(p);
    const r = copier(p, m, ['2-TG', '2-PG', '2-CG'], [symetrie(v3(0, milieu, 0), v3(0, 1, 0))]);
    const n = apres(p, r);
    // Le portique est refait à l'identique, genoux, pieds et cornières de panne compris.
    const assemblages = (x: StructuralModel): string[] => x.plates.map((pl) => pl.mark).sort();
    expect(assemblages(n)).toEqual(assemblages(M));
    expect(n.members.filter((b) => b.role === 'attache').length).toBe(M.members.filter((b) => b.role === 'attache').length);
    expect(n.stats.boltCount).toBe(M.stats.boltCount);
    expect(n.stats.massKg).toBeCloseTo(M.stats.massKg, 1);
  });
});
