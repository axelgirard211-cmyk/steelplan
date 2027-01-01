import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { memberFrame } from '../../geometry/member';
import { add, distance, dot, normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { listerBoulons } from '../../build/bolts';
import { buildProject } from '../../build/buildProject';
import { longueurAxe, plateFrame } from '../../build/connections/geom';
import { piece } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import type { Retouche } from '../carnet';
import type { Creation } from '../recopie';
import { percer, RefusDePercage, reprendreTrous, trousDe, trousDuBoulon } from '../percer';
import { changer } from '../proprietes';
import { contourImpossible, redessiner, rogner, sommetsDe, tracerBarre, tracerCordon, tracerTole } from '../tracer';

const D = DEFAULT_PROJECT;
const M = buildProject(D);
const avec = (p: ProjectParams, r: Retouche | string | null): ProjectParams => {
  if (r === null || typeof r === 'string') throw new Error(`refus : ${r}`);
  return { ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
};
const cree = (r: Creation | string | null): string => (r !== null && typeof r !== 'string' ? (r.crees[0] ?? '') : '');
const boulons = (m: StructuralModel): number => listerBoulons(m.members, m.plates).length;

/** Une équerre plaquée contre la semelle extérieure d'un poteau, percée avec elle. */
function oreille(p: ProjectParams, m: StructuralModel, id: string, s: number): { readonly p: ProjectParams; readonly centre: Vec3; readonly n: Vec3; readonly tole: string } {
  const b = piece(m.members, id);
  const f = memberFrame(b);
  const face = add(add(b.start, scale(f.ax, s)), scale(f.az, getProfile(b.profileId).h / 2));
  const coin = (x: number, y: number): Vec3 => add(face, add(scale(f.ax, x), scale(f.ay, y)));
  const r = tracerTole(p, m, { sommets: [coin(-60, -70), coin(60, -70), coin(60, 70), coin(-60, 70)], vers: f.az, epaisseur: 10, nuance: 'S235', porteur: null });
  if (typeof r === 'string') throw new Error(r);
  return { p: avec(p, r), centre: add(face, scale(f.ay, 40)), n: f.az, tole: r.crees[0] ?? '' };
}

describe('percer', () => {
  it('traverse d’un trait ce qui est serré ensemble, et le boulon vient de lui-même', () => {
    const { p, centre, n, tole } = oreille(D, M, '2-PG', 3000);
    const m = buildProject(p);
    // Visé sur la face libre de la tôle, comme on la verrait à l'écran.
    const x = percer(p, m, add(centre, scale(n, 10)), n, 18);
    const pr = getProfile(piece(m.members, '2-PG').profileId);
    expect(new Set(x?.trous.map((t) => t.piece))).toEqual(new Set(['2-PG', tole]));
    expect(x?.serrage).toBeCloseTo(10 + (pr.shape === 'I' ? pr.tf : 0), 1);
    const q = buildProject(avec(p, x?.retouche ?? null));
    expect(boulons(q)).toBe(boulons(m) + 1);
    // Et pas l'autre semelle, trois cents millimètres plus loin.
    expect(piece(q.members, '2-PG').holes.length).toBe(piece(m.members, '2-PG').holes.length + 1);
  });

  it('ne perce rien dans le vide, ni dans la longueur de l’âme', () => {
    expect(percer(D, M, v3(-9000, -9000, 0), v3(0, 1, 0), 18)).toBeNull();
    const b = piece(M.members, '2-PG');
    const f = memberFrame(b);
    const axe = add(add(b.start, scale(f.ax, 2000)), scale(f.az, getProfile(b.profileId).h / 2));
    expect(percer(D, M, axe, f.az, 18)).toBeNull();
  });

  it('perce l’âme par son travers', () => {
    const b = piece(M.members, 'PA-g3-1');
    const f = memberFrame(b);
    const x = percer(D, M, add(b.start, scale(f.ax, 1500)), f.ay, 14);
    const q = buildProject(avec(D, x?.retouche ?? null));
    const h = piece(q.members, 'PA-g3-1').holes.find((k) => k.from === 'à la main');
    expect([h?.s, h?.through, h?.d, h?.part]).toEqual([1500, 'y', 14, 'ame']);
  });
});

describe('reprendre un boulon', () => {
  const boulon = listerBoulons(M.members, M.plates).find((b) => b.pieces.includes('2-PG-PLA'));
  const trous = boulon ? trousDuBoulon(D, M, boulon) : [];

  it('retrouve ses trous dans chaque pièce', () => {
    expect(new Set(trous.map((t) => t.piece))).toEqual(new Set(boulon?.pieces));
    for (const t of trous) expect(Math.abs(dot(t.axe, normalize(boulon?.axis ?? t.axe)))).toBeCloseTo(1, 6);
  });

  it('le déplace : les deux perçages ensemble', () => {
    const f = memberFrame(piece(M.members, '2-PG'));
    const pas = scale(f.ax, 15);
    const p = avec(D, reprendreTrous(D, M, trous, { pas }));
    const n = buildProject(p);
    expect(boulons(n)).toBe(boulons(M));
    const attendu = add(boulon?.at ?? v3(0, 0, 0), pas);
    expect(listerBoulons(n.members, n.plates).some((b) => distance(b.at, attendu) < 0.6)).toBe(true);
    expect(n.constats).toEqual([]);
    // Le reprendre une seconde fois ne rebouche rien de plus.
    const deux = trousDuBoulon(p, n, listerBoulons(n.members, n.plates).find((b) => distance(b.at, attendu) < 0.6)!);
    expect(deux.every((t) => t.deLaMain)).toBe(true);
    const q = avec(p, reprendreTrous(p, n, deux, { pas: scale(pas, -1) }));
    expect(boulons(buildProject(q))).toBe(boulons(M));
  });

  it('le retire : les trous se rebouchent', () => {
    const n = buildProject(avec(D, reprendreTrous(D, M, trous, 'reboucher')));
    expect(boulons(n)).toBe(boulons(M) - 1);
    for (const t of trous) expect(trousDe(D, n, t.piece).length).toBe(trousDe(D, M, t.piece).length - 1);
  });

  it('change son diamètre', () => {
    const n = buildProject(avec(D, reprendreTrous(D, M, trous, { d: 26 })));
    expect(boulons(n)).toBe(boulons(M));
    expect(listerBoulons(n.members, n.plates).filter((b) => b.d === 26).length).toBe(1);
  });
});

describe('un trou ne quitte pas le métal de sa pièce', () => {
  const refus = (piece: string, k: number, pas: Vec3): string => {
    const h = trousDe(D, M, piece)[k];
    if (!h) throw new Error(`${piece} n’a pas ce trou`);
    try {
      reprendreTrous(D, M, [h], { pas });
      return 'fait';
    } catch (e) {
      return e instanceof RefusDePercage ? e.message : 'autre erreur';
    }
  };

  it('ni par le côté d’une semelle, ni par le bout d’une barre, ni par le bord d’une tôle', () => {
    const [po, pl] = [piece(M.members, '2-PG'), piece(M.plates, '2-PG-PLA')];
    const { ax, ay } = memberFrame(po);
    expect([15, -15].map((x) => refus('2-PG', 0, scale(ay, x)))).toContain('fait');
    expect(refus('2-PG', 0, scale(ay, 300))).toBe(`Le trou sortirait du métal de ${po.mark}.`);
    expect(refus('2-PG', 0, scale(ax, -20000))).toBe(`Le trou sortirait du métal de ${po.mark}.`);
    expect(refus('2-PG-PLA', 0, scale(plateFrame(pl).u, 900))).toBe(`Le trou sortirait du métal de ${pl.mark}.`);
  });

  it('et ne se perce pas au-delà d’un about scié à la main', () => {
    const p: ProjectParams = { ...D, freeMembers: [{ id: 'L1', profile: 'IPE 200', grade: 'S275', start: v3(0, -8000, 0), end: v3(4000, -8000, 0), rotation: 0, label: '', coupeFin: { retrait: 600, normale: v3(1, 0, 0) } }] };
    const m = buildProject(p);
    const b = piece(m.members, 'LIBRE-L1');
    const sur = (s: number): boolean => percer(p, m, add(add(b.start, scale(memberFrame(b).ax, s)), scale(memberFrame(b).ay, 2.8)), memberFrame(b).ay, 18) !== null;
    expect([sur(3300), sur(3500)]).toEqual([true, false]);
  });
});

describe('tracer', () => {
  it('une barre avec un rôle s’assemble comme les autres', () => {
    const r = tracerBarre(D, { profil: 'IPE 330', nuance: 'S235', start: v3(-4000, 0, 0), end: v3(-4000, 0, 5000), role: 'poteau' });
    const n = buildProject(avec(D, r));
    expect(n.plates.some((pl) => pl.kind === 'platine-pied' && pl.porteur === r?.crees[0])).toBe(true);
    expect(tracerBarre(D, { profil: 'IPE 330', nuance: 'S235', start: v3(0, 0, 0), end: v3(0, 0, 5) })).toBeNull();
  });

  it('une tôle, posée contre la face où on la dessine et soudée sur sa barre', () => {
    const b = piece(M.members, '2-PG');
    const f = memberFrame(b);
    const h = getProfile(b.profileId).h;
    const face = add(add(b.start, scale(f.ax, 3000)), scale(f.az, h / 2));
    const s = [v3(0, 0, 0), v3(0, 0, 200), v3(0, 0, 0)];
    s[0] = add(face, scale(f.ay, -50));
    s[1] = add(face, scale(f.ay, 50));
    s[2] = add(s[1] as Vec3, scale(f.az, 150));
    s.push(add(s[0] as Vec3, scale(f.az, 150)));
    const r = tracerTole(D, M, { sommets: s, vers: f.ax, epaisseur: 8, nuance: 'S355', porteur: '2-PG' });
    const p = avec(D, r);
    const n = buildProject(p);
    const pl = piece(n.plates, cree(r));
    expect([pl.thickness, pl.grade, pl.porteur, pl.outline.length]).toEqual([8, 'S355', '2-PG', 4]);
    // Sa face de dessous est dans le plan tracé.
    expect(Math.abs(dot(sub(pl.origin, face), f.ax))).toBeCloseTo(4, 3);
    expect(n.welds.some((w) => w.between.includes(pl.id))).toBe(true);
    // Elle suit son poteau.
    const g = buildProject({ ...p, grid: { ...p.grid, baySpacing: p.grid.baySpacing + 500 } });
    expect(piece(g.plates, pl.id).origin.x - pl.origin.x).toBeCloseTo(piece(g.members, '2-PG').start.x - b.start.x, 6);
  });

  it('refuse un contour ouvert, aplati ou croisé', () => {
    expect(contourImpossible([{ y: 0, z: 0 }, { y: 1, z: 1 }])).toBe('sommets');
    expect(contourImpossible([{ y: 0, z: 0 }, { y: 50, z: 0 }, { y: 100, z: 0 }])).toBe('aplati');
    // Trente mètres de long, un demi-millimètre de large ; un plat étroit, lui, se découpe.
    expect(contourImpossible([{ y: 0, z: 0 }, { y: 30_000, z: 0 }, { y: 30_000, z: 0.5 }])).toBe('aplati');
    expect(contourImpossible([{ y: 0, z: 0 }, { y: 3000, z: 0 }, { y: 3000, z: 5 }, { y: 0, z: 5 }])).toBeNull();
    expect(contourImpossible([{ y: 0, z: 0 }, { y: 100, z: 90 }, { y: 100, z: 0 }, { y: 0, z: 120 }])).toBe('croise');
    expect(contourImpossible([{ y: 0, z: 0 }, { y: 100, z: 0 }, { y: 100, z: 80 }, { y: 0, z: 80 }])).toBeNull();
  });

  it('un contour redessiné perd les trous qui n’y sont plus', () => {
    const pl = piece(M.plates, '2-PG-PLP');
    const c = pl.outline.map((q) => ({ y: q.y, z: Math.max(q.z, 0) }));
    const n = buildProject(avec(D, redessiner(D, M, pl.id, c)));
    const x = piece(n.plates, pl.id);
    expect(x.outline).toEqual(c);
    expect(x.holes.length).toBeLessThan(pl.holes.length);
    expect(x.holes.every((h) => h.at.z > 0)).toBe(true);
    expect(n.constats).toEqual([]);
  });

  it('rogne une tôle suivant une face, du côté que l’on garde', () => {
    const pl = piece(M.plates, '2-PG-PLP');
    const f = plateFrame(pl);
    const r = rogner(D, M, pl.id, { point: add(pl.origin, scale(f.u, 60)), normale: f.u }, pl.origin);
    const x = piece(buildProject(avec(D, r)).plates, pl.id);
    expect(Math.max(...x.outline.map((q) => q.y))).toBeCloseTo(60, 3);
    expect(sommetsDe(x)).toHaveLength(x.outline.length);
  });

  it('un cordon entre deux pièces', () => {
    const r = tracerCordon(D, M, { type: 'angle', gorge: 5, longueur: 120, continu: true, entre: ['2-PG', '2-PG-PLP'], at: v3(0, 0, 0) });
    const n = buildProject(avec(D, r));
    expect(n.stats.weldMetres).toBeCloseTo(M.stats.weldMetres + 0.12, 6);
    expect(tracerCordon(D, M, { type: 'angle', gorge: 5, longueur: 120, continu: true, entre: ['2-PG', '2-PG'], at: v3(0, 0, 0) })).toBeNull();
  });
});

describe('changer les propriétés', () => {
  it('de plusieurs pièces de sortes différentes, chacune selon ce qu’elle a', () => {
    const [h] = M.haunches;
    const w = M.welds.find((x) => x.id.startsWith('2-PG-PLP'));
    const l = ['2-PG', '2-PG-PLP', h?.id ?? '', w?.id ?? ''];
    const n = buildProject(avec(D, changer(D, M, l, { nuance: 'S355', epaisseur: 32, gorge: 7 })));
    expect(piece(n.members, '2-PG').grade).toBe('S355');
    expect([piece(n.plates, '2-PG-PLP').thickness, piece(n.plates, '2-PG-PLP').grade]).toEqual([32, 'S355']);
    expect(piece(n.haunches, h?.id ?? '').grade).toBe('S355');
    expect(n.welds.find((x) => x.id === w?.id)?.throat).toBe(7);
  });

  it('revenir au profil du générateur n’est plus une retouche', () => {
    const p = avec(D, changer(D, M, ['2-PG'], { profil: 'IPE 450' }));
    expect(Object.keys(p.retouches3d.barres)).toEqual(['2-PG']);
    const q = changer(p, buildProject(p), ['2-PG'], { profil: piece(M.members, '2-PG').profileId });
    expect(q.retouches3d.barres).toEqual({});
  });

  it('une panne ajoutée garde son dessous sur l’échantignolle en changeant de profil', () => {
    const pa = piece(M.members, 'PA-g3-1');
    const r = tracerBarre(D, { profil: pa.profileId, nuance: 'S235', start: add(pa.start, v3(0, 0, 4000)), end: add(pa.end, v3(0, 0, 4000)), role: 'panne' });
    const p = avec(D, r);
    const id = r?.crees[0] ?? '';
    const [a, b] = [buildProject(p), buildProject(avec(p, changer(p, buildProject(p), [id], { profil: 'IPE 270' })))].map((m) => piece(m.members, id));
    const dessous = (x: typeof a): number => dot(x!.start, memberFrame(x!).az) - getProfile(x!.profileId).h / 2;
    expect(dessous(b)).toBeCloseTo(dessous(a), 3);
    expect(longueurAxe(b!)).toBeCloseTo(longueurAxe(a!), 3);
  });

  it('une tôle ajoutée épaissit du côté libre', () => {
    const b = piece(M.members, '2-PG');
    const f = memberFrame(b);
    const face = add(add(b.start, scale(f.ax, 3000)), scale(f.az, getProfile(b.profileId).h / 2));
    const coin = (x: number, y: number): Vec3 => add(face, add(scale(f.ax, x), scale(f.ay, y)));
    const r = tracerTole(D, M, { sommets: [coin(-60, -50), coin(60, -50), coin(60, 50), coin(-60, 50)], vers: f.az, epaisseur: 10, nuance: 'S235', porteur: '2-PG' });
    const p = avec(D, r);
    const id = cree(r);
    const n = buildProject(avec(p, changer(p, buildProject(p), [id], { epaisseur: 20 })));
    expect(dot(sub(piece(n.plates, id).origin, face), f.az)).toBeCloseTo(10, 3);
  });
});
