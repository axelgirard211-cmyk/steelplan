import { describe, expect, it } from 'vitest';
import { getProfile } from '../../../catalog/index';
import { memberFrame, sectionPointAt } from '../../../geometry/member';
import { add, distance, dot, length, lerp, scale, sub, v3, type Vec3 } from '../../../math/vec3';
import { deserializeProject, serializeProject } from '../../../io/serialize';
import { DEFAULT_PROJECT } from '../../../model/defaults';
import { roofNormal } from '../../../model/grid';
import { placeDansLaTole, placeDuTrou } from '../../../model/retouches3d';
import type { ProjectParams } from '../../../model/project';
import { validateProject } from '../../../model/validate';
import { listerBoulons } from '../../bolts';
import { buildProject } from '../../buildProject';
import { longueurAxe, plateFrame } from '../../connections/geom';
import type { Plate, StructuralModel } from '../../types';
import { avecRetouches, ecarts, parId, piece, projetsDEpreuve, retoucher } from './outils';

const D = DEFAULT_PROJECT;
const M = buildProject(D);

const relire = (texte: string): ProjectParams => deserializeProject(texte).project;
const boulons = (m: StructuralModel): number => listerBoulons(m.members, m.plates).length;
/** Centre d'un trou de tôle, dans l'espace. */
const trouDeTole = (pl: Plate, i: number): Vec3 => {
  const { u, v } = plateFrame(pl);
  const at = pl.holes[i]?.at ?? { y: NaN, z: NaN };
  return add(pl.origin, add(scale(u, at.y), scale(v, at.z)));
};
/** Direction qui monte le long du versant gauche. */
const VERSANT = ((n) => v3(0, n.z, -n.y))(roofNormal(D.grid, 100));

