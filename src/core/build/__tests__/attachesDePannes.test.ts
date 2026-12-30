import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { memberFrame } from '../../geometry/member';
import { dot, sub } from '../../math/vec3';
import { holeDiameter, minEdgeDistance, rayonDeRondelle, type BoltDiameter } from '../../model/connections';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { validateProject } from '../../model/validate';
import { buildProject } from '../buildProject';
import { longueurAxe } from '../connections/geom';

/**
 * PANNES BOULONNÉES SUR LEURS ÉCHANTIGNOLLES — deux boulons à chaque bout, dans le plat de la
 * semelle basse de la panne et dans celui de l'aile couchée de la cornière.
 *
 * ⚠⚠ Ils se posaient à ±20 mm du centre de gravité, quel que soit le profil. Sur un IPE, la
 * rondelle montait sur le congé : 3,5 mm sur un IPE 160, 10 sur un IPE 240. Sur un U, un des deux
 * tombait dans l'âme ou dans le vide, à côté d'elle. En M16, ceux d'un Z 200 passaient à 8 mm du
 * bord. Rien ne le signalait.
 */
const avec = (panne: string, d: BoltDiameter, cleat: string, length = 120): ProjectParams => {
  const { secondary, connections } = DEFAULT_PROJECT;
  return {
    ...DEFAULT_PROJECT,
    secondary: { ...secondary, purlins: { ...secondary.purlins, profile: panne } },
    connections: { ...connections, secondaryBolt: { d, cls: '8.8' }, purlinCleat: { ...connections.purlinCleat, profile: cleat, length } },
  };
};

/** Où une rondelle s'assoit à plat, en travers de la semelle basse : [du pied du congé ou du pli, jusqu'au bord], repère de la section. */
function plats(id: string): (readonly [number, number])[] {
  const pr = getProfile(id);
  if (pr.shape === 'I') return [[-pr.b / 2, -pr.tw / 2 - pr.r], [pr.tw / 2 + pr.r, pr.b / 2]];
  if (pr.shape === 'U') return [[pr.tw + pr.r - pr.cy, pr.b - pr.cy]];
  if (pr.shape === 'Z' || pr.shape === 'C') return [[pr.t + pr.r - pr.cy, pr.aile - pr.t - pr.r - pr.cy]];
  return [];
}

const reproches = (p: ProjectParams): string[] =>
  validateProject(p).filter((i) => /purlins\.profile|purlinCleat/.test(i.path)).map((i) => i.message);

