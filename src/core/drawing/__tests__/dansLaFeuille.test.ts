import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { avecRetouches, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import { contourJarret } from '../../geometry/jarret';
import { v3, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { FreeMember, ProjectParams } from '../../model/project';
import { buildSheets } from '../buildSheets';
import { FORMATS } from '../layout';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';
import { sheetElevations } from '../sheets/elevations';
import { sheetCoupe } from '../sheets/ensemble';
import { sheetFacade, type Face } from '../sheets/facades';
import { sheetsMontage } from '../sheets/montage';
import { sheetPlan } from '../sheets/plan';
import { pointsDe } from './textesSuperposes';

/**
 * RIEN NE SORT DE LA FEUILLE.
 *
 * ⚠ Ce qui dépasse d'une planche est perdu à l'impression, et rien ne le dit : le
 * modèle est juste, le tracé valide, seule la feuille est trop petite. Le générateur
 * pose ses pièces où on les attend ; la main les pose où elle veut.
 */

const OPTS = { page: 1, total: 60, meta: D.meta };

const contourDe = (e: DrawEntity): readonly Pt[] =>
  e.kind === 'arc' ? Array.from({ length: 13 }, (_, i) => ({ x: e.c.x + e.r * Math.cos(e.a0 + ((e.a1 - e.a0) * i) / 12), y: e.c.y + e.r * Math.sin(e.a0 + ((e.a1 - e.a0) * i) / 12) })) : pointsDe(e);

/** Ce qui dépasse de chaque feuille, et de combien. */
const dehors = (planches: readonly Sheet[]): string[] =>
  planches.flatMap((s) => {
    const { largeur, hauteur } = FORMATS[s.format];
    const sortis = s.scene.entities.map((e) => Math.max(...contourDe(e).map((q) => Math.max(-q.x, -q.y, q.x - largeur, q.y - hauteur)))).filter((mm) => mm > 0.5);
    return sortis.length > 0 ? [`${s.id} : ${sortis.length} traits, jusqu’à ${Math.max(...sortis).toFixed(0)} mm`] : [];
  });

const dossier = (p: ProjectParams): Sheet[] => {
  const m = buildProject(p);
  return buildSheets(m, p, buildBom(p, m));
};
const planche = (l: readonly Sheet[], id: string): Sheet => l.find((s) => s.id === id) as Sheet;
const ecrits = (s: Sheet): string[] => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));

/** Les vues qui montrent tout le bâtiment, et ce qu'on a posé autour. */
const vuesDEnsemble = (p: ProjectParams): Sheet[] => {
  const m = buildProject(p);
  return [
    sheetPlan(m, p, [{ lettre: 'A', x: 12000 }], OPTS),
    sheetElevations(m, p, OPTS),
    ...(['avant', 'arriere', 'ouest', 'est'] satisfies Face[]).map((face) => sheetFacade(m, p, face, OPTS)),
    sheetCoupe(m, p, 2, 'A', OPTS),
    sheetCoupe(m, p, 0, 'B', OPTS),
    ...sheetsMontage(m, p, OPTS),
  ];
};

const libre = (start: Vec3, end: Vec3, extra: Partial<FreeMember> = {}): FreeMember => ({ id: 'L1', label: '', profile: 'HEA 200', grade: 'S235', start, end, rotation: 0, role: 'poteau', ...extra });
const avec = (...freeMembers: FreeMember[]): ProjectParams => ({ ...D, freeMembers });

describe('un jarret plus long que la zone détaillée', () => {
  it.each(['vierge, monopente', 'batiment-industriel, monopente'])('se montre en entier au poteau haut : %s', (nom) => {
    const [, p] = projetsDEpreuve().find(([n]) => n === nom)!;
    const l = dossier(p);
    expect(dehors(l)).toEqual([]);
    // Sa longueur entière est cotée, de la platine à sa pointe.
    const j = contourJarret(buildProject(p).haunches.find((h) => h.id === '2-JD')!);
    expect(ecrits(planche(l, 'detail-faitage'))).toContain(`${Math.round(Math.abs(j.pointe.y - j.bas.y))}`);
  });

  it('allongé à la main, il agrandit la vue du genou', () => {
    const p = avecRetouches(D, { jarrets: { '2-JG': { longueur: 5600 } } });
    const l = dossier(p);
    expect(dehors(l)).toEqual([]);
    expect(planche(l, 'detail-genou').echelle).toBeGreaterThan(planche(dossier(D), 'detail-genou').echelle);
  });
});

