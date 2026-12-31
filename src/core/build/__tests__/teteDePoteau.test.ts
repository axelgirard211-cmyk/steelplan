import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import type { Member } from '../../geometry/member';
import { memberFrame } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, cross, dot, normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { rayonDeRondelle } from '../../model/connections';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { getTemplate } from '../../model/templates';
import { validateProject } from '../../model/validate';
import { buildProject } from '../buildProject';
import type { Plate, StructuralModel } from '../types';

/*
 * LA TÊTE DU POTEAU EST FERMÉE PAR UN PLAT.
 *
 * ⚠ La première panne se pose à l'aplomb du poteau, sur sa coupe : un I vu par le bout. Le pied
 * de son échantignolle, dix millimètres sur cent vingt, n'y rencontrait que la tranche de l'âme,
 * et le plan demandait deux cordons sur toute sa longueur. Un plat soudé sur la coupe la ferme ;
 * il affleure le dessus de la traverse, et raidit l'âme à son niveau.
 */

const toit = (p: ProjectParams, roofType: 'bipente' | 'monopente', slope: number, slopeRight = slope): ProjectParams => ({
  ...p,
  grid: { ...p.grid, roofType, slope, slopeRight, asymmetric: slope !== slopeRight },
});
const poteaux = (p: ProjectParams, columnProfile: string, rafterProfile = p.frame.rafterProfile): ProjectParams => ({
  ...p,
  frame: { ...p.frame, columnProfile, gableColumnProfile: columnProfile, rafterProfile },
});
const boulons = (p: ProjectParams, d: 16 | 20 | 24): ProjectParams => ({
  ...p,
  connections: { ...p.connections, rafterToColumn: { ...p.connections.rafterToColumn, rows: 5, bolt: { d, cls: '10.9' } } },
});

const CAS: [string, ProjectParams][] = [
  ...(['bipente', 'monopente'] as const).flatMap((r) => [3, 10, 20, 30, 60].map((s): [string, ProjectParams] => [`${r} à ${s} %`, toit(DEFAULT_PROJECT, r, s)])),
  ['versants inégaux', toit(DEFAULT_PROJECT, 'bipente', 8, 35)],
  ['poteaux HEA 260', poteaux(DEFAULT_PROJECT, 'HEA 260')],
  ['poteaux HEB 300, 25 %', toit(poteaux(DEFAULT_PROJECT, 'HEB 300'), 'bipente', 25)],
  ['boulons M24, 20 %', toit(boulons(DEFAULT_PROJECT, 24), 'bipente', 20)],
  ['boulons M16, 20 %', toit(boulons(DEFAULT_PROJECT, 16), 'bipente', 20)],
  ...(['hangar-agricole', 'batiment-industriel', 'auvent-monopente'] as const).map((id): [string, ProjectParams] => [id, getTemplate(id)!.build()]),
];

const plats = (m: StructuralModel): Plate[] => m.plates.filter((pl) => pl.kind === 'plat-tete');
const normale = (pl: Plate): Vec3 => normalize(cross(pl.u, pl.v));
const sommets = (pl: Plate, face: 1 | -1): Vec3[] =>
  pl.outline.map((q) => add(add(pl.origin, scale(normale(pl), (face * pl.thickness) / 2)), add(scale(pl.u, q.y), scale(pl.v, q.z))));
/** Le dessus d'un plat : celle de ses deux faces qui regarde le ciel. */
const dessus = (pl: Plate): Vec3[] => sommets(pl, normale(pl).z > 0 ? 1 : -1);
const dessous = (pl: Plate): Vec3[] => sommets(pl, normale(pl).z > 0 ? -1 : 1);

