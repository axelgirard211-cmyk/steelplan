import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { getProfile } from '../../catalog/index';
import { avecRetouches, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import { redimensionner } from '../../edition3d/regler';
import { tracerTole } from '../../edition3d/tracer';
import type { Retouche } from '../../edition3d/carnet';
import { contourJarret } from '../../geometry/jarret';
import { v3, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { FreeMember, ProjectParams } from '../../model/project';
import { buildSheets } from '../buildSheets';
import { FORMATS } from '../layout';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';
import { sheetDetail, type DetailKind } from '../sheets/detail';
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

describe('une tôle plus longue que la zone détaillée', () => {
  const detail = (p: ProjectParams, kind: DetailKind): Sheet => sheetDetail(buildProject(p), p, kind, OPTS) as Sheet;
  const retouche = (r: Retouche | string): ProjectParams => {
    if (typeof r === 'string') throw new Error(`refus : ${r}`);
    return { ...D, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
  };
  const plat = (vers: Vec3, porteur: string, ...sommets: Vec3[]): ProjectParams =>
    retouche(tracerTole(D, buildProject(D), { sommets, vers, epaisseur: 10, nuance: 'S235', porteur }));
  /** Le trait brisé qui dit qu'une pièce continue. */
  const ruptures = (s: Sheet): number => s.scene.entities.filter((e) => e.kind === 'polyligne' && !e.fermee && e.points.length === 6 && e.layer === 'contour-fin').length;
  const marque = (p: ProjectParams): string => buildProject(p).plates.find((pl) => pl.kind === 'libre')?.mark ?? '';

  it.each([
    // Son origine est à trois mètres du nœud : jugée là, elle manquait au détail.
    ['de face, au genou', 'genou', plat(v3(1, 0, 0), '2-PG', v3(12000, 300, 5300), v3(12000, 6300, 5300), v3(12000, 6300, 5450), v3(12000, 300, 5450))],
    ['de chant, au pied d’une palée', 'palee', plat(v3(0, 0, 1), '1-PG', v3(5000, -100, 100), v3(11000, -100, 100), v3(11000, 100, 100), v3(5000, 100, 100))],
  ] as const)('s’y coupe comme une barre : %s', (_, kind, p) => {
    const [seule, s] = [detail(D, kind), detail(p, kind)];
    expect(dehors([s])).toEqual([]);
    expect(ruptures(s)).toBeGreaterThan(ruptures(seule));
    expect(ecrits(s)).toContain(marque(p));
    expect(s.echelle).toBe(seule.echelle);
  });

  it('agrandit la vue quand c’est la platine du nœud', () => {
    const p = retouche(redimensionner(D, buildProject(D), '2-PG-PLP', { largeur: 3000, hauteur: 3000 }));
    const s = detail(p, 'pied');
    expect(dehors([s])).toEqual([]);
    expect(s.echelle).toBeGreaterThan(detail(D, 'pied').echelle);
    // Cotée d'un bord à l'autre.
    expect(ecrits(s)).toContain('3000');
  });
});

describe('le poteau d’un détail', () => {
  it('garde ses deux semelles : il ne s’interrompt qu’en hauteur', () => {
    // ⚠ Celui d'un grand auvent est plus large que son assemblage : le cadre lui rognait la semelle de dehors.
    const [, p] = projetsDEpreuve().find(([n]) => n === 'batiment-industriel, monopente')!;
    const m = buildProject(p);
    const s = sheetDetail(m, p, 'faitage', OPTS) as Sheet;
    const h = getProfile(m.members.find((x) => x.id === '2-PD')!.profileId).h / s.echelle;
    const debout = s.scene.entities.flatMap((e) => (e.kind === 'ligne' && e.layer === 'contour' && Math.abs(e.a.x - e.b.x) < 1e-6 && Math.abs(e.a.y - e.b.y) > 40 ? [e.a.x] : []));
    expect(Math.max(...debout) - Math.min(...debout)).toBeCloseTo(h, 2);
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