describe('barres changées à la main', () => {
  it('laissent le modèle tel quel quand il n’y a rien de changé', () => {
    expect(M.constats).toEqual([]);
    const { buildMs: a, ...m } = M;
    const { buildMs: b, ...n } = retoucher(D, {});
    expect(ecarts(m, n)).toEqual([]);
    expect(a + b).toBeGreaterThanOrEqual(0);
  });

  it('emportent ce qui tenait à elles quand on les efface', () => {
    const m = retoucher(D, { barres: { '1-PG': { efface: true }, 'PA-g3-1': { efface: true } } });
    expect(m.members.some((x) => x.id === '1-PG')).toBe(false);
    // Ni platine, ni raidisseur, ni cordon d'un poteau qui n'est plus là.
    const restes = [...m.plates.map((x) => x.id), ...m.welds.flatMap((w) => [w.id, ...w.between])].filter((id) => id.startsWith('1-PG'));
    expect(restes).toEqual([]);
    // Aucun trou ne se réclame d'une pièce disparue.
    const connus = new Set([...m.members, ...m.plates].map((x) => x.id));
    const orphelins = m.members.flatMap((x) => x.holes.map((h) => h.from)).filter((f) => /^(1-PG|PA-g3-1)/.test(f) && !connus.has(f));
    expect(orphelins).toEqual([]);
    expect(m.constats.map((c) => c.nature)).not.toContain('orpheline');
  });

  it('glissent leur échantignolle sous la panne qu’on déplace', () => {
    const d = scale(VERSANT, 300);
    const m = retoucher(D, { barres: { 'PA-g3-1': { debut: d, fin: d } } });
    const pa = piece(m.members, 'PA-g3-1');
    expect(length(sub(sub(pa.start, piece(M.members, 'PA-g3-1').start), d))).toBeCloseTo(0, 6);
    // Une cornière portait les deux pannes voisines ; il en faut maintenant deux.
    const [porteuse] = piece(M.members, 'PA-g3-1').holes.map((h) => h.from).filter((f) => f.startsWith('AT-'));
    const sous = m.members.filter((x) => x.id === porteuse || x.id === `${porteuse}~1`);
    expect(sous).toHaveLength(2);
    expect(length(sub(sub(sous[1]?.start as Vec3, sous[0]?.start as Vec3), d))).toBeCloseTo(0, 6);
    // Autant de boulons de panne qu'avant : la même panne, sur d'autres cornières.
    const trous = (x: StructuralModel): number => piece(x.members, 'PA-g3-1').holes.filter((h) => h.from.startsWith('AT-')).length;
    expect(trous(m)).toBe(trous(M));
    expect(m.constats).toEqual([]);
  });

  it('allongent leur échantignolle quand la panne prise à la place met ses boulons à la suite', () => {
    // ⚠ Une panne en U n'a qu'une file : dans la cornière d'un IPE, longue de 120, le second boulon tombait dans le vide.
    const m = retoucher(D, { barres: { 'PA-g3-1': { profil: 'UPE 160', face: 'bas' } } });
    const trous = piece(m.members, 'PA-g3-1').holes.filter((h) => h.from.startsWith('AT-'));
    expect(trous).toHaveLength(4);
    for (const id of new Set(trous.map((h) => h.from))) {
      const [avant, at] = [piece(M.members, id), piece(m.members, id)];
      expect(length(sub(at.end, at.start)), id).toBeCloseTo(170, 6);
      expect(distance(lerp(at.start, at.end, 0.5), lerp(avant.start, avant.end, 0.5)), id).toBeCloseTo(0, 6);
      expect(at.holes.filter((h) => h.from === 'PA-g3-1'), id).toHaveLength(2);
    }
    expect(m.constats).toEqual([]);
  });

  it('gardent leur face d’appui quand le profil change', () => {
    const m = retoucher(D, { barres: { 'PA-g3-1': { profil: 'IPE 200' }, '2-PG': { profil: 'IPE 330' }, '2-TG': { profil: 'IPE 330' } } });
    const h = (id: string): number => getProfile(id).h;
    // La panne, plus haute, monte de la moitié de la différence : son dessous n'a pas bougé.
    const [a, b] = [piece(M.members, 'PA-g3-1'), piece(m.members, 'PA-g3-1')];
    expect(dot(sub(b.start, a.start), memberFrame(b).az)).toBeCloseTo((h('IPE 200') - h(a.profileId)) / 2, 6);
    // Le poteau garde son nu extérieur contre les lisses.
    const [c, d] = [piece(M.members, '2-PG'), piece(m.members, '2-PG')];
    expect(d.start.y - h('IPE 330') / 2).toBeCloseTo(c.start.y - h(c.profileId) / 2, 6);
    // La traverse garde son dessus sous la toiture, et ses échantignolles.
    const tr = piece(m.members, '2-TG');
    const { az } = memberFrame(tr);
    const dessus = (x: typeof tr): number => dot(add(x.end, scale(az, h(x.profileId) / 2)), az);
    expect(dessus(tr)).toBeCloseTo(dessus(piece(M.members, '2-TG')), 6);
    expect(ecarts(parId(m.members)['AT-g3-2'], parId(M.members)['AT-g3-2']).filter((x) => !/assemblage|mark/.test(x))).toEqual([]);
    // Les mêmes boulons à la panne et à la traverse. Aux lisses, une semelle de 160 n'en loge plus deux.
    const sansLisses = (x: StructuralModel): number => listerBoulons(x.members, x.plates).filter((b) => !b.pieces.some((q) => q.startsWith('LI-'))).length;
    expect(sansLisses(m)).toBe(sansLisses(M));
  });

  it('gardent leur coupe dans leur propre repère', () => {
    const coupe = { retrait: 40, normale: v3(-Math.SQRT1_2, 0, Math.SQRT1_2) };
    const d = v3(0, 0, 500);
    const m = retoucher(D, { barres: { 'PA-g3-1': { debut: d, fin: d, coupeDebut: coupe } } });
    const pa = piece(m.members, 'PA-g3-1');
    const f = memberFrame(pa);
    expect(dot(sub(pa.cutStart.point, pa.start), f.ax)).toBeCloseTo(40, 6);
    expect(dot(pa.cutStart.normal, f.az)).toBeCloseTo(Math.SQRT1_2, 9);
  });

  it('mènent les contreventements avec la pièce qui les porte', () => {
    const m = retoucher(D, { barres: { '0-TG': { profil: 'IPE 270' } } });
    const tubes = (x: StructuralModel): string[] => x.plates.filter((pl) => pl.kind === 'plat-tube').map((pl) => pl.id);
    expect(tubes(m)).toEqual(tubes(M));
    for (const pl of m.plates.filter((x) => x.porteur === '0-TG' && x.kind === 'gousset-cv')) {
      // Le gousset est soudé sur l'âme : son bord est à une demi-épaisseur de l'axe.
      const tr = piece(m.members, '0-TG');
      expect(Math.abs(dot(sub(pl.origin, tr.start), memberFrame(tr).ay))).toBeCloseTo(6.6 / 2, 6);
    }
  });

  it('signalent la diagonale dont on a retiré l’appui', () => {
    const m = retoucher(D, { barres: { '1-PG': { efface: true } } });
    expect(m.constats.filter((c) => c.nature === 'volante').map((c) => c.piece)).toEqual(expect.arrayContaining(['CVP-0-0-d1', 'CVP-0-0-d2']));
  });
});

