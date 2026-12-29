import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import type { LProfile } from '../../catalog/types';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../../math/vec3';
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

/** Tout ce qui s'attachait sous l'ancienne pose, par une tôle de 15 à 40 mm boulonnée sous l'aile. */
const COUPLES: [string, string][] = [
  ['L 80x80x8', 'CHS 60.3x4'],
  ['L 90x90x9', 'CHS 60.3x4'],
  ['L 100x100x10', 'CHS 60.3x4'],
  ['L 100x100x10', 'CHS 76.1x4'],
  ['L 120x120x12', 'CHS 60.3x4'],
  ['L 120x120x12', 'CHS 88.9x4'],
  ['L 150x150x15', 'CHS 101.6x4'],
  ['L 100x75x8', 'CHS 76.1x4'],
  ['L 120x80x10', 'CHS 76.1x4'],
  ['L 150x100x10', 'CHS 101.6x4'],
  ['L 200x100x10', 'CHS 114.3x5'],
];

/** Trop étroit, trop peu profond pour ce tube, ou sans aile du tout : rien où souder les deux goussets. */
const SANS_PLACE: [string, string, boolean][] = [
  ['L 70x70x7', 'CHS 60.3x4', true],
  ['L 120x120x12', 'CHS 101.6x4', true],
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

  it.each(COUPLES)('%s, %s : chaque tube a son gousset, soudé contre l’aile dressée', (membrure, tube) => {
    const { p, m } = batir(membrure, tube);
    expect(validateProject(p).filter((i) => i.level === 'erreur')).toEqual([]);
    expect(tubes(m).length).toBeGreaterThan(0);
    for (const cv of tubes(m)) expect(m.plates.filter((x) => x.kind === 'plat-tube' && x.porteur === cv.id).length, cv.id).toBe(2);
    expect(goussets(m).length).toBe(2 * tubes(m).length);

    const { bolt } = p.connections.gusset;
    for (const g of goussets(m)) {
      const c = m.members.find((x) => x.id === g.porteur)!;
      const pr = corniere(c);
      const f = memberFrame(c);
      const n = normalize(cross(g.u, g.v));
      expect(Math.abs(dot(n, f.az)), g.id).toBeCloseTo(1, 9);
      // Son bord soudé est sur la face intérieure de l'aile dressée.
      expect(dot(sub(g.origin, c.start), f.ay), g.id).toBeCloseTo(pr.t - pr.cy, 6);
      // Du talon, qui est en haut, à ses deux faces : ni dans le congé, ni sur un écrou, ni hors de l'aile.
      const talon = dot(sub(g.origin, c.start), f.az) + pr.cz;
      const [haut, bas] = [talon - g.thickness / 2, talon + g.thickness / 2].map((d) => Math.round(1000 * d) / 1000) as [number, number];
      const w = m.welds.find((x) => x.between[1] === g.id)!;
      const ecrou = [trusquinage(pr, bolt) - 0.87 * bolt.d, trusquinage(pr, bolt) + 0.87 * bolt.d] as const;
      expect(haut, g.id).toBeGreaterThanOrEqual(pr.t + pr.r);
      expect(bas + Math.SQRT2 * w.throat, g.id).toBeLessThanOrEqual(pr.a + 0.01);
      expect(bas <= ecrou[0] || haut >= ecrou[1], `${g.id} : de ${haut} à ${bas}, écrous de ${ecrou.join(' à ')}`).toBe(true);
      expect(g.thickness, g.id).toBe(p.connections.gusset.thickness);
    }
    // Rien d'autre ne perce l'arbalétrier que les boulons de ses goussets de nœud.
    for (const c of membrures(m)) expect(c.holes.filter((h) => !h.from.startsWith('GOU-')), c.id).toEqual([]);
  });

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
  });
});
