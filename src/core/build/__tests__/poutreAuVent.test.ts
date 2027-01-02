import { describe, expect, it } from 'vitest';
import { runChecks } from '../../checks/index';
import { comptesDePalees, diagonalesSeules, partsDesDiagonales } from '../../checks/palees';
import { effacer } from '../../edition3d/effacer';
import { cutLengths, type Member } from '../../geometry/member';
import type { BracingShape } from '../../model/bracing';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import { rafterLength } from '../../model/grid';
import { noeudsDePoutreAuVent, VERSANT_EN_PANNEAUX } from '../../model/poutreAuVent';
import type { ProjectParams } from '../../model/project';
import { getTemplate } from '../../model/templates';
import { isValid, validateProject } from '../../model/validate';
import { versantDePannes } from '../../model/versants';
import { buildProject } from '../buildProject';
import type { StructuralModel } from '../types';

/**
 * POUTRE AU VENT DES GRANDS VERSANTS.
 *
 * ⚠ Une seule croix par versant, quelle que soit sa longueur : au-delà de 24 m, ses diagonales se
 * couchaient presque le long des traverses, ne se livraient plus d'une pièce et, vers 30 m, ne
 * trouvaient plus de gousset.
 */
const portique = (span: number, grid: Partial<ProjectParams['grid']> = {}, shape: BracingShape = 'croix'): ProjectParams => ({
  ...D,
  grid: { ...D.grid, span, nBays: 3, ...grid },
  frame: { ...D.frame, columnProfile: 'HEB 300', rafterProfile: 'IPE 600', haunch: { enabled: true, length: 3000, depth: 1150 } },
  bracing: { ...D.bracing, roof: { ...D.bracing.roof, shape } },
});
const ferme = (span: number): ProjectParams => {
  const p = getTemplate('batiment-industriel')!.build();
  return { ...p, grid: { ...p.grid, span, nBays: 3 }, frame: { ...p.frame, enabled: false }, truss: { ...D.truss, enabled: true, nPanels: 28, topChordProfile: 'L 120x120x12', doubleAngles: true } };
};
const tubes = (m: StructuralModel): Member[] => m.members.filter((x) => x.id.startsWith('CVT-'));
/** Angle d'une diagonale avec la traverse (°). */
const angle = (m: Member): number => (Math.atan2(Math.abs(m.end.x - m.start.x), Math.hypot(m.end.y - m.start.y, m.end.z - m.start.z)) * 180) / Math.PI;

const GRANDS: readonly (readonly [string, ProjectParams])[] = [
  ['portique de 50 m', portique(50_000)],
  ['portique de 60 m', portique(60_000)],
  ['portique de 60 m, travées de 7,5 m', portique(60_000, { baySpacing: 7500 })],
  ['une seule pente, 30 m', portique(30_000, { roofType: 'monopente' })],
  ['portique de 60 m, en K', portique(60_000, {}, 'k')],
  ['portique de 60 m, diagonales simples', portique(60_000, {}, 'diagonale')],
  ['ferme de 52 m', ferme(52_000)],
];

describe('poutre au vent : où elle se découpe', () => {
  it('garde une seule croix jusqu’à 24 m de versant', () => {
    expect(VERSANT_EN_PANNEAUX).toBe(24_000);
    const p = portique(47_000);
    expect(rafterLength(p.grid, 'gauche')).toBeLessThan(24_000);
    expect(noeudsDePoutreAuVent(p, 'gauche')).toEqual([0, 23_500]);
    // Son nom ne change pas : les retouches à la main des projets enregistrés le retrouvent.
    expect(tubes(buildProject(p)).map((x) => x.id)).toContain('CVT-0-0-d1');
  });

  it('au-delà, chaque nœud intermédiaire est au droit d’une panne', () => {
    for (const [nom, p] of GRANDS) {
      const noeuds = noeudsDePoutreAuVent(p, 'gauche');
      const pannes = versantDePannes(p, 'gauche').pannes.map((l) => l.y);
      expect(noeuds.length, nom).toBeGreaterThan(2);
      for (const y of noeuds.slice(1, -1)) expect(Math.min(...pannes.map((q) => Math.abs(q - y))), nom).toBeLessThan(1e-6);
      expect([...noeuds].sort((a, b) => a - b), nom).toEqual(noeuds);
    }
  });

  it('découpe chaque versant d’un toit dissymétrique pour lui-même', () => {
    const p = portique(40_000, { asymmetric: true, slope: 5, slopeRight: 15 });
    const [g, d] = (['gauche', 'droite'] as const).map((c) => [rafterLength(p.grid, c), noeudsDePoutreAuVent(p, c).length] as const) as [[number, number], [number, number]];
    expect([g, d].filter(([l]) => l > 24_000)).toHaveLength(1);
    for (const [l, n] of [g, d]) expect(n > 2).toBe(l > 24_000);
  });

  it('sans panne, rien ne ferait montant : la croix reste entière', () => {
    const p = portique(60_000);
    const nu = { ...p, secondary: { ...p.secondary, purlins: { ...p.secondary.purlins, enabled: false } } };
    expect(noeudsDePoutreAuVent(nu, 'gauche')).toHaveLength(2);
    expect(validateProject(nu).filter((i) => i.path === 'bracing.roof').map((i) => i.level)).toEqual(['avertissement']);
    expect(validateProject(p).filter((i) => i.path === 'bracing.roof')).toEqual([]);
  });
});