describe('jarrets changés à la main', () => {
  it('suivent leur longueur, leur hauteur, et s’effacent', () => {
    const avant = piece(M.haunches, '2-JG');
    const m = retoucher(D, { jarrets: { '2-JG': { longueur: 1500, hauteur: 400 }, '3-JG': { efface: true } } });
    const j = piece(m.haunches, '2-JG');
    expect(length(sub(j.tip, j.root))).toBeCloseTo(1500, 6);
    expect(j.rootDepth).toBe(400);
    expect(m.haunches).toHaveLength(M.haunches.length - 1);
    // La platine de genou s'allonge avec le jarret.
    const haut = (x: StructuralModel, id: string): number => {
      const zs = piece(x.plates, id).outline.map((q) => q.z);
      return Math.max(...zs) - Math.min(...zs);
    };
    expect(haut(m, '2-PG-PLA') - haut(M, '2-PG-PLA')).toBeCloseTo(400 - avant.rootDepth, 0);
    expect(haut(m, '3-PG-PLA')).toBeLessThan(haut(M, '3-PG-PLA'));
    expect(m.welds.some((w) => w.id.startsWith('3-JG'))).toBe(false);
  });
});

describe('tôles changées à la main', () => {
  it('épaississent une platine de genou comme le réglage de l’assemblage, pour elle seule', () => {
    const e = piece(M.plates, '2-PG-PLA').thickness + 10;
    const m = retoucher(D, { toles: { '2-PG-PLA': { epaisseur: e } } });
    const partout = buildProject({ ...D, connections: { ...D.connections, rafterToColumn: { ...D.connections.rafterToColumn, thickness: e } } });
    // Le réglage épaissit aussi la platine de console, dont les trous sont à part.
    const nu = (x: object): object => ({ ...x, mark: '', assemblage: '', ...('role' in x && 'holes' in x ? { holes: (x.holes as { from: string }[]).filter((h) => !h.from.endsWith('-PLC')) } : {}) });
    for (const id of ['2-PG', '2-TG']) expect(ecarts(nu(piece(m.members, id)), nu(piece(partout.members, id))), id).toEqual([]);
    expect(ecarts(nu(piece(m.plates, '2-PG-PLA')), nu(piece(partout.plates, '2-PG-PLA')))).toEqual([]);
    expect(ecarts(piece(m.haunches, '2-JG').root, piece(partout.haunches, '2-JG').root)).toEqual([]);
    // Celle d'à côté n'a pas bougé.
    expect(ecarts(nu(piece(m.plates, '1-PG-PLA')), nu(piece(M.plates, '1-PG-PLA')))).toEqual([]);
    expect(boulons(m)).toBe(boulons(M));
  });

  it('gardent la face boulonnée d’un gousset plus épais', () => {
    const id = M.plates.find((pl) => pl.kind === 'gousset-cv' && pl.porteur === '1-PG')?.id ?? '';
    const [a, b] = [M, retoucher(D, { toles: { [id]: { epaisseur: 20 } } })].map((m) => piece(m.plates, id)) as [Plate, Plate];
    const { n } = plateFrame(a);
    // Le plat du tube est contre l'une de ses faces : celle-là n'a pas bougé.
    const plat = M.plates.find((pl) => pl.kind === 'plat-tube' && length(sub(trouDeTole(pl, 0), trouDeTole(a, 0))) < 30) as Plate;
    const cote = Math.sign(dot(sub(plat.origin, a.origin), n));
    const face = (pl: Plate): number => dot(pl.origin, n) + (cote * pl.thickness) / 2;
    expect(face(b)).toBeCloseTo(face(a), 6);
  });

  it('emmènent leurs boulons dans la pièce d’en face', () => {
    const d = v3(0, 0, -30);
    const m = retoucher(D, { toles: { '2-PG-PLA': { deplacement: d } } });
    const pla = piece(m.plates, '2-PG-PLA');
    expect(pla.origin.z - piece(M.plates, '2-PG-PLA').origin.z).toBeCloseTo(-30, 6);
    const po = piece(m.members, '2-PG');
    const f = memberFrame(po);
    const trous = po.holes.filter((h) => h.from === pla.id).map((h) => sectionPointAt(f, po.start, h.s, h.at));
    // Chaque trou de la platine a le sien dans la semelle, sur le même axe.
    for (const i of pla.holes.keys()) {
      const q = trouDeTole(pla, i);
      expect(Math.min(...trous.map((t) => Math.hypot(t.x - q.x, t.z - q.z)))).toBeLessThan(0.01);
    }
    expect(boulons(m)).toBe(boulons(M));
  });

  it('rebouchent les trous d’une platine effacée', () => {
    const m = retoucher(D, { toles: { '2-TG-PLF': { efface: true } } });
    expect(m.plates.some((pl) => pl.id === '2-TG-PLF')).toBe(false);
    expect(m.members.flatMap((x) => x.holes).some((h) => h.from === '2-TG-PLF')).toBe(false);
    const jumelle = m.plates.find((pl) => pl.id === '2-TD-PLF');
    expect(jumelle?.pairedWith).toBeNull();
    // Il ne reste qu'une platine : plus rien à serrer, donc plus un boulon.
    const deLaJumelle = listerBoulons(m.members, m.plates).filter((b) => b.pieces.includes('2-TD-PLF'));
    expect(deLaJumelle).toEqual([]);
  });

  it('changent de nuance et de contour sans toucher au reste', () => {
    const contour = [v3(0, -200, -280), v3(0, 200, -280), v3(0, 200, 300), v3(0, -200, 300)].map((q) => ({ y: q.y, z: q.z }));
    const m = retoucher(D, { toles: { '2-PG-PLP': { nuance: 'S355', contour } } });
    const pl = piece(m.plates, '2-PG-PLP');
    expect(pl.grade).toBe('S355');
    expect(pl.outline).toEqual(contour);
    expect(ecarts(pl.holes, piece(M.plates, '2-PG-PLP').holes)).toEqual([]);
    // Elle n'est plus la même que ses voisines : elle a son repère.
    expect(pl.mark).not.toBe(piece(m.plates, '1-PG-PLP').mark);
  });
});

