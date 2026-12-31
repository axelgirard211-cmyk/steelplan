import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { hautDeFacade } from '../../build/enveloppe';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { runChecks } from '../index';
import { bandesDesLisses } from '../lisses';

/**
 * CE QUE PORTE CHAQUE LISSE, et ce qui tient les poteaux entre elles.
 *
 * ⚠ Toutes les lisses étaient vérifiées sur l'entraxe courant. Celle du haut porte davantage :
 * la moitié de ce qui monte encore jusqu'à la toiture. Il manquait 16 % à celle du projet par
 * défaut, 69 % à celle de l'auvent, 71 % à celle d'une ferme. Et le déversement des poteaux se
 * prenait sur ce même entraxe, quand un soubassement de 3 m laisse leur pied libre sur 3 m.
 */

const D = DEFAULT_PROJECT;
const lisses = (p: ProjectParams, patch: Partial<ProjectParams['secondary']['rails']>): ProjectParams => ({
  ...p,
  secondary: { ...p.secondary, rails: { ...p.secondary.rails, ...patch } },
});
const exemple = (id: string): ProjectParams => TEMPLATES.find((t) => t.id === id)!.build();

describe('bardage porté par chaque lisse', () => {
  const m = buildProject(D);
  const bandes = bandesDesLisses(D, m);

  it('de mi-hauteur en mi-hauteur entre deux lisses', () => {
    expect(bandes.get('LI-01-0')).toBeCloseTo(1340, 0);
    expect(bandes.get('LI-02-3')).toBeCloseTo(1340, 0);
  });

  it('la première descend jusqu’au pied du bardage, que rien d’autre ne tient', () => {
    // 100 mm sous elle, et 670 au-dessus.
    expect(bandes.get('LI-00-0')).toBeCloseTo(770, 0);
  });

  it('la dernière prend la moitié de ce qui monte à la toiture', () => {
    // Haut du mur à 6 406 : (6 406 − 5 020) / 2 + 670.
    expect(hautDeFacade(D, 'long-pan-gauche')(0)).toBeCloseTo(6406, 0);
    expect(bandes.get('LI-03-0')).toBeCloseTo(1363, 0);
    expect(bandes.get('LI-13-0')).toBeCloseTo(1363, 0);
  });

  it('au pignon, la pente compte par sa moyenne le long de la lisse', () => {
    // Travée d'angle : de 6 442 à 6 942, soit 6 692 en moyenne au-dessus de 5 020.
    expect(bandes.get('LIP-03-0')).toBeCloseTo(670 + (6692 - 5020) / 2, 0);
    // Travée du milieu : une lisse de plus à 6 200, et le mur de 6 942 à 7 442.
    expect(bandes.get('LIP-03-1')).toBeCloseTo((6200 - 3680) / 2, 0);
    expect(bandes.get('LIP-04-1')).toBeCloseTo((6200 - 5020) / 2 + (7192 - 6200) / 2, 0);
    // Symétrique de part et d'autre du faîtage, et d'un pignon à l'autre.
    expect(bandes.get('LIP-04-2')).toBeCloseTo(bandes.get('LIP-04-1')!, 3);
    expect(bandes.get('LIP-14-2')).toBeCloseTo(bandes.get('LIP-04-1')!, 3);
  });

  it('une travée à cheval sur le faîtage garde ses deux pentes', () => {
    // Quatre potelets, donc une travée de 8 à 12 m, le faîtage au milieu : le mur y monte de 7 242 à
    // 7 442. À moment égal, une charge en triangle vaut les deux tiers de sa pointe sur toute la portée.
    const p: ProjectParams = { ...D, secondary: { ...D.secondary, gablePosts: { ...D.secondary.gablePosts, count: 4 } } };
    const quatre = buildProject(p);
    const travee = quatre.members.filter((x) => /^LIP-0\d-2$/.test(x.id)).sort((a, b) => b.start.z - a.start.z);
    const [haute, dessous] = travee as [(typeof travee)[number], (typeof travee)[number]];
    expect([haute.start.y, haute.end.y]).toEqual([8000, 12_000]);
    expect(bandesDesLisses(p, quatre).get(haute.id)).toBeCloseTo((haute.start.z - dessous.start.z) / 2 + (7242 + (200 * 2) / 3 - haute.start.z) / 2, 0);
  });

  it('tout le mur est porté : par les lisses, et par la toiture pour la moitié du haut', () => {
    for (const { build } of TEMPLATES) {
      const p = build();
      const mm = buildProject(p);
      const b = bandesDesLisses(p, mm);
      const travee = mm.members.filter((x) => x.role === 'lisse' && x.start.x === 0 && x.end.x === p.grid.baySpacing && x.start.y < 0);
      if (travee.length === 0) continue;
      const haut = hautDeFacade(p, 'long-pan-gauche')(0);
      const derniere = Math.max(...travee.map((x) => x.start.z));
      const total = travee.reduce((t, x) => t + (b.get(x.id) ?? 0), 0);
      expect(total + (haut - derniere) / 2).toBeCloseTo(haut - (p.secondary.rails.sillHeight - 100), 0);
    }
  });

  it('la note vérifie chaque repère sous la plus grande de ses bandes', () => {
    const r = runChecks(D, m);
    const long = m.members.find((x) => x.id === 'LI-00-0')!;
    const l = r.lines.find((x) => x.mark === long.mark)!;
    // Même pièce à tous les niveaux : 1,5 × 0,90 kN/m² × 1,363 m sur 6 m.
    expect(new Set([0, 1, 2, 3].map((k) => m.members.find((x) => x.id === `LI-0${k}-0`)!.mark)).size).toBe(1);
    expect(l.myEd).toBeCloseTo((1.5 * 0.9 * 1.363 * 36) / 8, 2);
  });

  it('au long pan haut d’un auvent aussi', () => {
    const p = exemple('auvent-monopente');
    const b = bandesDesLisses(p, buildProject(p));
    // 4 300 au-dessus de 3 200, sous un mur qui monte à 5 378.
    expect(b.get('LI-13-0')).toBeCloseTo(550 + (5378 - 4300) / 2, 0);
  });

  it('sans lisse courante, celle qui coiffe un portail porte la moitié du mur', () => {
    const portail: Ouverture = { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 };
    const p: ProjectParams = { ...lisses(D, { enabled: false }), ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items: [portail] } };
    const mm = buildProject(p);
    const seule = mm.members.filter((x) => x.role === 'lisse');
    expect(seule).toHaveLength(1);
    expect(bandesDesLisses(p, mm).get(seule[0]!.id)).toBeCloseTo(hautDeFacade(p, 'long-pan-gauche')(0) / 2, 3);
  });

  it('les exemples tiennent sous ces charges-là', () => {
    for (const t of TEMPLATES) {
      const p = t.build();
      for (const l of runChecks(p, buildProject(p)).lines) expect(l.ratio, `${t.id} ${l.mark} ${l.gouverne}`).toBeLessThanOrEqual(1);
    }
  });
});

