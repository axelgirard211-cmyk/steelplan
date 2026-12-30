import { describe, expect, it } from 'vitest';
import { memberFrame, type Member } from '../../geometry/member';
import { add, distance, dot, scale, sub, v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { roofNormal } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { SANS_RETOUCHE_3D } from '../../model/retouches3d';
import { deserializeProject, serializeProject } from '../../io/serialize';
import { buildProject } from '../../build/buildProject';
import { longueurAxe } from '../../build/connections/geom';
import { avecRetouches, piece, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import { boutVisible } from '../barres';
import type { Retouche } from '../carnet';
import { copier } from '../copier';
import { couper, joindre } from '../couper';
import { effacer, rendreAuGenerateur } from '../effacer';
import { deplacer } from '../mouvoir';
import { piecesDe } from '../lexique';
import { translation } from '../mouvement';
import type { Creation } from '../recopie';

const D = DEFAULT_PROJECT;
const M = buildProject(D);
const avec = (p: ProjectParams, r: Retouche): ProjectParams => ({ ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d });
const reussi = (r: Creation | string): Creation => {
  if (typeof r === 'string') throw new Error(`refus : ${r}`);
  return r;
};
const projets = projetsDEpreuve().filter(([nom]) => ['vierge', 'ferme-treillis', 'hangar-agricole, pignon distinct', 'batiment-industriel, monopente'].includes(nom));

describe('couper', () => {
  it.each(projets)('une barre de chaque sorte garde tout ce qui y tient : %s', (_nom, p) => {
    const m = buildProject(p);
    const vus = new Set<string>();
    for (const b of m.members) {
      // Une barre de treillis coupée reçoit un gousset : c'est ce qu'on attend d'elle, et c'est une tôle de plus.
      if (vus.has(b.role) || ['console', 'membrure-inf', 'membrure-sup', 'montant', 'diagonale'].includes(b.role)) continue;
      vus.add(b.role);
      // Au milieu d'une équerre de lisse, la scie passerait dans ses deux trous.
      const r = reussi(couper(p, m, b.id, longueurAxe(b) * (b.role === 'equerre' ? 0.25 : 0.45)));
      const n = buildProject(avec(p, r));
      expect(n.members.length, b.id).toBe(m.members.length + 1);
      for (const k of ['haunchCount', 'plateCount', 'boltCount'] as const) expect(n.stats[k], `${b.id} ${k}`).toBe(m.stats[k]);
      expect(Math.abs(n.stats.massKg - m.stats.massKg), b.id).toBeLessThan(0.4);
      expect(n.constats, b.id).toEqual([]);

      // Recoudre les deux moitiés rend la barre au générateur, sans une ligne de retouche.
      const q = avec(p, r);
      const j = reussi(joindre(q, n, r.crees));
      expect(j.freeMembers, b.id).toEqual([]);
      expect(j.retouches3d, b.id).toEqual(SANS_RETOUCHE_3D);
    }
    expect(vus.size).toBeGreaterThan(5);
  });

  it('met chaque trou et chaque tôle de la main sur le tronçon qui se trouve en face', () => {
    const p = avecRetouches(D, {
      trousDeBarre: { '2-PG': { rebouches: [], ajoutes: [{ s: 700, at: { y: 0, z: 0 }, d: 22, through: 'y' }, { s: 600, at: { y: 0, z: 0 }, d: 22, through: 'y', depuis: 'fin' }] } },
      tolesLibres: [{ id: 'T1', nature: 'libre', nuance: 'S235', epaisseur: 10, contour: [{ y: -50, z: -50 }, { y: 50, z: -50 }, { y: 50, z: 50 }, { y: -50, z: 50 }], trous: [], porteur: '2-PG', origine: v3(-900, 0, 200), u: v3(1, 0, 0), v: v3(0, 0, 1), depuis: 'fin', libelle: 'oreille' }],
      souduresLibres: [{ id: 'S1', type: 'angle', gorge: 4, longueur: 80, continu: true, entre: ['2-PG', 'TOLE-T1'], at: v3(0, 0, 5000) }],
    });
    const m = buildProject(p);
    const r = reussi(couper(p, m, '2-PG', 2500));
    const n = buildProject(avec(p, r));
    const [bas, haut] = r.crees.map((id) => piece(n.members, id));
    const deLaMain = (id: string): number => piece(n.members, id).holes.filter((h) => h.from === 'à la main').length;
    expect([deLaMain(bas?.id ?? ''), deLaMain(haut?.id ?? '')]).toEqual([1, 1]);
    const [t0, t1] = [piece(m.plates, 'TOLE-T1'), piece(n.plates, 'TOLE-T1')];
    expect(t1.porteur).toBe(haut?.id);
    expect(distance(t0.origin, t1.origin)).toBeLessThan(0.01);
    expect(n.welds.find((w) => w.id === 'CORDON-S1')?.between).toEqual([haut?.id, 'TOLE-T1']);
    expect(n.constats).toEqual([]);
  });

  it('emporte ce qu’on avait changé des platines, et le rend en recousant', () => {
    const p = avecRetouches(D, { toles: { '2-PG-PLP': { epaisseur: 30 } } });
    const r = reussi(couper(p, buildProject(p), '2-PG', 2500));
    const n = buildProject(avec(p, r));
    expect(piece(n.plates, `${r.crees[0]}-PLP`).thickness).toBe(30);
    expect(Object.keys(r.retouches3d.toles)).toEqual([`${r.crees[0]}-PLP`]);
    const j = reussi(joindre(avec(p, r), n, r.crees));
    expect(j.retouches3d.toles).toEqual({ '2-PG-PLP': { epaisseur: 30 } });
  });

  it('ne scelle pas la moitié haute d’un poteau, ni ne referme une coupe sur le nœud voisin', () => {
    const l = longueurAxe(piece(M.members, '2-PG'));
    const r = reussi(couper(D, M, '2-PG', l - 400));
    const n = buildProject(avec(D, r));
    const [bas, haut] = r.crees as [string, string];
    expect(n.plates.filter((pl) => pl.kind === 'platine-pied' && [bas, haut].includes(pl.porteur ?? '')).map((pl) => pl.porteur)).toEqual([bas]);
    expect(distance(piece(n.members, bas).end, piece(n.members, haut).start)).toBeLessThan(0.01);
  });

  it('retire le tronçon compris entre deux points', () => {
    const r = reussi(couper(D, M, 'PA-g1-1', 1500, 3500));
    const n = buildProject(avec(D, r));
    const [a, b] = r.crees.map((id) => piece(n.members, id));
    expect(distance(a?.end ?? v3(0, 0, 0), b?.start ?? v3(0, 0, 0))).toBeCloseTo(2000, 3);
  });

  it('refuse de couper au ras d’un bout, ou dans la longueur d’un jarret', () => {
    expect(couper(D, M, '2-PG', 5)).toBe('bout');
    expect(couper(D, M, '2-TG', 900)).toBe('jarret');
  });

  /*
   * Un poteau monte au-dessus du croisement de son axe avec la traverse, une membrure de ferme
   * traverse le poteau : la scie peut passer au-delà du point de travail de la barre.
   */
  it.each([
    ['la tête d’un poteau', 'vierge', '2-PG', 'end'],
    ['le bout d’une membrure de ferme', 'ferme-treillis', '0-MIa', 'start'],
  ] as const)('coupe %s au-delà de son nœud : chacun garde son bout et son sens, et se recoud', (_quoi, nom, id, bout) => {
    const p0 = projets.find(([n]) => n === nom)?.[1] as ProjectParams;
    const m = buildProject(p0);
    const b = piece(m.members, id);
    const { ax } = memberFrame(b);
    const s = (q: Member['start']): number => dot(sub(q, b.start), ax);
    const [a, z] = [s(boutVisible(b, 'start')), s(boutVisible(b, 'end'))];
    const scie = bout === 'end' ? z - 90 : a + 90;
    expect(bout === 'end' ? scie > longueurAxe(b) : scie < 0).toBe(true);
    const r = reussi(couper(p0, m, id, scie));
    const p = avec(p0, r);
    const n = buildProject(p);
    const [un, deux] = r.crees.map((c) => piece(n.members, c)) as [Member, Member];
    for (const [x, de, vers] of [[un, a, scie], [deux, scie, z]] as const) {
      expect(dot(memberFrame(x).ax, ax)).toBeGreaterThan(0.999999);
      expect([s(boutVisible(x, 'start')), s(boutVisible(x, 'end'))]).toEqual([expect.closeTo(de, 1), expect.closeTo(vers, 1)]);
    }
    const j = reussi(joindre(p, n, r.crees));
    expect([j.freeMembers, j.retouches3d]).toEqual([[], SANS_RETOUCHE_3D]);
  });

  it('ne scie pas une diagonale dans la fente de son plat, et n’en ramène pas la moitié au gousset', () => {
    const plat = M.plates.find((pl) => pl.kind === 'plat-tube') as (typeof M.plates)[number];
    const b = piece(M.members, plat.porteur ?? '');
    expect(couper(D, M, b.id, 60)).toBe('bout');
    const r = reussi(couper(D, M, b.id, 180));
    const n = buildProject(avec(D, r));
    const longue = piece(n.members, r.crees[1] ?? '');
    expect(dot(sub(boutVisible(longue, 'start'), b.start), memberFrame(b).ax)).toBeCloseTo(180, 0);
  });

  it('emmène l’échantignolle, le jarret et la diagonale restés sur la moitié que l’on déplace', () => {
    const r = reussi(couper(D, M, '2-TG', 5000));
    const p = avec(D, r);
    const m = buildProject(p);
    const [moitie] = r.crees as [string, string];
    const portees = m.members.filter((b) => b.role === 'attache' && b.porteur === moitie).length;
    expect(portees).toBeGreaterThan(1);
    const n = buildProject(avec(p, deplacer(p, m, [moitie], translation(v3(0, 0, 3000)))));
    expect(n.members.filter((b) => b.role === 'attache' && b.porteur === moitie).length).toBe(portees);
    expect(n.haunches.filter((h) => h.porteur === moitie).length).toBe(1);
    expect(n.members.length).toBe(m.members.length);
  });
});

describe('joindre', () => {
  it('fait une panne continue de deux travées, boulonnée sur l’appui du milieu', () => {
    const r = reussi(joindre(D, M, ['PA-g1-1', 'PA-g1-2']));
    const n = buildProject(avec(D, r));
    const [id] = r.crees as [string];
    expect(longueurAxe(piece(n.members, id))).toBeCloseTo(2 * D.grid.baySpacing, 3);
    // Mêmes échantignolles, mêmes boulons, une barre de moins.
    expect(n.members.length).toBe(M.members.length - 1);
    expect(n.stats.boltCount).toBe(M.stats.boltCount);
    expect(n.constats).toEqual([]);
  });

  it('ne la boulonne qu’une fois sur l’appui du milieu, quand une autre échantignolle y passe aussi', () => {
    const r = reussi(joindre(D, M, ['PA-g1-1', 'PA-g1-2']));
    const [id] = r.crees as [string];
    const p = avec(D, r);
    const m = buildProject(p);
    const versant = ((n) => v3(0, n.z, -n.y))(roofNormal(D.grid, 100));
    const boulons = (q: StructuralModel): string[] => piece(q.members, id).holes.map((h) => `${h.from} ${h.s.toFixed(1)} ${h.at.y.toFixed(1)}`);
    for (const d of [110, -110]) {
      const n = buildProject(avec(p, copier(p, m, ['AT-g0-2'], [translation(add(v3(30, 0, 0), scale(versant, d)))])));
      expect(n.members.length).toBe(m.members.length + 1);
      expect(boulons(n), `à ${d} mm`).toEqual(boulons(m));
    }
  });

  it('fait une lisse continue, boulonnée des deux côtés du poteau du milieu', () => {
    const l = M.members.filter((b) => b.role === 'lisse' && Math.abs(b.start.y - b.end.y) < 1 && b.start.y < 1);
    const a = l.find((b) => b.start.x > 1 && l.some((c) => distance(b.end, c.start) < 1));
    const suite = l.find((c) => a && distance(a.end, c.start) < 1);
    const r = reussi(joindre(D, M, [a?.id ?? '', suite?.id ?? '']));
    const n = buildProject(avec(D, r));
    expect(n.stats.boltCount).toBe(M.stats.boltCount);
    expect(n.members.length).toBe(M.members.length - 1);
  });

  it('refuse deux barres qui ne se prolongent pas, ou de profils différents', () => {
    expect(joindre(D, M, ['2-TG', '2-TD'])).toBe('axe');
    expect(joindre(D, M, ['2-PG', '2-TG'])).toBe('profil');
    expect(joindre(D, M, ['2-PG'])).toBe('nombre');
  });
});

describe('effacer', () => {
  it('emporte ce que la barre portait, et rien d’autre', () => {
    const r = effacer(D, M, ['PA-g3-2']);
    const n = buildProject(avec(D, r));
    expect(M.members.filter((b) => !n.members.some((x) => x.id === b.id)).map((b) => b.role).sort()).toEqual(expect.arrayContaining(['panne']));
    expect(n.members.filter((b) => b.role === 'poteau').length).toBe(M.members.filter((b) => b.role === 'poteau').length);
    expect(n.constats).toEqual([]);
    expect(r.retouches3d.barres).toEqual({ 'PA-g3-2': { efface: true } });
  });

  it('n’efface pas en plus ce qui tombe de soi-même', () => {
    // Un portique entier, pris à la fenêtre : ses échantignolles et ses platines avec lui.
    const l = piecesDe(M).filter((id) => /^2-/.test(id) || /^AT-.*-2$/.test(id));
    const r = effacer(D, M, l);
    expect(Object.keys(r.retouches3d.toles)).toEqual([]);
    expect(Object.keys(r.retouches3d.barres).every((id) => /^2-(PG|PD|TG|TD|CG|CD)$/.test(id))).toBe(true);
    const n = buildProject(avec(D, r));
    expect(l.filter((id) => piecesDe(n).includes(id))).toEqual([]);
  });

  it('retire une pièce ajoutée du projet, avec ce qui est soudé dessus', () => {
    const p: ProjectParams = {
      ...avecRetouches(D, {
        tolesLibres: [{ id: 'T1', nature: 'libre', nuance: 'S235', epaisseur: 10, contour: [{ y: -50, z: -50 }, { y: 50, z: -50 }, { y: 50, z: 50 }], trous: [], porteur: 'LIBRE-L1', origine: v3(500, 0, 100), u: v3(1, 0, 0), v: v3(0, 1, 0), libelle: '' }],
        souduresLibres: [{ id: 'S1', type: 'angle', gorge: 4, longueur: 80, continu: true, entre: ['2-PG', 'LIBRE-L1'], at: v3(0, 0, 0) }],
        trousDeBarre: { 'LIBRE-L1': { rebouches: [], ajoutes: [{ s: 100, at: { y: 0, z: 0 }, d: 18, through: 'y' }] } },
      }),
      freeMembers: [{ id: 'L1', profile: 'IPE 200', grade: 'S235', start: v3(0, 0, 2000), end: v3(3000, 0, 2000), rotation: 0, label: '' }],
    };
    const r = effacer(p, buildProject(p), ['LIBRE-L1']);
    expect(r).toEqual({ freeMembers: [], retouches3d: SANS_RETOUCHE_3D });
  });

  it('efface une platine, un jarret ou un cordon seul', () => {
    const [h] = M.haunches;
    const w = M.welds.find((x) => x.id.startsWith('2-PG-PLP'));
    const r = effacer(D, M, ['2-PG-PLP', h?.id ?? '', w?.id ?? '']);
    const n = buildProject(avec(D, r));
    expect(piecesDe(n)).not.toContain('2-PG-PLP');
    expect(n.haunches.length).toBe(M.haunches.length - 1);
    expect(n.constats).toEqual([]);
  });

  it('rend une pièce au générateur', () => {
    const p = avecRetouches(D, { barres: { '2-PG': { profil: 'IPE 450' }, '3-PG': { efface: true } }, trousDeBarre: { '2-PG': { rebouches: [], ajoutes: [{ s: 900, at: { y: 0, z: 0 }, d: 18, through: 'y' }] } } });
    expect(rendreAuGenerateur(p, buildProject(p), ['2-PG', '3-PG'])).toEqual({ freeMembers: [], retouches3d: SANS_RETOUCHE_3D });
  });
});

describe('ce que la main a fait se relit', () => {
  it('coupes franches comprises', () => {
    const r = reussi(couper(D, M, '2-TG', 5000));
    const p = avec(D, r);
    const lu = deserializeProject(serializeProject(p)).project;
    expect(lu.freeMembers).toEqual(p.freeMembers);
    expect(lu.retouches3d).toEqual(p.retouches3d);
    const memes = (m: StructuralModel): string[] => m.members.map((b) => `${b.id} ${b.assemblage}`);
    expect(memes(buildProject(lu))).toEqual(memes(buildProject(p)));
  });
});