describe('trous percés et rebouchés à la main', () => {
  it('se rebouchent par leur place, sans toucher aux autres', () => {
    const po = piece(M.members, '2-PG');
    const h = po.holes[0];
    if (!h) throw new Error('poteau sans trou');
    const m = retoucher(D, { trousDeBarre: { '2-PG': { rebouches: [placeDuTrou(h, longueurAxe(po))], ajoutes: [] } } });
    expect(piece(m.members, '2-PG').holes).toHaveLength(po.holes.length - 1);
    // Le trou d'en face, resté seul, ne reçoit plus de boulon, et le modèle le dit.
    expect(boulons(m)).toBe(boulons(M) - 1);
    expect(m.constats.map((c) => [c.piece, c.nature])).toEqual([['2-PG-PLA', 'sans-vis-a-vis']]);
  });

  it('se percent depuis le bout le plus proche, qui peut être l’autre', () => {
    const trou = { s: 60, at: { y: 0, z: 0 }, d: 14, through: 'y' as const };
    const percer = (p: ProjectParams): StructuralModel => retoucher(p, { trousDeBarre: { 'PA-g3-1': { rebouches: [], ajoutes: [trou, { ...trou, depuis: 'fin' }, trou] } } });
    const [a, b] = [percer(D), percer({ ...D, grid: { ...D.grid, baySpacing: D.grid.baySpacing + 500 } })].map((m) => piece(m.members, 'PA-g3-1'));
    for (const pa of [a, b]) {
      if (!pa) continue;
      const l = longueurAxe(pa);
      const s = pa.holes.filter((h) => h.d === 14 && h.from === 'à la main').map((h) => h.s);
      // Deux trous, et non trois : on ne reperce pas au même endroit.
      expect(s).toEqual([60, l - 60]);
      expect(pa.holes.find((h) => h.from === 'à la main')?.part).toBe('ame');
    }
  });

  it('ne reçoivent un boulon que s’ils ont un vis-à-vis', () => {
    const seul = { s: 1500, at: { y: 0, z: 0 }, d: 18, through: 'y' as const };
    expect(boulons(retoucher(D, { trousDeBarre: { 'PA-g3-1': { rebouches: [], ajoutes: [seul] } } }))).toBe(boulons(M));
    // Le même trou dans une tôle posée contre l'âme, et le boulon y est.
    const pa = piece(M.members, 'PA-g3-1');
    const pr = getProfile(pa.profileId);
    const e = pr.shape === 'I' ? pr.tw / 2 + 5 : 10;
    const carre = [[-50, -50], [50, -50], [50, 50], [-50, 50]].map(([y, z]) => ({ y: y as number, z: z as number }));
    const m = retoucher(D, {
      trousDeBarre: { 'PA-g3-1': { rebouches: [], ajoutes: [seul] } },
      tolesLibres: [{ id: 'T1', nature: 'libre', nuance: 'S235', epaisseur: 10, contour: carre, trous: [{ at: { y: 0, z: 0 }, d: 18 }], porteur: 'PA-g3-1', origine: v3(1500, e, 0), u: v3(1, 0, 0), v: v3(0, 0, 1), libelle: '' }],
    });
    expect(boulons(m)).toBe(boulons(M) + 1);
  });

  it('dans une tôle, se comptent dans son repère', () => {
    const pla = piece(M.plates, '2-PG-PLP');
    const h = pla.holes[0];
    if (!h) throw new Error('platine sans trou');
    const m = retoucher(D, { trousDeTole: { '2-PG-PLP': { rebouches: [placeDansLaTole(h)], ajoutes: [{ at: { y: 0, z: 0 }, d: 30 }] } } });
    const apres = piece(m.plates, '2-PG-PLP');
    expect(apres.holes).toHaveLength(pla.holes.length);
    expect(apres.holes.at(-1)).toEqual({ at: { y: 0, z: 0 }, d: 30 });
    expect(apres.holes.some((x) => placeDansLaTole(x) === placeDansLaTole(h))).toBe(false);
  });

  it('se signalent quand le trou rebouché n’existe plus', () => {
    const m = retoucher(D, { trousDeBarre: { '2-PG': { rebouches: ['z:12345:0:0'], ajoutes: [] } } });
    expect(m.constats).toMatchObject([{ piece: '2-PG', nature: 'orpheline' }]);
  });
});

