import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import type { LProfile } from '../../catalog/types';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, cross, dot, length, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { getTemplate } from '../../model/templates';
import type { TrussParams } from '../../model/truss';
import { validateProject } from '../../model/validate';
import { buildProject } from '../buildProject';
import { runChecks } from '../../checks/index';
import { trusquinage } from '../connections/goussets';
import { boutDeLAileDressee } from '../secondaire/pannes';
import type { Plate, StructuralModel } from '../types';

/*
 * L'ARBALÉTRIER EN CORNIÈRES PORTE LES PANNES SUR SES AILES COUCHÉES.
 *
 * ⚠ Il était posé comme l'entrait, talon en bas : chaque échantignolle se soudait sur la tranche
 * de deux ailes dressées, douze millimètres chacune, et le plan demandait 2 × 120 mm de cordon.
 * Talon en haut, l'aile couchée reçoit la panne, l'aile dressée descend le long du gousset, et la
 * poutre au vent se soude contre elle.
 */

const MODELE = getTemplate('ferme-treillis')!.build();
const ferme = (truss: Partial<TrussParams>, grid: Partial<ProjectParams['grid']> = {}): ProjectParams => ({
  ...MODELE,
  grid: { ...MODELE.grid, ...grid },
  truss: { ...MODELE.truss, ...truss },
});

const CAS: [string, ProjectParams][] = [
  ['gabarit', MODELE],
  ...(['warren', 'pratt', 'howe', 'polonceau'] as const).map((type): [string, ProjectParams] => [type, ferme({ type })]),
  ['à une pente', ferme({}, { roofType: 'monopente' })],
  ['à 25 %', ferme({}, { slope: 25, slopeRight: 25 })],
  ['versants inégaux', ferme({}, { asymmetric: true, slope: 8, slopeRight: 20 })],
  ['L 80x80x8', ferme({ topChordProfile: 'L 80x80x8' })],
  ['L 150x100x10', ferme({ topChordProfile: 'L 150x100x10' })],
  ['cornière simple', ferme({ doubleAngles: false })],
];

const membrures = (m: StructuralModel): Member[] => m.members.filter((x) => x.role === 'membrure-sup');
const corniere = (m: Member): LProfile => getProfile(m.profileId) as LProfile;
/** Normale d'une membrure dans le plan de sa ferme, vers le ciel. */
const versLeCiel = (m: Member): Vec3 => scale(memberFrame(m).az, Math.sign(memberFrame(m).az.z));

/** La face haute d'une cornière : son niveau au-dessus de l'axe, et l'étendue de son métal selon X. */
function dessus(m: Member): { niveau: number; x: [number, number] } {
  const f = memberFrame(m);
  const n = versLeCiel(m);
  const points = sectionOutline(corniere(m), 1).outer.map((q) => add(scale(f.ay, q.y), scale(f.az, q.z)));
  const niveau = Math.max(...points.map((q) => dot(q, n)));
  const xs = points.filter((q) => dot(q, n) > niveau - 0.5).map((q) => m.start.x + q.x);
  return { niveau, x: [Math.min(...xs), Math.max(...xs)] };
}

const recouvrement = (a: readonly [number, number], b: readonly [number, number]): number =>
  Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));

