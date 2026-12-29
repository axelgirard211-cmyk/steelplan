import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { chargesClimatiques } from '../../climat/index';
import { cutLengths } from '../../geometry/member';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { rafterLength, type GridParams } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import type { PurlinParams } from '../../model/secondary';
import { panneFaitiere } from '../../model/versants';
import { runChecks } from '../index';
import { bandesDesLisses } from '../lisses';
import { chargeDeLaFaitiere } from '../pannes';
import { reactionLierne } from '../secondary';
import type { CheckLine } from '../types';

/**
 * TOITURES À DEUX PENTES DIFFÉRENTES, OU À UNE SEULE.
 *
 * ⚠ Une panne se vérifiait sur la moyenne des deux pentes et sur l'entraxe du versant gauche ;
 * une lierne, sur la moitié de la portée, même quand le versant la couvre tout entière. Le même
 * bâtiment, regardé de l'autre bout, ne donnait pas les mêmes taux.
 */

const P = DEFAULT_PROJECT;
interface Variante {
  readonly grid?: Partial<GridParams>;
  readonly pannes?: Partial<PurlinParams>;
  readonly charges?: Partial<ProjectParams['loads']['loads']>;
  readonly eurocode?: boolean;
}
const projet = ({ grid, pannes, charges, eurocode }: Variante): ProjectParams => ({
  ...P,
  grid: { ...P.grid, ...grid },
  site: { ...P.site, mode: eurocode ? 'eurocode' : 'manuel' },
  loads: { ...P.loads, loads: { ...P.loads.loads, ...charges } },
  secondary: { ...P.secondary, purlins: { ...P.secondary.purlins, ...pannes } },
});
const rapport = (p: ProjectParams) => runChecks(p, buildProject(p));
const pire = (l: readonly CheckLine[], role: string): CheckLine => l.filter((x) => x.role === role).reduce((a, b) => (b.ratio > a.ratio ? b : a));

/** Neige et couverture seules, sans poids propre : tout se refait à la main. */
const NEIGE = { exploitation: 0, neige: 0.6, neigeAccidentelle: 0, ventPression: 0, ventDepression: 0, permanent: 0.3, includeSelfWeight: false };
const L = P.grid.baySpacing;

describe('le bâtiment et son image dans un miroir donnent les mêmes taux', () => {
  for (const [nom, v] of [
    ['charges saisies', {}],
    ['charges du site', { eurocode: true }],
    ['pannes données en nombre', { eurocode: true, pannes: { mode: 'nombre', count: 6 } }],
  ] as [string, Variante][]) {
    it(nom, () => {
      const vus = [
        [8, 25],
        [25, 8],
      ].map(([slope, slopeRight]) => rapport(projet({ ...v, grid: { asymmetric: true, slope: slope as number, slopeRight: slopeRight as number } })));
      const [a, b] = vus.map((r) => {
        const par = new Map<string, number>();
        for (const l of r.lines) par.set(l.role, Math.max(par.get(l.role) ?? 0, l.ratio));
        return [...par].sort(([x], [y]) => x.localeCompare(y));
      });
      expect(a?.length).toBeGreaterThan(6);
      for (const [i, [role, taux]] of (a ?? []).entries()) {
        expect(b?.[i]?.[0]).toBe(role);
        expect(b?.[i]?.[1], role).toBeCloseTo(taux, 6);
      }
    });
  }
});