describe('cordons changés à la main', () => {
  it('prennent la gorge et la longueur voulues, s’effacent et s’ajoutent', () => {
    const m = retoucher(D, {
      soudures: { '2-PG-PLA-SA': { gorge: 7, longueur: 250 }, '2-PG-PLA-SS': { efface: true } },
      souduresLibres: [{ id: 'S1', type: 'angle', gorge: 5, longueur: 120, continu: true, entre: ['2-PG', '2-PG-PLA'], at: v3(0, 0, 0) }],
    });
    expect(piece(m.welds, '2-PG-PLA-SA')).toMatchObject({ throat: 7, length: 250 });
    expect(m.welds.some((w) => w.id === '2-PG-PLA-SS')).toBe(false);
    expect(piece(m.welds, 'CORDON-S1')).toMatchObject({ throat: 5, length: 120, between: ['2-PG', '2-PG-PLA'] });
  });
});

describe('tôles ajoutées à la main', () => {
  const plat = { nature: 'libre' as const, nuance: 'S235' as const, epaisseur: 10, contour: [{ y: 0, z: 0 }, { y: 200, z: 0 }, { y: 0, z: 200 }], trous: [], u: v3(1, 0, 0), v: v3(0, 0, 1), libelle: 'gousset d’enseigne' };

  it('suivent la barre qui les porte, soudées sur elle', () => {
    const origine = v3(300, 0, 200);
    const poser = (p: ProjectParams): StructuralModel => retoucher(p, { tolesLibres: [{ ...plat, id: 'T1', porteur: '2-PG', origine }] });
    const [a, b] = [poser(D), poser({ ...D, grid: { ...D.grid, baySpacing: D.grid.baySpacing + 1000 } })];
    const t = (m: StructuralModel): Plate => piece(m.plates, 'TOLE-T1');
    expect(sub(t(b).origin, t(a).origin)).toEqual(v3(2000, 0, 0));
    // Trois cents millimètres le long du poteau, au nu de sa semelle intérieure.
    expect(t(a).origin.z).toBeCloseTo(300, 6);
    expect(a.welds.filter((w) => w.between.includes('TOLE-T1')).map((w) => w.between[0])).toEqual(['2-PG']);
    expect(t(a).mark).toMatch(/^TO\d+$/);
    // Comptée dans l'acier de l'ouvrage.
    expect(a.stats.massKg).toBeGreaterThan(M.stats.massKg);
  });

  it('ne sont plus posées, et le disent, quand leur barre disparaît', () => {
    const m = retoucher(D, { barres: { '2-PG': { efface: true } }, tolesLibres: [{ ...plat, id: 'T1', porteur: '2-PG', origine: v3(300, 0, 200) }] });
    expect(m.plates.some((pl) => pl.id === 'TOLE-T1')).toBe(false);
    expect(m.constats.some((c) => c.piece === 'TOLE-T1')).toBe(true);
  });
});