describe('arbalétrier en cornières', () => {
  it('les projets d’essai sont tous admis', () => {
    for (const [nom, p] of CAS) expect(validateProject(p).filter((i) => i.level === 'erreur'), nom).toEqual([]);
  });

  it.each(CAS)('couche une aile sous chaque échantignolle, qui s’y soude sur toute sa portée : %s', (_, p) => {
    const m = buildProject(p);
    const cornieres = membrures(m);
    const attaches = m.members.filter((x) => x.role === 'attache');
    expect(attaches.length).toBeGreaterThan(20);
    for (const at of attaches) {
      // Le pied de l'aile dressée : son bout, d'un bout à l'autre de l'échantignolle.
      const f = memberFrame(at);
      const [q0, q1] = boutDeLAileDressee(getProfile(at.profileId));
      const pied = (q: { y: number; z: number }): Vec3 => add(at.start, add(scale(f.ay, q.y), scale(f.az, q.z)));
      const x: [number, number] = [Math.min(at.start.x, at.end.x), Math.max(at.start.x, at.end.x)];
      const dessous = cornieres.filter((c) => {
        const d = sub(scale(add(pied(q0), pied(q1)), 0.5), c.start);
        const s = dot(d, memberFrame(c).ax);
        return Math.abs(dot(d, versLeCiel(c)) - dessus(c).niveau) < 2 && s > -400 && s < Math.hypot(...Object.values(sub(c.end, c.start))) + 400 && Math.abs(c.start.x - at.start.x) < 400;
      });
      // Deux ailes de part et d'autre du gousset : tout le pied porte, sauf l'épaisseur du gousset.
      const porte = dessous.map((c) => recouvrement(dessus(c).x, x));
      const jour = p.connections.gusset.thickness / 2;
      expect(porte.reduce((s, l) => s + l, 0), at.id).toBeCloseTo((p.truss.doubleAngles ? 2 : 1) * (60 - jour), 6);
      // Et le plan n'annonce pas plus de cordon que la cornière qui le reçoit n'a d'aile dessous.
      const w = m.welds.find((x) => x.between[1] === at.id)!;
      const hote = cornieres.find((c) => c.id === w.between[0])!;
      expect(w.length, at.id).toBeCloseTo(recouvrement(dessus(hote).x, x), 6);
    }
  });

  it.each(CAS)('ne laisse aucun gousset dépasser sur ses ailes, où sont les pannes : %s', (_, p) => {
    const m = buildProject(p);
    for (const c of membrures(m)) {
      const f = memberFrame(c);
      for (const g of m.plates.filter((x) => x.kind === 'gousset' && Math.abs(x.origin.x - c.start.x) < 200)) {
        if (Math.abs(dot(sub(g.origin, c.start), f.az)) > 1) continue; // un nœud de l'entrait
        const haut = Math.max(...g.outline.map((q) => dot(sub(add(g.origin, add(scale(g.u, q.y), scale(g.v, q.z))), c.start), versLeCiel(c))));
        expect(haut, g.id).toBeLessThanOrEqual(dessus(c).niveau - 4.9);
      }
    }
  });
});

describe('nœuds de la ferme', () => {
  /*
   * ⚠ Au faîtage, les deux demi-arbalétriers ne tenaient plus au gousset : leur coupe d'aplomb
   * s'arrête, à hauteur des trous, quelques millimètres avant le nœud, et le nœud passait pour
   * étranger à la membrure. Rien ne reliait plus les deux moitiés de la ferme.
   */
  it.each(CAS)('boulonnent chaque membrure qui y passe ou s’y arrête, faîtage compris : %s', (_, p) => {
    const m = buildProject(p);
    const cordes = m.members.filter((x) => x.role === 'membrure-sup' || x.role === 'membrure-inf');
    let auFaitage = 0;
    for (const g of m.plates.filter((x) => x.kind === 'gousset')) {
      for (const c of cordes.filter((x) => Math.abs(x.start.x - g.origin.x) < 200)) {
        const f = memberFrame(c);
        const d = sub({ ...g.origin, x: c.start.x }, c.start);
        const s = dot(d, f.ax);
        const l = length(sub(c.end, c.start));
        if (Math.abs(dot(d, f.az)) > 1 || s < -1 || s > l + 1) continue; // le nœud n'est pas sur cette membrure
        if (c.role === 'membrure-sup' && (s < 1 || s > l - 1)) auFaitage++;
        const percages = (c.holes ?? []).filter((h) => h.from === g.id);
        expect(percages, `${c.id} au nœud ${g.id}`).toHaveLength(2);
        // Le gousset a les mêmes trous, au même endroit.
        for (const h of percages) {
          const q = add(c.start, add(scale(f.ax, h.s), scale(f.az, h.at.z)));
          const ecarts = g.holes.map((t) => Math.hypot(g.origin.y + t.at.y - q.y, g.origin.z + t.at.z - q.z));
          expect(Math.min(...ecarts), `${c.id} au nœud ${g.id}`).toBeLessThan(0.1);
        }
      }
    }
    if (p.grid.roofType !== 'monopente') expect(auFaitage).toBeGreaterThan(5);
  });
});