describe('attaches de pannes', () => {
  it.each([
    ['IPE 140', 12, 'L 100x100x10'],
    ['IPE 160', 12, 'L 100x100x10'],
    ['IPE 180', 12, 'L 100x100x10'],
    ['IPE 240', 12, 'L 120x120x12'],
    ['IPE 300', 16, 'L 150x150x15'],
    ['HEA 120', 12, 'L 120x120x12'],
    ['UPE 100', 12, 'L 100x100x10'],
    ['UPE 200', 16, 'L 100x100x10'],
    ['UPN 160', 12, 'L 100x100x10'],
    ['C 150x1.5', 12, 'L 100x100x10'],
    ['C 200x2.0', 16, 'L 100x100x10'],
    ['Z 200x2.0', 12, 'L 100x100x10'],
    ['Z 200x2.0', 14, 'L 100x100x10'],
    ['Z 300x3.0', 16, 'L 100x100x10'],
  ] as const)('%s en M%i sur %s : rondelles à plat et pinces respectées, dans la panne et dans la cornière', (panne, d, cleat) => {
    const p = avec(panne, d, cleat);
    const bolt = p.connections.secondaryBolt;
    const [d0, pince, rondelle] = [holeDiameter(bolt), minEdgeDistance(bolt), rayonDeRondelle(bolt)];
    // Au demi-millimètre : l'IPE 140 en M12 est à 0,45 de sa pince.
    const jeu = 0.5;
    expect(reproches(p)).toEqual([]);

    const m = buildProject(p);
    const pannes = m.members.filter((x) => x.role === 'panne');
    const parId = new Map(m.members.map((x) => [x.id, x]));
    expect(pannes.length).toBeGreaterThan(0);
    for (const pa of pannes) {
      const l = longueurAxe(pa);
      const trous = pa.holes.filter((h) => h.through === 'z');
      expect(trous, pa.id).toHaveLength(4);
      for (const bout of [trous.filter((h) => h.s < l / 2), trous.filter((h) => h.s > l / 2)]) {
        expect(bout, pa.id).toHaveLength(2);
        const [a, b] = bout as [(typeof bout)[0], (typeof bout)[0]];
        expect(Math.hypot(a.s - b.s, a.at.y - b.at.y), pa.id).toBeGreaterThanOrEqual(2.4 * d0);
        expect(a.from, pa.id).toBe(b.from);
        for (const h of bout) {
          expect(Math.min(h.s, l - h.s), pa.id).toBeGreaterThanOrEqual(pince);
          const assise = plats(panne).some(([de, a]) => {
            // Le bord libre veut une pince ; le bord tombé d'un profil à froid, la place de la rondelle.
            const libre = /^[CZ] /.test(panne) ? rondelle : pince;
            const [g, dr] = de < 0 && Math.abs(de) > Math.abs(a) && !/^[UCZ]/.test(panne) ? [libre, rondelle] : [rondelle, libre];
            return h.at.y - de >= g - jeu && a - h.at.y >= dr - jeu;
          });
          expect(assise, `${pa.id}, à ${h.at.y.toFixed(1)}`).toBe(true);
        }
        // En face, la même paire dans l'aile couchée de la cornière.
        const at = parId.get(a.from)!;
        const pc = getProfile(at.profileId);
        if (pc.shape !== 'L') throw new Error(at.profileId);
        const la = longueurAxe(at);
        const siens = at.holes.filter((h) => h.from === pa.id);
        expect(siens, at.id).toHaveLength(2);
        for (const h of siens) {
          const u = h.at.y + pc.cy;
          expect(u, at.id).toBeGreaterThanOrEqual(pc.t + pc.r + rondelle - jeu);
          expect(pc.a2 - u, at.id).toBeGreaterThanOrEqual(pince - jeu);
          expect(Math.min(h.s, la - h.s), at.id).toBeGreaterThanOrEqual(pince);
        }
      }
    }
  });

  it('laisse la cornière à la longueur demandée quand ses trous y tiennent, et l’allonge sinon', () => {
    const longueurs = (p: ProjectParams): number[] => [
      ...new Set(buildProject(p).members.filter((x) => x.role === 'attache').map((x) => Math.round(longueurAxe(x)))),
    ];
    expect(longueurs(avec('IPE 160', 12, 'L 100x100x10'))).toEqual([120]);
    // Deux boulons en file de chaque côté de l'appui : 2 × (26 + 40 + 15,6).
    expect(longueurs(avec('UPE 160', 12, 'L 100x100x10'))).toEqual([170]);
    expect(longueurs(avec('UPE 160', 12, 'L 100x100x10', 200))).toEqual([200]);
  });

  it.each([
    ['une aile trop étroite pour ses deux boulons', avec('IPE 100', 12, 'L 100x100x10'), /^Pannes en IPE 100 .*IPE 140 au moins\.$/],
    ['une aile trop étroite pour des M16', avec('IPE 160', 16, 'L 150x150x15'), /^Pannes en IPE 160 .*IPE 220 au moins, ou boulons plus petits\.$/],
    ['une cornière trop étroite pour la panne', avec('IPE 240', 12, 'L 100x100x10'), /^Échantignolles en L 100x100x10 .*L 120x120x12 au moins\.$/],
    ['un tube, sans aile à boulonner', avec('RHS 120x80x5', 12, 'L 100x100x10'), /^Pannes en RHS 120x80x5 .*aucune attache/],
    [
      'pannes sans échantignolles',
      { ...DEFAULT_PROJECT, connections: { ...DEFAULT_PROJECT.connections, purlinCleat: { ...DEFAULT_PROJECT.connections.purlinCleat, enabled: false } } },
      /^Sans échantignolles, .* à 100 mm /,
    ],
  ] as const)('prévient : %s, et dit quoi prendre', (_, p, attendu) => {
    const dits = reproches(p);
    expect(dits).toHaveLength(1);
    expect(dits[0]).toMatch(attendu);
  });

  it('ne reproche rien aux gabarits', () => {
    for (const g of TEMPLATES) expect(reproches(g.build()), g.id).toEqual([]);
  });

  it('fait dépasser chaque lierne d’autant des deux côtés, depuis l’âme d’une panne en U', () => {
    const p = avec('UPE 160', 12, 'L 100x100x10');
    const { sagBars } = p.secondary.purlins;
    expect(sagBars.enabled).toBe(true);
    const m = buildProject(p);
    const pr = getProfile('UPE 160');
    if (pr.shape !== 'U') throw new Error();
    const pannes = m.members.filter((x) => x.role === 'panne');
    let vues = 0;
    for (const li of m.members.filter((x) => x.role === 'lierne')) {
      for (const [bout, autre] of [[li.start, li.end], [li.end, li.start]] as const) {
        // L'âme de panne la plus proche du bout.
        const ecarts = pannes.filter((pa) => pa.start.x < bout.x && pa.end.x > bout.x).map((pa) => {
          const f = memberFrame(pa);
          const vers = dot(sub(autre, bout), f.ay) > 0 ? 1 : -1;
          return vers * (dot(sub(pa.start, bout), f.ay) - pr.cy + pr.tw / 2);
        });
        vues++;
        // Au faîtage, l'une des deux est allongée pour n'avoir qu'une longueur : du filetage en plus, jamais en moins.
        const enPlus = Math.min(...ecarts.map(Math.abs)) - 2.5 * sagBars.diameter;
        expect(enPlus, li.id).toBeGreaterThan(-0.5);
        expect(enPlus, li.id).toBeLessThan(li.position.includes('pannes 7 et 8') && bout === li.start ? 7 : 0.5);
      }
    }
    expect(vues).toBeGreaterThan(0);
  });

  /**
   * ⚠ Au faîtage, la panne est d'aplomb et ses voisines penchent. Visée depuis la voisine, la
   * lierne y traversait l'âme à 36 mm de l'axe d'un côté et à 46 de l'autre ; percée des deux
   * côtés pour ressembler aux autres, la faîtière avait deux trous de 18 à 10 mm l'un de l'autre.
   */
  it.each(['IPE 160', 'UPE 160', 'C 200x2.0', 'Z 200x2.0'])('fait passer les liernes aux deux mêmes hauteurs dans toutes les pannes, faîtière comprise : %s', (panne) => {
    for (const [slope, slopeRight] of [[10, 10], [31, 31], [28, 12]] as const) {
      const base = avec(panne, 12, 'L 100x100x10');
      const p: ProjectParams = { ...base, grid: { ...base.grid, slope, slopeRight, asymmetric: slope !== slopeRight } };
      const m = buildProject(p);
      const h = Math.round(getProfile(panne).h / 5);
      let percees = 0;
      for (const pa of m.members.filter((x) => x.role === 'panne')) {
        const parAbscisse = new Map<number, number[]>();
        for (const t of pa.holes.filter((x) => x.through === 'y')) parAbscisse.set(Math.round(t.s), [...(parAbscisse.get(Math.round(t.s)) ?? []), t.at.z]);
        for (const zs of parAbscisse.values()) {
          percees++;
          expect([...zs].sort((a, b) => a - b), `${pa.id}, ${slope}/${slopeRight} %`).toEqual([-h, h]);
        }
      }
      expect(percees).toBeGreaterThan(0);
    }
  });
});