describe('diagonales ajoutées à la main', () => {
  const diagonale = (p: ProjectParams, start: Vec3, end: Vec3): StructuralModel =>
    buildProject({ ...p, freeMembers: [{ id: 'B1', label: '', profile: 'CHS 88.9x4', grade: 'S235', start, end, rotation: 0, role: 'contreventement' }] });

  it('reçoivent plats, goussets et boulons d’un poteau à l’autre', () => {
    const [x2, x3] = [2, 3].map((i) => i * D.grid.baySpacing) as [number, number];
    const m = diagonale(D, v3(x2, 0, 300), v3(x3, 0, 4500));
    expect(m.plates.filter((pl) => pl.porteur === 'LIBRE-B1').map((pl) => pl.id)).toEqual(['LIBRE-B1-PC0', 'LIBRE-B1-PC1']);
    expect(m.plates.filter((pl) => pl.id.includes('LIBRE-B1') && pl.kind === 'gousset-cv').map((pl) => pl.porteur)).toEqual(['2-PG', '3-PG']);
    expect(boulons(m)).toBe(boulons(M) + 4);
    // Tracée jusqu'à la semelle ou jusqu'à l'axe, c'est la même diagonale.
    const axe = scale(sub(v3(x3, 0, 4500), v3(x2, 0, 300)), 1 / Math.hypot(x3 - x2, 4200));
    const n = diagonale(D, add(v3(x2, 0, 300), scale(axe, 90)), sub(v3(x3, 0, 4500), scale(axe, 90)));
    expect(ecarts(piece(m.members, 'LIBRE-B1'), piece(n.members, 'LIBRE-B1'))).toEqual([]);
  });

  it('restent où on les a mises quand rien ne les reçoit', () => {
    const m = diagonale(D, v3(1000, 5000, 100), v3(3000, 5000, 2000));
    const b = piece(m.members, 'LIBRE-B1');
    expect([b.start, b.end]).toEqual([v3(1000, 5000, 100), v3(3000, 5000, 2000)]);
    expect(m.plates).toHaveLength(M.plates.length);
  });
});