/** Tout ce qui s'attachait sous l'ancienne pose, par une tôle de 15 à 40 mm boulonnée sous l'aile, et un tube de plus. */
const COUPLES: [string, string][] = [
  ['L 80x80x8', 'CHS 60.3x4'],
  ['L 90x90x9', 'CHS 60.3x4'],
  ['L 100x100x10', 'CHS 60.3x4'],
  ['L 100x100x10', 'CHS 76.1x4'],
  ['L 120x120x12', 'CHS 60.3x4'],
  ['L 120x120x12', 'CHS 88.9x4'],
  ['L 120x120x12', 'CHS 101.6x4'],
  ['L 150x150x15', 'CHS 101.6x4'],
  ['L 100x75x8', 'CHS 76.1x4'],
  ['L 120x80x10', 'CHS 76.1x4'],
  ['L 150x100x10', 'CHS 101.6x4'],
  ['L 200x100x10', 'CHS 114.3x5'],
];

/** Trop étroit, trop peu profond pour ce tube, ou sans aile du tout : rien où souder les deux goussets. */
const SANS_PLACE: [string, string, boolean][] = [
  ['L 70x70x7', 'CHS 60.3x4', true],
  ['L 120x120x12', 'CHS 114.3x5', true],
  ['L 120x120x12', 'CHS 60.3x4', false],
  ['CHS 114.3x5', 'CHS 60.3x4', false],
  ['UPE 160', 'CHS 60.3x4', false],
];