describe('tête des poteaux de portique', () => {
  it('les projets d’essai sont tous admis', () => {
    for (const [nom, p] of CAS) expect(validateProject(p).filter((i) => i.level === 'erreur'), nom).toEqual([]);
  });

  it.each(CAS)('la ferme d’un plat qui affleure la traverse, sans dépasser du poteau : %s', (_, p) => {
    const m = buildProject(p);
    const portants = m.members.filter((x) => x.role === 'poteau');
    expect(plats(m).length).toBe(portants.length);
    // Il remplace la paire de raidisseurs qui se soudait juste dessous.
    expect(m.plates.filter((pl) => pl.kind === 'raidisseur' && /RDH/.test(pl.id))).toEqual([]);

    for (const po of portants) {
      const pl = plats(m).find((x) => x.porteur === po.id)!;
      const profil = getProfile(po.profileId);
      const traverse = m.members.find((x) => x.role === 'traverse' && (dist(x.start, po.end) < 2 || dist(x.end, po.end) < 2))!;
      const f = memberFrame(traverse);
      const surLaTraverse = (q: Vec3): number => Math.abs(dot(sub(q, traverse.start), f.az)) - getProfile(traverse.profileId).h / 2;
      for (const q of dessus(pl)) expect(Math.abs(surLaTraverse(q)), `${pl.id} affleure`).toBeLessThan(0.01);
      // Posé sur la coupe : son dessous EST le plan de coupe du poteau.
      for (const q of dessous(pl)) expect(Math.abs(dot(sub(q, po.cutEnd.point), po.cutEnd.normal)), `${pl.id} posé`).toBeLessThan(0.01);
      // Ni la platine de la traverse ni celle de la console, plaquées sur les semelles, ne le rencontrent ; il couvre pourtant tout le poteau.
      const ys = [...dessus(pl), ...dessous(pl)].map((q) => q.y - po.end.y);
      expect(Math.max(...ys)).toBeLessThanOrEqual(profil.h / 2 + 1e-6);
      expect(Math.max(...ys)).toBeGreaterThan(profil.h / 2 - 1);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(-profil.h / 2 - 1e-6);
      expect(Math.min(...ys)).toBeLessThan(-profil.h / 2 + 1);
      const xs = dessus(pl).map((q) => q.x - po.end.x);
      expect([Math.min(...xs), Math.max(...xs)]).toEqual([-profil.b / 2, profil.b / 2].map((v) => expect.closeTo(v, 6)));
    }
  });

  it.each(CAS)('porte tout le pied des échantignolles posées sur le poteau : %s', (_, p) => {
    const m = buildProject(p);
    const enTete = m.members.filter((x) => x.role === 'attache' && m.members.some((po) => po.id === x.porteur && po.role === 'poteau'));
    expect(enTete.length).toBeGreaterThan(0);
    for (const at of enTete) {
      const pl = plats(m).find((x) => x.porteur === at.porteur)!;
      const o = dessus(pl)[0]!;
      const jours = piedDeLAttache(at).map((q) => {
        const d = sub(q, pl.origin);
        const [demiLargeur, demiLongueur] = [Math.max(...pl.outline.map((x) => x.y)), Math.max(...pl.outline.map((x) => x.z))];
        expect(Math.abs(dot(d, pl.u)), `${at.id} en travers`).toBeLessThan(demiLargeur);
        expect(Math.abs(dot(d, pl.v)), `${at.id} en long`).toBeLessThan(demiLongueur);
        return Math.abs(dot(sub(q, o), normale(pl)));
      });
      expect(Math.max(...jours), `${at.id} : jour`).toBeLessThan(0.5);
      // C'est sur lui qu'elle est soudée.
      expect(m.welds.filter((w) => w.between[1] === at.id).map((w) => w.between[0])).toEqual([pl.id]);
    }
  });

  /*
   * ⚠ Le premier boulon se serre DANS le poteau, sous le plat. À 45 mm du haut de la platine, dès
   * 20 % de pente, sa rondelle mordait sur le cordon : la première rangée descend de ce qu'il faut.
   */
  it.each(CAS)('laisse la rondelle du premier boulon hors du cordon qui le soude : %s', (_, p) => {
    const m = buildProject(p);
    const { bolt } = p.connections.rafterToColumn;
    for (const po of m.members.filter((x) => x.role === 'poteau')) {
      const pl = plats(m).find((x) => x.porteur === po.id)!;
      const profil = getProfile(po.profileId) as { h: number; tf: number };
      const gorge = m.welds.find((w) => w.between[1] === pl.id)!.throat;
      const duGenou = po.holes.filter((h) => h.from === `${po.id}-PLA`);
      expect(duGenou.length).toBe(p.connections.rafterToColumn.rows * p.connections.rafterToColumn.cols);
      const sens = Math.sign(m.plates.find((x) => x.id === `${po.id}-PLA`)!.origin.y - po.end.y);
      // Le dessous du plat, contre la face intérieure de la semelle percée.
      const contre = v3(po.end.x, po.end.y + sens * (profil.h / 2 - profil.tf), 0);
      const n = normale(pl);
      const o = dessous(pl)[0]!;
      const zDessous = contre.z + dot(sub(o, contre), n) / n.z;
      const zBoulon = po.start.z + Math.max(...duGenou.map((h) => h.s));
      expect(zDessous - Math.SQRT2 * gorge - zBoulon, po.id).toBeGreaterThanOrEqual(rayonDeRondelle(bolt) - 1e-6);
    }
  });

  it('ne descend la première rangée que s’il le faut, sans serrer les suivantes contre elle', () => {
    const { connections } = DEFAULT_PROJECT;
    const depuisLeHaut = (epaisseur: number): number[] => {
      const m = buildProject({ ...DEFAULT_PROJECT, connections: { ...connections, raidisseurs: { ...connections.raidisseurs, epaisseur } } });
      const pl = m.plates.find((x) => x.id === '1-PG-PLA')!;
      const haut = Math.max(...pl.outline.map((q) => q.z));
      return [...new Set(pl.holes.map((h) => Math.round((haut - h.at.z) * 10) / 10))].sort((a, b) => a - b);
    };
    // Un plat de 10 laisse la place à la pince. Un plat de 15, soudé a9 sous la semelle, en prend 5 mm.
    expect(depuisLeHaut(10)[0]).toBe(connections.rafterToColumn.edgeDistance);
    const rangees = depuisLeHaut(15);
    expect(rangees[0]).toBe(50);
    expect(rangees.length).toBe(connections.rafterToColumn.rows);
    const pas = rangees.slice(1).map((d, i) => d - rangees[i]!);
    expect(Math.min(...pas)).toBeGreaterThanOrEqual(2.2 * 22);
    expect(pas[0]).toBeCloseTo(pas[1]!, 6);
  });

  it('prend de la hauteur aux boulons du genou : le projet est refusé quand ils n’y tiennent plus', () => {
    const { frame, secondary, connections } = DEFAULT_PROJECT;
    const refus = (pannes: boolean): string[] =>
      validateProject({
        ...DEFAULT_PROJECT,
        frame: { ...frame, rafterProfile: 'IPE 330', gableRafterProfile: 'IPE 330', haunch: { ...frame.haunch, enabled: false } },
        secondary: { ...secondary, purlins: { ...secondary.purlins, enabled: pannes } },
        connections: {
          ...connections,
          raidisseurs: { ...connections.raidisseurs, haut: false },
          rafterToColumn: { ...connections.rafterToColumn, rows: 6 },
        },
      })
        .filter((i) => i.level === 'erreur')
        .map((i) => i.message);
    // Tête nue, six rangées de M20 entrent tout juste dans une traverse de 330. Sous le plat, plus.
    expect(refus(false)).toEqual([]);
    expect(refus(true)).toEqual([expect.stringMatching(/^6 rangées de M20 ne tiennent pas sur la platine .*réduire le nombre de rangées ou ajouter un jarret\.$/)]);
  });

  it('se soude par-dessous, d’un bout de semelle à l’autre en suivant l’âme', () => {
    const m = buildProject(DEFAULT_PROJECT);
    const pl = plats(m).find((x) => x.porteur === '1-PG')!;
    expect([pl.mark, pl.thickness, pl.holes]).toEqual(['PF1', DEFAULT_PROJECT.connections.raidisseurs.epaisseur, []]);
    // La gorge vient de ce que chaque cordon assemble : une semelle de 13,5, une âme de 8,6.
    const cordons = m.welds.filter((w) => w.between[1] === pl.id);
    expect(cordons.map((w) => [w.between[0], w.type, w.lieu, w.throat])).toEqual([
      ['1-PG', 'angle-double', 'semelles', 9],
      ['1-PG', 'angle-double', 'ame', 6],
    ]);
    // IPE 400, d'un côté de l'âme : 64,7 sous chaque semelle, 331 d'âme droite et deux quarts de congé de 21.
    expect(cordons[0]!.length).toBeCloseTo(2 * 64.7, 1);
    expect(cordons[1]!.length).toBeCloseTo(331 + Math.PI * 21, 1);
  });

  it('reste nue sans panne qui s’y pose, sauf si on demande le plat', () => {
    const sansPannes: ProjectParams = { ...DEFAULT_PROJECT, secondary: { ...DEFAULT_PROJECT.secondary, purlins: { ...DEFAULT_PROJECT.secondary.purlins, enabled: false } } };
    const avecHaut = (haut: boolean): StructuralModel =>
      buildProject({ ...sansPannes, connections: { ...sansPannes.connections, raidisseurs: { ...sansPannes.connections.raidisseurs, haut } } });
    const nue = avecHaut(false);
    expect(plats(nue)).toEqual([]);
    const po = nue.members.find((x) => x.id === '1-PG')!;
    const tr = nue.members.find((x) => x.id === '1-TG')!;
    // Sans plat, c'est la coupe du poteau elle-même qui affleure la traverse.
    expect(dot(sub(po.cutEnd.point, tr.start), memberFrame(tr).az)).toBeCloseTo(getProfile(tr.profileId).h / 2, 6);
    expect(plats(avecHaut(true)).length).toBe(12);
    // Une panne s'y pose : le plat est là, qu'on l'ait demandé ou non.
    const { raidisseurs } = DEFAULT_PROJECT.connections;
    expect(plats(buildProject({ ...DEFAULT_PROJECT, connections: { ...DEFAULT_PROJECT.connections, raidisseurs: { ...raidisseurs, haut: false } } })).length).toBe(12);
  });
});

const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Les deux bouts de l'arête de l'aile dressée qui touche son porteur : la plus basse. */
function piedDeLAttache(at: Member): Vec3[] {
  const f = memberFrame(at);
  const contour = sectionOutline(getProfile(at.profileId), 1).outer;
  const bout = Math.max(...contour.map((q) => q.z));
  const ys = contour.filter((q) => q.z > bout - 0.5).map((q) => q.y);
  return [at.start, at.end].flatMap((a) => ys.map((y) => add(a, add(scale(f.ay, y), scale(f.az, bout)))));
}