describe('retouches et fichier', () => {
  it('se relisent telles qu’elles ont été enregistrées', () => {
    const p = avecRetouches(
      { ...D, freeMembers: [{ id: 'B1', label: 'lisse haute', profile: 'IPE 200', grade: 'S275', start: v3(0, 0, 0), end: v3(0, 0, 3000), rotation: 15, role: 'lisse', miroir: true, coupeFin: { retrait: 12, normale: v3(1, 0, 0) } }] },
      {
        barres: { '0-PG': { profil: 'IPE 450', face: 'axe', debut: v3(0, 10, 0), fin: v3(1, 2, 3), nuance: 'S355', miroir: true, haut: v3(0, 0, 1), coupeDebut: { retrait: 5, normale: v3(-1, 0, 0) } }, '1-PG': { efface: true } },
        jarrets: { '0-JG': { longueur: 1200, hauteur: 300 } },
        toles: { '0-PG-PLA': { epaisseur: 25, deplacement: v3(1, 2, 3), u: v3(0, 1, 0), v: v3(0, 0, 1), contour: [{ y: 0, z: 0 }, { y: 100, z: 0 }, { y: 0, z: 100 }] } },
        trousDeBarre: { '0-PG': { rebouches: ['z:10:0:0'], ajoutes: [{ s: 100, at: { y: 0, z: 0 }, d: 18, through: 'y', depuis: 'fin' }] } },
        trousDeTole: { '0-PG-PLA': { rebouches: [], ajoutes: [{ at: { y: 0, z: 0 }, d: 18, oblong: { longueur: 30, sens: 'y' } }] } },
        soudures: { '0-PG-PLA-SA': { gorge: 6, continu: false } },
        tolesLibres: [{ id: 'T1', nature: 'gousset', nuance: 'S235', epaisseur: 8, contour: [{ y: 0, z: 0 }, { y: 100, z: 0 }, { y: 0, z: 100 }], trous: [], porteur: null, origine: v3(1, 2, 3), u: v3(1, 0, 0), v: v3(0, 1, 0), libelle: 'plat' }],
        jarretsLibres: [{ id: 'J1', profil: 'IPE 360', nuance: 'S235', racine: v3(0, 0, 0), pointe: v3(0, 1000, 0), bas: v3(0, 0, -1), hauteur: 200, libelle: '' }],
        souduresLibres: [{ id: 'S1', type: 'bouchon', gorge: 4, longueur: 40, continu: true, entre: ['0-PG', 'TOLE-T1'], at: v3(0, 0, 0) }],
      },
    );
    expect(relire(serializeProject(p))).toEqual(p);
  });

  it('se relisent vides dans un fichier qui ne les connaît pas', () => {
    const ancien = JSON.parse(serializeProject(D)) as Record<string, unknown>;
    delete ancien['retouches3d'];
    expect(relire(JSON.stringify({ ...ancien, version: 6 }))).toEqual(D);
  });

  it('refusent une valeur qui détruirait la géométrie, en la nommant', () => {
    const abime = (r: unknown): string => JSON.stringify({ ...(JSON.parse(serializeProject(D)) as object), retouches3d: r });
    expect(() => relire(abime({ barres: { '0-PG': { debut: { x: 'a', y: 0, z: 0 } } } }))).toThrow(/barres\.0-PG\.debut\.x/);
    expect(() => relire(abime({ toles: { X: { contour: [{ y: 0, z: 0 }, { y: 1, z: 0 }, { y: 2, z: 0 }] } } }))).toThrow(/toles\.X\.contour/);
    expect(() => relire(abime({ barres: { '0-PG': { coupeFin: { retrait: 0, normale: { x: -1, y: 0, z: 0 } } } } }))).toThrow(/coupeFin/);
  });

  it('nomment un profil absent du catalogue au lieu de le générer', () => {
    const p = avecRetouches(D, { barres: { '0-PG': { profil: 'IPE 9999' } } });
    expect(validateProject(p).filter((i) => i.level === 'erreur')).toMatchObject([{ path: 'retouches3d.0-PG' }]);
  });

  it('disent quelles retouches ne trouvent plus leur pièce', () => {
    const m = retoucher({ ...D, grid: { ...D.grid, nBays: 3 } }, { barres: { '5-PG': { profil: 'IPE 450' }, '1-PG': { nuance: 'S355' } }, toles: { '5-PG-PLA': { epaisseur: 30 } } });
    expect(m.constats.map((c) => [c.piece, c.nature])).toEqual([['5-PG', 'orpheline'], ['5-PG-PLA', 'orpheline']]);
    expect(piece(m.members, '1-PG').grade).toBe('S355');
  });
});