describe.each(GRANDS)('poutre au vent en panneaux — %s', (_, p) => {
  const m = buildProject(p);

  it('le projet est recevable', () => expect(isValid(validateProject(p))).toBe(true));

  it('aucune diagonale n’est trop couchée, ni plus longue qu’une barre du commerce', () => {
    expect(tubes(m).length).toBeGreaterThan(0);
    for (const t of tubes(m)) {
      expect(angle(t), t.id).toBeGreaterThan(30);
      expect(cutLengths(t).max, t.id).toBeLessThanOrEqual(12_000 - 20);
    }
  });

  it('chaque diagonale a son gousset à ses deux bouts', () => {
    for (const t of tubes(m)) expect(m.plates.filter((pl) => pl.kind === 'plat-tube' && pl.porteur === t.id).length, t.id).toBe(2);
  });

  it('les deux brins de chaque panneau se croisent, et rien n’est compté en plus', () => {
    expect(diagonalesSeules(p, m)).toEqual([]);
    expect(partsDesDiagonales(p, m)).toEqual([]);
  });

  it('le rapport dit l’effort des pannes qui font montant, sauf en K', () => {
    const dit = runChecks(p, m).hypotheses.filter((h) => h.includes('font montant'));
    expect(dit).toHaveLength(p.bracing.roof.shape === 'k' ? 0 : 1);
    if (dit[0]) expect(dit[0]).toMatch(/[\d,]+ kN/);
  });
});

describe('une poutre au vent amputée', () => {
  const p = portique(60_000);
  const m = buildProject(p);
  const sans = (motif: RegExp): ProjectParams => {
    const r = effacer(p, m, tubes(m).filter((x) => motif.test(x.id)).map((x) => x.id));
    if (r === null || typeof r === 'string') throw new Error(`refus : ${r}`);
    return { ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
  };
  const compte = (q: ProjectParams) => comptesDePalees(q, buildProject(q)).get('toiture|0');

  it('⚠ un seul panneau effacé, elle ne conduit plus rien : l’autre prend tout', () => {
    expect(compte(p)).toMatchObject({ avant: 2, apres: 2 });
    const q = sans(/^CVT-0-0-p2-/);
    expect(compte(q)).toMatchObject({ avant: 2, apres: 1 });
    expect(new Map(partsDesDiagonales(q, buildProject(q))).get('CVT-2-0-p1-d1')).toBe(2);
  });

  it('un brin effacé laisse l’autre seul, et la poutre entière', () => {
    const q = sans(/^CVT-0-0-p2-d2$/);
    expect(compte(q)).toMatchObject({ avant: 2, apres: 2 });
    expect(diagonalesSeules(q, buildProject(q)).map((x) => x.id)).toEqual(['CVT-0-0-p2-d1']);
  });

  it('le panneau redessiné à la main la rétablit', () => {
    const q = sans(/^CVT-0-0-p2-/);
    const noeuds = [...m.noeuds].filter(([id]) => id.startsWith('CVT-0-0-p2-'));
    const freeMembers = noeuds.map(([id, [start, end]]) => ({ id, profile: p.bracing.roof.profile, grade: p.bracing.grade, start, end, rotation: 0, label: id, role: 'contreventement' as const }));
    expect(compte({ ...q, freeMembers })).toMatchObject({ avant: 2, apres: 2 });
  });
});
