import { describe, expect, it } from 'vitest';
import { memberFrame } from '../../geometry/member';
import { add, distance, dot, length, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { roofNormal } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { buildProject } from '../../build/buildProject';
import { piece, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import { boutVisible } from '../barres';
import type { Retouche } from '../carnet';
import { piecesDe } from '../lexique';
import { composer, rotation, symetrie, translation, type Mouvement } from '../mouvement';
import { deplacer, etirer } from '../mouvoir';

const D = DEFAULT_PROJECT;
const M = buildProject(D);

const apres = (p: ProjectParams, r: Retouche): StructuralModel => buildProject({ ...p, ...r });
/** Direction qui monte le long du versant gauche. */
const VERSANT = ((n) => v3(0, n.z, -n.y))(roofNormal(D.grid, 100));

/** Plus grand écart entre les abouts obtenus et ceux que le mouvement annonce. */
function ecartDesBarres(avant: StructuralModel, n: StructuralModel, t: (id: string, q: Vec3) => Vec3): { mm: number; piece: string } {
  const parId = new Map(n.members.map((x) => [x.id, x]));
  let pire = { mm: 0, piece: '' };
  for (const b of avant.members) {
    const x = parId.get(b.id);
    for (const bout of ['start', 'end'] as const) {
      const mm = x ? distance(boutVisible(x, bout), t(b.id, boutVisible(b, bout))) : Infinity;
      if (mm > pire.mm) pire = { mm, piece: `${b.id} ${bout}` };
    }
  }
  return pire;
}

const compte = (m: StructuralModel): object => ({
  barres: m.stats.memberCount,
  toles: m.stats.plateCount,
  boulons: m.stats.boltCount,
  cordons: m.stats.weldCount,
  masse: Math.round(m.stats.massKg * 10) / 10,
});

describe('emmener, puis ramener', () => {
  it.each([
    ['glissé', translation(v3(1234.567, -321.1, 87.25)), translation(v3(-1234.567, 321.1, -87.25))],
    ['tourné', rotation(v3(1000, 2000, 0), v3(0, 0, 1), 30), rotation(v3(1000, 2000, 0), v3(0, 0, 1), -30)],
  ] as const)('ne laisse aucune retouche derrière soi : %s', (_, aller, retour) => {
    const p = { ...D, ...deplacer(D, M, piecesDe(M), aller) };
    expect(Object.keys(p.retouches3d.barres).length).toBeGreaterThan(100);
    // ⚠ Deux arrondis au micron laissaient un écart de 0,000 001 mm, et « Retouches » en listait deux cents.
    expect(deplacer(p, buildProject(p), piecesDe(M), retour).retouches3d).toEqual(D.retouches3d);
  });
});

describe('tout le modèle, déplacé à la main', () => {
  const mouvements: readonly (readonly [string, Mouvement])[] = [
    ['glissé', translation(v3(1234.5, -321, 87.25))],
    ['tourné de 30° et retourné', composer(rotation(v3(1000, 2000, 0), v3(0, 0, 1), 30), symetrie(v3(-5000, 0, 0), v3(1, 0, 0)))],
  ];
  const projets = projetsDEpreuve().filter(([nom]) => !nom.includes(',') || /éclissé|pignon distinct/.test(nom));
  it.each(projets)('se retrouve entier ailleurs : %s', (_nom, p) => {
    const m = buildProject(p);
    for (const [quoi, t] of mouvements) {
      const n = apres(p, deplacer(p, m, piecesDe(m), t));
      // Les pièces sont désignées avec ce qui les suit déjà : aucune ne doit bouger deux fois.
      expect(ecartDesBarres(m, n, (_, q) => t.point(q)).mm, quoi).toBeLessThan(0.05);
      expect(compte(n), quoi).toEqual(compte(m));
      expect(n.constats, quoi).toEqual([]);
    }
  });

  it('revient sans laisser de fiche derrière lui', () => {
    const d = v3(250, -1200, 33.3);
    const p1 = { ...D, ...deplacer(D, M, piecesDe(M), translation(d)) };
    const r = deplacer(p1, buildProject(p1), piecesDe(M), translation(scale(d, -1)));
    expect(r.retouches3d).toEqual(D.retouches3d);
    expect(r.freeMembers).toEqual(D.freeMembers);
  });
});

describe('une pièce déplacée', () => {
  it('emmène ce qui se pose sur elle, et rien d’autre', () => {
    const d = scale(VERSANT, 300);
    const n = apres(D, deplacer(D, M, ['PA-g3-1'], translation(d)));
    expect(length(sub(sub(piece(n.members, 'PA-g3-1').start, piece(M.members, 'PA-g3-1').start), d))).toBeLessThan(0.01);
    const bougees = M.members.filter((b) => {
      const x = n.members.find((y) => y.id === b.id);
      return !x || distance(x.start, b.start) + distance(x.end, b.end) > 0.05;
    });
    // La panne, et les liernes qui la traversent. Ses cornières portaient aussi la panne voisine : il s'en ajoute.
    expect(new Set(bougees.map((b) => b.role))).toEqual(new Set(['panne', 'lierne']));
    expect(n.members.filter((b) => b.role === 'attache').length).toBe(M.members.filter((b) => b.role === 'attache').length + 2);
    expect(n.stats.boltCount).toBe(M.stats.boltCount);
  });

  it('n’est pas déplacée deux fois quand on désigne avec elle ce qu’elle emmène', () => {
    const d = v3(400, 0, 0);
    const portique = ['2-PG', '2-PD', '2-TG', '2-TD', '2-CG', '2-CD'];
    const suivantes = M.plates.filter((pl) => pl.porteur !== null && portique.includes(pl.porteur)).map((pl) => pl.id);
    const jarrets = M.haunches.filter((h) => h.porteur !== null && portique.includes(h.porteur)).map((h) => h.id);
    expect(suivantes.length).toBeGreaterThan(6);
    expect(jarrets).toHaveLength(2);
    const [seul, avec] = [portique, [...portique, ...suivantes, ...jarrets]].map((l) => apres(D, deplacer(D, M, l, translation(d)))) as [StructuralModel, StructuralModel];
    for (const id of suivantes) {
      expect(distance(piece(avec.plates, id).origin, piece(seul.plates, id).origin), id).toBeLessThan(0.01);
      expect(distance(piece(avec.plates, id).origin, add(piece(M.plates, id).origin, d)), id).toBeLessThan(0.05);
    }
    expect(avec.haunches.map((h) => h.id)).toEqual(M.haunches.map((h) => h.id));
  });

  it('⚠ garde sur elle la platine que la main y a décalée, quand on la tourne : son écart tourne aussi', () => {
    const pied = M.plates.find((pl) => pl.kind === 'platine-pied' && pl.porteur === '2-PG')?.id ?? '';
    const p: ProjectParams = { ...D, ...deplacer(D, M, [pied], translation(v3(30, 0, 0))) };
    const m = buildProject(p);
    expect(distance(piece(m.plates, pied).origin, piece(M.plates, pied).origin)).toBeCloseTo(30, 6);
    // Un quart de tour sur lui-même : le poteau reste debout, et ses axes changent.
    const n = apres(p, deplacer(p, m, ['2-PG'], rotation(piece(m.members, '2-PG').start, v3(0, 0, 1), 90)));
    const surLui = (x: StructuralModel): Vec3 => {
      const b = piece(x.members, '2-PG');
      const [f, r] = [memberFrame(b), sub(piece(x.plates, pied).origin, b.start)];
      return v3(dot(r, f.ax), dot(r, f.ay), dot(r, f.az));
    };
    expect(distance(surLui(n), surLui(m))).toBeLessThan(0.001);
  });

  it('se détache de sa traverse si c’est un jarret, et y revient d’un « annuler »', () => {
    const h = M.haunches[0];
    if (!h) throw new Error('le projet d’épreuve n’a pas de jarret');
    const r = deplacer(D, M, [h.id], translation(v3(0, 0, -500)));
    const n = apres(D, r);
    expect(n.haunches.some((x) => x.id === h.id)).toBe(false);
    const pose = n.haunches.find((x) => x.id.startsWith('JARRET-'));
    expect(pose && distance(pose.root, add(h.root, v3(0, 0, -500)))).toBeLessThan(0.01);
  });
});

describe('étirer', () => {
  it('allonge les pannes et les lisses d’un portique qu’on écarte', () => {
    const d = v3(500, 0, 0);
    const x0 = piece(M.members, '2-PG').start.x;
    const pieces: string[] = [];
    const bouts: { piece: string; bout: 'start' | 'end' }[] = [];
    // Ce que prend une fenêtre de capture autour du portique 2.
    const dedans = (q: Vec3): boolean => Math.abs(q.x - x0) < 100;
    for (const b of M.members) {
      const [s, e] = [dedans(b.start), dedans(b.end)];
      if (s && e) pieces.push(b.id);
      else if (s || e) bouts.push({ piece: b.id, bout: s ? 'start' : 'end' });
    }
    const n = apres(D, etirer(D, M, { pieces, bouts }, d));
    const t = (_: string, q: Vec3): Vec3 => (dedans(q) ? add(q, d) : q);
    const secondaires = { ...M, members: M.members.filter((b) => b.role !== 'contreventement' && b.role !== 'lierne') };
    expect(ecartDesBarres(secondaires, n, t).mm).toBeLessThan(0.1);
    expect(n.stats.boltCount).toBe(M.stats.boltCount);
    expect(n.constats).toEqual([]);
  });

  it.each([20, 2000])('raccourcit une traverse de %i mm dans son axe, là où on la tire', (mm) => {
    const tr = piece(M.members, '2-TG');
    const ax = scale(sub(tr.end, tr.start), 1 / distance(tr.start, tr.end));
    const n = apres(D, etirer(D, M, { pieces: [], bouts: [{ piece: '2-TG', bout: 'end' }] }, scale(ax, -mm)));
    const x = piece(n.members, '2-TG');
    expect(distance(boutVisible(x, 'end'), add(boutVisible(tr, 'end'), scale(ax, -mm)))).toBeLessThan(0.1);
    // Son autre bout n'a pas bougé.
    expect(distance(boutVisible(x, 'start'), boutVisible(tr, 'start'))).toBeLessThan(0.01);
  });
});