describe('une pièce posée loin du bâtiment', () => {
  it('se montre sur le plan même debout, vue en bout', () => {
    // ⚠ Une barre vue en bout n'a pas de silhouette : elle ne comptait pas dans le cadrage.
    const p = avec(libre(v3(12000, -25000, 0), v3(12000, -25000, 8000)));
    const l = vuesDEnsemble(p);
    expect(dehors(l)).toEqual([]);
    const sections = (q: ProjectParams): number => sheetPlan(buildProject(q), q, [], OPTS).scene.entities.filter((e) => e.kind === 'hachure').length;
    expect(sections(p)).toBe(sections(D) + 1);
  });

  it('ne change pas l’échelle des coupes pour les pannes et les lisses, qui tiennent dans les marges', () => {
    const [seul, borde] = [D, avec(libre(v3(0, -350, 1500), v3(30000, -350, 1500), { role: 'lisse' }))].map((p) => sheetCoupe(buildProject(p), p, 2, 'A', OPTS));
    expect([borde!.format, borde!.echelle]).toEqual([seul!.format, seul!.echelle]);
  });

  it('tient encore à un kilomètre, au bout de la liste des échelles', () => {
    const p = avec(libre(v3(990_000, 5000, 0), v3(999_000, 5000, 0), { role: 'panne' }), libre(v3(5000, -999_000, 0), v3(5000, -990_000, 0), { id: 'L2', role: 'panne' }));
    expect(dehors(vuesDEnsemble(p))).toEqual([]);
  });

  it('laisse à chaque pignon la largeur qu’il demande sur la planche d’élévations', () => {
    // Une lisse de 30 m au pignon ouest : le plus large des deux débordait de sa moitié de feuille.
    const p = avec(libre(v3(0, -30000, 3000), v3(0, 0, 3000), { role: 'lisse', profile: 'UPE 160' }));
    const s = sheetElevations(buildProject(p), p, OPTS);
    expect(s.echelle).toBe(100);
    expect(dehors([s])).toEqual([]);
  });
});

describe('une barre biaise', () => {
  it('se coupe là où le plan la tranche, et non à son origine', () => {
    /** Centre des sections de tubes : la seule hachure ronde de la coupe. */
    const rond = (p: ProjectParams): Pt[] =>
      sheetCoupe(buildProject(p), p, 2, 'A', OPTS).scene.entities.flatMap((e) => {
        if (e.kind !== 'hachure' || e.trous.length !== 1) return [];
        const [xs, ys] = [e.contour.map((q) => q.x), e.contour.map((q) => q.y)];
        return [{ x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }];
      });
    const tube = { profile: 'CHS 88.9x4', role: 'panne' as const };
    // La file 3 passe à x = 12 000 : à mi-longueur de la première, le long de la seconde.
    const biaise = rond(avec(libre(v3(-28000, 1000, 1000), v3(52000, 9000, 5000), tube)));
    const droite = rond(avec(libre(v3(0, 5000, 3000), v3(30000, 5000, 3000), tube)));
    expect(biaise).toHaveLength(1);
    expect(biaise[0]!.x).toBeCloseTo(droite[0]!.x, 2);
    expect(biaise[0]!.y).toBeCloseTo(droite[0]!.y, 2);
  });
});

describe('un bâtiment très long', () => {
  it('passe au 1:1000 plutôt que de sortir de la feuille', () => {
    const p: ProjectParams = { ...D, grid: { ...D.grid, nBays: 60, baySpacing: 10_000 } };
    const m = buildProject(p);
    const l = [sheetPlan(m, p, [], OPTS), sheetElevations(m, p, OPTS), sheetFacade(m, p, 'avant', OPTS)];
    expect(dehors(l)).toEqual([]);
  });
});