describe('toutes les retouches à la fois', () => {
  it('ne cassent aucun des modèles d’épreuve', () => {
    /*
     * Une retouche de chaque sorte sur une pièce prise au hasard — le même hasard à
     * chaque exécution —, sur toutes les familles de géométrie : ni exception, ni
     * nombre absurde, et chaque trou dans une pièce qui existe.
     */
    let graine = 7;
    const hasard = (n: number): number => {
      graine = (graine * 1103515245 + 12345) % 2147483648;
      return Math.floor((graine / 2147483648) * n);
    };
    const un = <T,>(l: readonly T[]): T => l[hasard(l.length)] as T;
    const pas = (): Vec3 => v3(hasard(400) - 200, hasard(400) - 200, hasard(400) - 200);
    for (const [nom, p] of projetsDEpreuve()) {
      const m = buildProject(p);
      for (let essai = 0; essai < 3; essai++) {
        const d = pas();
        const r = retoucher(p, {
          barres: {
            [un(m.members).id]: { efface: true },
            [un(m.members).id]: { debut: d, fin: d },
            [un(m.members).id]: { debut: pas() },
            [un(m.members).id]: { fin: pas(), miroir: true },
            [un(m.members).id]: { profil: un(['IPE 300', 'HEA 200', 'UPE 160', 'L 80x80x8', 'CHS 88.9x4']) },
          },
          ...(m.haunches.length > 0 ? { jarrets: { [un(m.haunches).id]: { hauteur: 150 }, [un(m.haunches).id]: { efface: true } } } : {}),
          toles: { [un(m.plates).id]: { efface: true }, [un(m.plates).id]: { epaisseur: 25, deplacement: pas() } },
          soudures: { [un(m.welds).id]: { gorge: 5 } },
        });
        const nombres = JSON.stringify([r.members, r.plates, r.haunches, r.welds], (_, v: unknown) => (typeof v === 'number' && !Number.isFinite(v) ? 'ABSURDE' : v));
        expect(nombres.includes('ABSURDE'), nom).toBe(false);
        expect(new Set(r.members.map((x) => x.id)).size, nom).toBe(r.members.length);
        expect(new Set(r.plates.map((x) => x.id)).size, nom).toBe(r.plates.length);
        expect(listerBoulons(r.members, r.plates).length, nom).toBeGreaterThan(0);
      }
    }
  });
});