describe('pannes', () => {
  it('fléchissent dans les deux sens suivant la pente de LEUR versant', () => {
    // 10 et 60 % : le versant raide, 2,86 m en plan, tient en deux intervalles de 1 666 mm.
    const p = projet({ grid: { asymmetric: true, slope: 10, slopeRight: 60 }, charges: NEIGE });
    const alpha = Math.atan(0.6);
    const e = rafterLength(p.grid, 'droite') / 2;
    expect(e).toBeCloseTo(1666, 0);
    // Couverture par mètre de rampant, neige par mètre de projection (N/mm).
    const q = ((1.35 * 0.3 + 1.5 * 0.6 * Math.cos(alpha)) * e) / 1000;
    const l = pire(rapport(p).lines, 'panne');
    expect(Math.abs(l.myEd)).toBeCloseTo((q * Math.cos(alpha) * L ** 2) / 8 / 1e6, 3);
    // Une file de liernes : deux travées de flexion faible.
    expect(Math.abs(l.mzEd)).toBeCloseTo((q * Math.sin(alpha) * (L / 2) ** 2) / 8 / 1e6, 3);
  });

  it('portent l’entraxe de leur versant quand il est donné en nombre', () => {
    // ⚠ Quatre intervalles de chaque côté : 1 077 mm à droite, 4 020 à gauche. Vu de l'autre bout,
    // le calcul retenait 1 077 pour tout le toit, presque quatre fois trop peu.
    const p = projet({ grid: { asymmetric: true, slope: 40, slopeRight: 10 }, pannes: { mode: 'nombre', count: 4 }, charges: NEIGE });
    const alpha = Math.atan(0.1);
    const e = rafterLength(p.grid, 'droite') / 4;
    expect(e).toBeCloseTo(4020, 0);
    const q = ((1.35 * 0.3 + 1.5 * 0.6 * Math.cos(alpha)) * e) / 1000;
    expect(Math.abs(pire(rapport(p).lines, 'panne').myEd)).toBeCloseTo((q * Math.cos(alpha) * L ** 2) / 8 / 1e6, 3);
  });

  it('sans panne faîtière, la dernière porte la couverture jusqu’au faîtage', () => {
    const avec = pire(rapport(projet({ charges: NEIGE })).lines, 'panne');
    const sans = pire(rapport(projet({ charges: NEIGE, pannes: { ridgePurlin: false } })).lines, 'panne');
    expect(sans.myEd / avec.myEd).toBeCloseTo(1.5, 6);
  });

  it('reçoivent du site le vent de leur versant', () => {
    // Couverture et pannes sans poids : il ne reste que la succion, 1,5 × qp × cpe net × entraxe.
    const p = projet({ grid: { slope: 45, slopeRight: 45, slopeUnit: 'degres' }, eurocode: true, charges: { permanent: 0, exploitation: 0, includeSelfWeight: false } });
    const { vent, valeurs } = chargesClimatiques(p);
    // ⚠ Tableau 7.4b, première travée sous vent de pignon : plus de 1,2 × qp, quand le seul
    // tableau 7.4a n'en donnait que 0,2.
    expect(valeurs.ventDepression / vent.qp).toBeGreaterThan(1.2);
    const l = pire(rapport(p).lines, 'panne');
    const e = rafterLength(p.grid, 'gauche') / 8;
    expect(l.myEd).toBeCloseTo((-1.5 * valeurs.ventDepression * e * L ** 2) / 8 / 1e9, 3);
  });
});