describe('poutre au vent sur un arbalétrier en cornières', () => {
  const batir = (membrure: string, tube: string, doubleAngles = true): { p: ProjectParams; m: StructuralModel } => {
    const a = ferme({ topChordProfile: membrure, doubleAngles }, { nBays: 2 });
    const p = { ...a, bracing: { ...a.bracing, roof: { ...a.bracing.roof, profile: tube } } };
    return { p, m: buildProject(p) };
  };
  const tubes = (m: StructuralModel): Member[] => m.members.filter((x) => x.id.startsWith('CVT-'));
  const goussets = (m: StructuralModel): Plate[] => {
    const cornieres = new Set(membrures(m).map((x) => x.id));
    return m.plates.filter((x) => x.kind === 'gousset-cv' && cornieres.has(x.porteur ?? ''));
  };

  /*
   * ⚠ Le gousset du haut tenait contre l'aile dressée, à treize millimètres sous l'aile couchée :
   * aucune torche n'entre dans une fente de cent huit millimètres de fond.
   */
  it.each(COUPLES)('%s, %s : chaque tube a son gousset, et la torche atteint ses deux cordons', (membrure, tube) => {
    const { p, m } = batir(membrure, tube);
    expect(validateProject(p).filter((i) => i.level === 'erreur')).toEqual([]);
    expect(tubes(m).length).toBeGreaterThan(0);
    for (const cv of tubes(m)) expect(m.plates.filter((x) => x.kind === 'plat-tube' && x.porteur === cv.id).length, cv.id).toBe(2);
    expect(goussets(m).length).toBe(2 * tubes(m).length);

    const { bolt } = p.connections.gusset;
    let aPlat = 0;
    for (const g of goussets(m)) {
      const { pr, bord, haut, bas, jambe } = surLaCorniere(m, g);
      if (haut < trusquinage(pr, bolt)) {
        // À plat sous l'aile couchée : un cordon au bout de l'aile, l'autre au fond, où elle est encore plate.
        aPlat++;
        expect(haut, g.id).toBe(pr.t);
        expect(pr.a2 - bord, `${g.id} : recouvrement`).toBeGreaterThanOrEqual(4 * Math.min(g.thickness, pr.t));
        expect(bord - jambe, g.id).toBeGreaterThanOrEqual(pr.t + pr.r);
      } else {
        // Debout contre l'aile dressée, entre les écrous et son bout : sous l'aile couchée, la torche entre à 30° au moins.
        expect(bord, g.id).toBe(pr.t);
        expect(haut, g.id).toBeGreaterThanOrEqual(trusquinage(pr, bolt) + 0.87 * bolt.d);
        expect(bas + jambe, g.id).toBeLessThanOrEqual(pr.a + 0.01);
        expect((haut - pr.t) / (pr.a2 - pr.t), g.id).toBeGreaterThan(Math.tan(Math.PI / 6));
      }
      expect(g.thickness, g.id).toBe(p.connections.gusset.thickness);
    }
    expect(aPlat).toBe(tubes(m).length);
    // Rien d'autre ne perce l'arbalétrier que les boulons de ses goussets de nœud.
    for (const c of membrures(m)) expect(c.holes.filter((h) => !h.from.startsWith('GOU-')), c.id).toEqual([]);
  });

  it.each(COUPLES)('%s, %s : le plat du tube ne monte ni sur l’aile couchée, ni sur son cordon', (membrure, tube) => {
    const { m } = batir(membrure, tube);
    for (const pl of m.plates.filter((x) => x.kind === 'plat-tube' && x.porteur?.startsWith('CVT-'))) {
      const trou = add(pl.origin, scale(pl.u, pl.holes[0]!.at.y));
      const ecart = (g: Plate): number => Math.min(...g.holes.map((h) => length(sub(trou, add(g.origin, add(scale(g.u, h.at.y), scale(g.v, h.at.z)))))));
      const g = goussets(m).reduce((a, b) => (ecart(b) < ecart(a) ? b : a));
      expect(ecart(g), pl.id).toBeCloseTo((pl.thickness + g.thickness) / 2, 6);
      const { c, pr, jambe } = surLaCorniere(m, g);
      const f = memberFrame(c);
      const talon = dot(sub(pl.origin, c.start), f.az) + pr.cz;
      if (talon - pl.thickness / 2 >= pr.t - 1e-6) continue; // il passe dessous
      const coins = pl.outline.map((q) => add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z))));
      expect(Math.min(...coins.map((q) => dot(sub(q, c.start), f.ay))) + pr.cy, pl.id).toBeGreaterThanOrEqual(pr.a2 + jambe + 4.9);
    }
  });

  /** Un gousset vu du talon de sa cornière, qui est en haut : ses deux faces, son bord soudé, et la jambe de ses cordons. */
  const surLaCorniere = (m: StructuralModel, g: Plate): { c: Member; pr: LProfile; bord: number; haut: number; bas: number; jambe: number } => {
    const c = m.members.find((x) => x.id === g.porteur)!;
    const pr = corniere(c);
    const f = memberFrame(c);
    expect(Math.abs(dot(cross(g.u, g.v), f.az)), g.id).toBeCloseTo(1, 9);
    const auMillieme = (d: number): number => Math.round(1000 * d) / 1000;
    const d = sub(g.origin, c.start);
    const talon = dot(d, f.az) + pr.cz;
    return {
      c,
      pr,
      bord: auMillieme(dot(d, f.ay) + pr.cy),
      haut: auMillieme(talon - g.thickness / 2),
      bas: auMillieme(talon + g.thickness / 2),
      jambe: Math.SQRT2 * m.welds.find((x) => x.between[1] === g.id)!.throat,
    };
  };

  it.each(COUPLES)('%s, %s : les deux brins se croisent sans se toucher', (membrure, tube) => {
    const { m } = batir(membrure, tube);
    const D = getProfile(tube).h;
    const paires = tubes(m).filter((x) => x.id.endsWith('-d1')).map((x) => [x, tubes(m).find((y) => y.id === x.id.replace('-d1', '-d2'))!] as const);
    expect(paires.length).toBeGreaterThan(0);
    for (const [a, b] of paires) {
      const n = normalize(cross(memberFrame(a).ax, memberFrame(b).ax));
      expect(Math.abs(dot(sub(a.start, b.start), n)), a.id).toBeGreaterThanOrEqual(D + 1);
    }
  });

  it.each(SANS_PLACE)('%s, %s, jumelées %s : les tubes n’entrent dans aucune barre de la ferme, et le rapport dit qu’ils ne sont pas attachés', (membrure, tube, jumelees) => {
    const { p, m } = batir(membrure, tube, jumelees);
    expect(validateProject(p).filter((i) => i.level === 'erreur')).toEqual([]);
    const D = getProfile(tube).h;
    const fermes = m.members.filter((x) => /^(membrure|montant|diagonale)/.test(x.role));
    const contour = (x: Member): Vec3[] => sectionOutline(getProfile(x.profileId), 1).outer.map((q) => add(scale(memberFrame(x).ay, q.y), scale(memberFrame(x).az, q.z)));
    for (const cv of tubes(m)) {
      const f = memberFrame(cv);
      expect(m.plates.filter((x) => x.kind === 'plat-tube' && x.porteur === cv.id), cv.id).toEqual([]);
      for (const bout of [cv.start, cv.end]) {
        const proches = fermes.filter((x) => Math.abs(x.start.x - bout.x) < 300);
        // Il passe sous l'arbalétrier...
        const c = proches.find((x) => x.role === 'membrure-sup' && Math.min(x.start.y, x.end.y) - 1 < bout.y && Math.max(x.start.y, x.end.y) + 1 > bout.y)!;
        const n = versLeCiel(c);
        expect(dot(sub(bout, c.start), n) + D / 2, `${cv.id} sous ${c.id}`).toBeLessThanOrEqual(Math.min(...contour(c).map((q) => dot(q, n))) - 5);
        // ... à hauteur du treillis, dont il reste à l'écart.
        const file = Math.round(bout.x / p.grid.baySpacing) * p.grid.baySpacing;
        const largeur = Math.max(...proches.flatMap((x) => contour(x).map((q) => Math.abs(x.start.x + q.x - file))));
        expect(Math.abs(bout.x - file) - (D / 2) * Math.hypot(f.ax.y, f.ax.z), `${cv.id} à côté du treillis`).toBeGreaterThanOrEqual(largeur + 5);
      }
    }
    const reperes = [...new Set(tubes(m).map((x) => x.mark))];
    const dit = runChecks(p, m).hypotheses.filter((h) => h.includes('n’ont pas trouvé d’attache'));
    expect(dit).toHaveLength(1);
    for (const r of reperes) expect(dit[0]).toContain(r);
    expect(dit[0]).toMatch(/pour [\d,]+ kN/);
  });

  it('ne dit rien des tubes attachés', () => {
    const { p, m } = batir('L 120x120x12', 'CHS 60.3x4');
    expect(runChecks(p, m).hypotheses.filter((h) => h.includes('n’ont pas trouvé d’attache'))).toEqual([]);
  });

  it('garde les tubes sous les pannes, quand elles se posent sans échantignolle', () => {
    const a = ferme({}, { nBays: 2 });
    const p = { ...a, connections: { ...a.connections, purlinCleat: { ...a.connections.purlinCleat, enabled: false } } };
    const m = buildProject(p);
    const c = membrures(m)[0]!;
    const { niveau } = dessus(c);
    for (const cv of tubes(m).filter((x) => x.start.y < p.grid.span / 2)) {
      const axe = dot(sub(cv.start, c.start), versLeCiel(c));
      expect(axe + getProfile(cv.profileId).h / 2, cv.id).toBeLessThanOrEqual(niveau - 4.9);
      expect(m.plates.filter((x) => x.kind === 'plat-tube' && x.porteur === cv.id).length, cv.id).toBe(2);
    }
    // Le gousset du haut s'épaissit pour descendre le tube : c'est lui qui le sépare de l'aile.
    expect([...new Set(goussets(m).map((g) => g.thickness))].sort((x, y) => x - y)).toEqual([10, 20]);
  });
});