describe('maintien latéral des poteaux', () => {
  const lcrZ = (p: ProjectParams): number[] =>
    runChecks(p, buildProject(p))
      .lines.filter((l) => l.role === 'poteau')
      .map((l) => Math.round(l.lcrZ))
      .sort((a, b) => a - b);

  it('le plus grand écart entre deux lisses, ou entre une lisse et un bout', () => {
    // 1 000 au pied, 1 340 d'une lisse à l'autre, 980 en tête.
    expect(lcrZ(D)).toEqual([1340]);
    // Soubassement de 3 m : le pied est libre sur 3 m.
    expect(lcrZ(lisses(D, { sillHeight: 3000 }))).toEqual([3000]);
  });

  it('poteau par poteau : celui du long pan haut n’a pas les lisses de l’autre', () => {
    const p = exemple('auvent-monopente');
    // 4 000 et 4 960 de haut : 800 sous la tête de l'un, 660 sous celle de l'autre.
    expect(lcrZ(p)).toEqual([1100, 1100]);
    // Une seule lisse demandée : à 1 000 d'un côté, à 1 000 et 4 280 de l'autre.
    expect(lcrZ(lisses(p, { mode: 'nombre', count: 1 }))).toEqual([3000, 3280]);
  });

  it('la hauteur entière quand rien ne s’y boulonne', () => {
    expect(lcrZ(lisses(D, { enabled: false }))).toEqual([6000]);
    // Un tube n'a pas d'aile à plaquer : aucune attache n'est posée.
    expect(lcrZ(lisses(D, { profile: 'CHS 60.3x4' }))).toEqual([6000]);
  });

  it('la note le dit', () => {
    const dit = (p: ProjectParams): string => runChecks(p, buildProject(p)).hypotheses.find((h) => h.startsWith('Maintien latéral des poteaux')) ?? '';
    expect(dit(D)).toMatch(/1\s340 mm.*du pied à la première lisse/);
    expect(dit(lisses(D, { sillHeight: 3000 }))).toMatch(/3\s000 mm/);
    expect(dit(lisses(D, { enabled: false }))).toMatch(/hauteur entière/);
  });
});