describe('panne faîtière', () => {
  const deg = (x: number): number => (x * Math.PI) / 180;

  it('droite sous un toit symétrique : ni son poids ni la neige ne la couchent', () => {
    // ⚠ Elle se vérifiait comme une panne de versant, penchée de la pente du toit.
    const p = projet({});
    const f = chargeDeLaFaitiere(p, { qp: 0, wMur: 0, wToit: 0 });
    const e = rafterLength(p.grid, 'gauche') / 6;
    expect(f?.alpha).toBeCloseTo(0, 12);
    expect(f?.bande).toBeCloseTo(e, 6);
    expect(f?.projection).toBeCloseTo(e * Math.cos(Math.atan(0.1)), 6);
  });

  it('chaque côté la pousse suivant sa normale : ce qui ne s’équilibre pas la couche', () => {
    // 5 et 30° sous qp = 1 kN/m², vent de droite, deux versants poussés : 0,2 + 0,3 à gauche (bande J
    // à 5°) et 0,4 + 0,3 à droite (H à 30°). Elle fait avec chaque versant (5 + 30)/2 = 17,5°.
    const p = projet({ grid: { slope: 5, slopeRight: 30, asymmetric: true, slopeUnit: 'degres' } });
    const [g, d] = panneFaitiere(p)?.versants.map((v) => v.largeur / 1000) as [number, number];
    const f = chargeDeLaFaitiere(p, { qp: 1, wMur: 0, wToit: 0 });
    expect(f?.alpha).toBeCloseTo(deg(12.5), 9);
    expect(f?.vents).toContainEqual({
      fort: expect.closeTo((0.5 * g + 0.7 * d) * Math.cos(deg(17.5)), 6),
      faible: expect.closeTo((0.5 * g - 0.7 * d) * Math.sin(deg(17.5)), 6),
    });
  });

  it('charges saisies : la dépression tapée des deux côtés, la pression d’après celle des façades', () => {
    const p = projet({});
    const e = rafterLength(p.grid, 'gauche') / 6 / 1000;
    const f = chargeDeLaFaitiere(p, { qp: 0, wMur: 0.6, wToit: 0.8 });
    const alpha = Math.atan(0.1);
    expect(f?.succion).toBeCloseTo(0.8 * Math.cos(alpha), 6);
    expect(f?.vents).toContainEqual({ fort: expect.closeTo(-0.8 * e * Math.cos(alpha), 6), faible: expect.closeTo(0, 9) });
    expect(Math.max(...(f?.vents ?? []).map((v) => v.fort)) / e).toBeCloseTo(f?.pression as number, 6);
  });

  it('toit presque plat : c’est elle la plus chargée de toutes, sous la neige et les deux versants poussés', () => {
    const p = projet({ grid: { slope: 2, slopeRight: 2 }, charges: { ...NEIGE, ventPression: 0.6, ventDepression: 0.01 } });
    const e = rafterLength(p.grid, 'gauche') / 6 / 1000;
    const alpha = Math.atan(0.02);
    // Neige dominante, vent d'accompagnement : qp = 0,6 kN/m², J +0,2 d'un côté, H +0,0 de l'autre, cpi −0,3.
    const q = (1.35 * 0.3 + 1.5 * 0.6 * Math.cos(alpha)) * e + 0.9 * 0.6 * ((0.5 + 0.3) / 2) * e * Math.cos(alpha);
    const l = pire(rapport(p).lines, 'panne');
    expect(l.myEd).toBeCloseTo((q * (L / 1000) ** 2) / 8, 3);
  });

  it('le rapport dit en une phrase le vent de chaque versant et le sien', () => {
    const phrases = (p: ProjectParams): string[] =>
      rapport(p).lines.flatMap((l) => (l.role === 'panne' ? l.avertissements.filter((a) => /^Vent examiné/.test(a)) : []));
    expect(phrases(projet({}))).toEqual([expect.stringMatching(/^Vent examiné dans les deux sens : dépression 0,\d\d et pression descendante 0,\d\d kN\/m² ; faîtière, 0,\d\d et 0,\d\d kN\/m² \(EN/)]);
    // Penchée, la faîtière d'un toit dissymétrique est une autre pièce : elle a sa ligne.
    expect(phrases(projet({ grid: { asymmetric: true, slope: 10, slopeRight: 30 } }))).toEqual([
      expect.stringMatching(/ : versant gauche \(5,7°\), dépression .* ; versant droit \(16,7°\), [^;]*$/),
      expect.stringMatching(/ : faîtière, dépression [^;]*$/),
    ]);
    // Sans vent, rien à en dire.
    expect(phrases(projet({ charges: NEIGE }))).toEqual([]);
  });
});

describe('liernes', () => {
  const traction = (p: ProjectParams): number => pire(rapport(p).lines, 'lierne').nEd;
  /** Par panne suspendue, à la pente donnée (kN). */
  const parPanne = (alpha: number, e: number): number => (((1.35 * 0.3 + 1.5 * 0.6 * Math.cos(alpha)) * e) / 1000) * Math.sin(alpha) * L * reactionLierne(1) * 1e-3;

  it('toit à deux pentes : celle du haut suspend toutes les pannes de son versant', () => {
    const p = projet({ charges: NEIGE });
    expect(traction(p)).toBeCloseTo(6 * parPanne(Math.atan(0.1), rafterLength(p.grid, 'gauche') / 6), 3);
  });

  it('toit à une pente : son versant fait toute la portée, elle en suspend deux fois plus', () => {
    // ⚠ Le compte se faisait sur la moitié de la portée : la lierne était calculée pour six pannes sur douze.
    const p = projet({ grid: { roofType: 'monopente' }, charges: NEIGE });
    expect(traction(p)).toBeCloseTo(12 * parPanne(Math.atan(0.1), rafterLength(p.grid, 'gauche') / 12), 3);
  });

  it('toit dissymétrique : le versant qui tire le plus décide', () => {
    const p = projet({ grid: { asymmetric: true, slope: 10, slopeRight: 40 }, charges: NEIGE });
    const plat = 9 * parPanne(Math.atan(0.1), rafterLength(p.grid, 'gauche') / 9);
    const raide = 3 * parPanne(Math.atan(0.4), rafterLength(p.grid, 'droite') / 3);
    expect(traction(p)).toBeCloseTo(Math.max(plat, raide), 3);
  });

  it('toit à une pente : le rapport dit ce qu’elles tirent sur la panne du haut, que rien n’équilibre', () => {
    const l = pire(rapport(projet({ grid: { roofType: 'monopente' }, charges: NEIGE })).lines, 'lierne');
    expect(l.avertissements.join(' ')).toMatch(/dernière panne/);
    expect(pire(rapport(projet({ charges: NEIGE })).lines, 'lierne').avertissements.join(' ')).not.toMatch(/dernière panne/);
  });
});

describe('lisses', () => {
  it('⚠ la succion d’angle d’une façade ne dépend pas de la pente du toit', () => {
    // Tableau 7.1 : zone A, −1,2, plus la surpression intérieure 0,2. On prenait la succion des
    // pannes : à 30°, la lisse d'angle perdait la moitié de sa charge.
    for (const slope of [5, 30]) {
      const p = projet({ grid: { slope, slopeRight: slope, slopeUnit: 'degres' }, eurocode: true });
      const model = buildProject(p);
      const w = Math.round(140 * chargesClimatiques(p).vent.qp) / 100;
      const bandes = bandesDesLisses(p, model);
      const lignes = runChecks(p, model).lines.filter((l) => l.role === 'lisse' && l.combinaison.includes('1,50 W'));
      expect(lignes.length, `à ${slope}°`).toBeGreaterThan(0);
      for (const l of lignes) {
        const attendus = model.members.filter((m) => m.mark === l.mark).map((m) => (1.5 * w * (bandes.get(m.id) ?? 0) * cutLengths(m).axis ** 2) / 8 / 1e9);
        expect(l.myEd, `${l.mark} à ${slope}°`).toBeCloseTo(Math.max(...attendus), 3);
      }
    }
  });
});
