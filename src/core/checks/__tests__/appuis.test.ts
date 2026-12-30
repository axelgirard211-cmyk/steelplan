import { describe, expect, it } from 'vitest';
import { barresAssemblees } from '../../analysis/retouches';
import { buildProject } from '../../build/buildProject';
import { avecRetouches, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import type { Retouche } from '../../edition3d/carnet';
import { couper } from '../../edition3d/couper';
import { effacerTout } from '../../edition3d/ensemble';
import { translation } from '../../edition3d/mouvement';
import { deplacer } from '../../edition3d/mouvoir';
import { percer } from '../../edition3d/percer';
import { changer } from '../../edition3d/proprietes';
import { tracerBarre, tracerTole } from '../../edition3d/tracer';
import { memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { v3, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { getTemplate } from '../../model/templates';
import { boutsLibres } from '../appuis';
import { runChecks } from '../index';
import { SANS_ASSEMBLAGE } from '../retouches';
import { resultatDe, resumerVerifications, type ChecksReport, type CheckLine } from '../types';

/*
 * CE QUI NE TIENT PLUS À RIEN, une fois son appui effacé ou déplacé à la main.
 *
 * ⚠ Un portique effacé tout entier ne manquait à personne : ses pannes et ses lisses restaient
 * « vérifiées », à 0,56 et 0,77, un bout dans le vide. Et une panne coupée en deux au milieu de
 * sa portée se vérifiait comme deux pannes de trois mètres.
 */

const D = DEFAULT_PROJECT;
const M = buildProject(D);
const avec = (p: ProjectParams, r: Retouche | string | null): ProjectParams => {
  if (r === null || typeof r === 'string') throw new Error(`refus : ${r}`);
  return { ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
};
interface Lu {
  readonly m: StructuralModel;
  readonly r: ChecksReport;
  readonly sansAppui: readonly string[];
  readonly de: (id: string) => { readonly ligne: CheckLine | null; readonly raison: string | null };
}
const lire = (p: ProjectParams): Lu => {
  const m = buildProject(p);
  const r = runChecks(p, m);
  return { m, r, sansAppui: r.sansAppui.map((x) => x.id).sort(), de: (id) => resultatDe(r, m.members.find((b) => b.id === id) as Member) };
};
/** Le projet d'origine, une retouche sans effet mise à part : le rapport y est tenu pièce par pièce. */
const N = lire(avecRetouches(D, { barres: { 'LI-inconnue': { efface: true } } }));
const taux = (x: Lu, id: string): number => x.de(id).ligne?.ratio ?? NaN;
const triees = (l: readonly Member[]): string[] => l.map((m) => m.id).sort();
const vers = (x: number, y: number, z: number): ReturnType<typeof translation> => translation(v3(x, y, z));

const OUVERT: ProjectParams = {
  ...D,
  ouvertures: {
    ...D.ouvertures,
    enabled: true,
    items: [
      { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4000, allege: 0 },
      { id: 'F1', face: 'long-pan-gauche', type: 'chassis', position: 13500, largeur: 2000, hauteur: 1200, allege: 1200 },
      { id: 'P2', face: 'pignon-est', type: 'porte', position: 6000, largeur: 1200, hauteur: 2200, allege: 0 },
    ],
  },
};

describe('un bâtiment dont on n’a rien effacé', () => {
  it.each([['par défaut', D] as const, ['percé d’ouvertures', OUVERT] as const, ...projetsDEpreuve()])('n’a aucune barre sans appui : %s', (_, p) => {
    const m = buildProject(p);
    const { laches, aboutees, aAssembler } = boutsLibres(m, barresAssemblees(m));
    expect(laches.map((x) => x.barre.id)).toEqual([]);
    expect(aboutees).toEqual([]);
    // Seule la tête d'un potelet sous une ferme reste à dessiner : le rapport en donne la poussée.
    expect(aAssembler.filter((x) => !(p.truss.enabled && x.role === 'potelet')).map((x) => x.id)).toEqual([]);
  });

  it('n’en a pas davantage quand la main laisse tout assemblé', () => {
    for (const r of [
      deplacer(D, M, ['PA-g3-2'], vers(0, 60, 6)),
      deplacer(D, M, ['LI-01-3'], vers(0, 0, 200)),
      changer(D, M, ['3-PG'], { profil: 'IPE 300' }),
      changer(D, M, ['3-TG'], { profil: 'IPE 500' }),
    ]) {
      const x = lire(avec(D, r));
      expect(x.sansAppui).toEqual([]);
      expect(x.r.hypotheses.join('\n')).not.toMatch(/sans appui|sans être assemblées/);
    }
  });
});

describe('l’appui effacé', () => {
  it('un portique entier : les pannes et les lisses qui s’y arrêtaient n’ont plus de taux', () => {
    const x = lire(avec(D, effacerTout(D, M, triees(M.members.filter((m) => m.id.startsWith('3-'))))));
    const file = M.members.find((m) => m.id === '3-PG')?.start.x as number;
    const portees = M.members.filter((m) => ['panne', 'lisse'].includes(m.role) && [m.start.x, m.end.x].some((v) => Math.abs(v - file) < 200));
    expect(portees.length).toBeGreaterThan(40);
    expect(x.sansAppui).toEqual(triees(portees));
    expect(resumerVerifications(x.r).sansAppui).toBe(portees.length);
    for (const { id } of portees) {
      expect(x.de(id)).toEqual({ ligne: null, raison: 'un de ses bouts ne tient plus à rien : il lui faut un appui' });
      expect(x.r.parPiece.get(id)).toMatchObject({ tombe: true });
    }
    expect(x.r.hypotheses.join('\n')).toMatch(/⚠ Barres sans appui : /);
    // Celles des autres travées, de même repère, gardent leur taux.
    expect(taux(x, 'PA-g3-0')).toBeCloseTo(taux(N, 'PA-g3-0'), 4);
    expect(taux(x, 'LI-01-0')).toBeCloseTo(taux(N, 'LI-01-0'), 4);
  });

  it('un potelet : les lisses du pignon qu’il coupait', () => {
    const x = lire(avec(D, effacerTout(D, M, ['PT-01'])));
    expect(x.sansAppui).toEqual(triees(M.members.filter((m) => /^LIP-0\d-[12]$/.test(m.id))));
  });

  it('le portique déplacé de deux mètres les lâche aussi', () => {
    const x = lire(avec(D, deplacer(D, M, triees(M.members.filter((m) => m.id.startsWith('2-'))), vers(2000, 0, 0))));
    expect(x.sansAppui).toContain('PA-g3-1');
    expect(x.sansAppui).toContain('PA-g3-2');
    expect(x.sansAppui).not.toContain('PA-g3-3');
  });

  it('une panne coupée au milieu de sa portée tombe, et ses voisines prennent sa part', () => {
    const x = lire(avec(D, couper(D, M, 'PA-g5-2', 3000)));
    const morceaux = x.m.members.filter((m) => m.id.startsWith('LIBRE-') && m.role === 'panne');
    expect(morceaux).toHaveLength(2);
    expect(x.sansAppui).toEqual(triees(morceaux));
    // Une bande et demie au lieu d'une.
    const moment = (l: Lu, id: string): number => Math.abs(l.de(id).ligne?.myEd ?? NaN);
    for (const id of ['PA-g4-2', 'PA-g6-2']) expect(moment(x, id) / moment(N, id), id).toBeCloseTo(1.5, 1);
    expect(moment(x, 'PA-g4-1')).toBeCloseTo(moment(N, 'PA-g4-1'), 4);
  });

  it('une diagonale coupée ne compte plus dans sa croix', () => {
    const d = M.members.find((m) => m.id.startsWith('CVP-') && m.id.endsWith('-d1')) as Member;
    const x = lire(avec(D, couper(D, M, d.id, 3000)));
    expect(x.sansAppui).toHaveLength(2);
    // L'autre brin travaille seul : le vent le tire, puis le comprime.
    const autre = d.id.replace(/1$/, '2');
    expect(x.de(autre).ligne?.gouverne).toBe('flambement');
    expect(x.r.hypotheses.join('\n')).toMatch(/Diagonales que rien ne croise : /);
  });

  it('une lisse lâchée ne maintient plus le poteau où pend son autre bout', () => {
    // Deux travées, le portique du milieu effacé : toutes les lisses des long-pans ont perdu un appui.
    const p: ProjectParams = { ...D, grid: { ...D.grid, nBays: 2 } };
    const m = buildProject(p);
    const x = lire(avec(p, effacerTout(p, m, triees(m.members.filter((b) => b.id.startsWith('1-'))))));
    const intact = lire(avecRetouches(p, { barres: { 'LI-inconnue': { efface: true } } }));
    expect(intact.de('0-PG').ligne?.lcrZ).toBeLessThan(2500);
    expect(x.de('0-PG').ligne?.lcrZ).toBeGreaterThan(5500);
  });
});

describe('une barre qui passe contre son appui sans y être assemblée', () => {
  const dit = (x: Lu, id: string): boolean => x.de(id).ligne?.avertissements.includes(SANS_ASSEMBLAGE) ?? false;

  it('se calcule comme tenue, et le dit : une panne sans son échantignolle', () => {
    const x = lire(avec(D, effacerTout(D, M, ['AT-g2-2'])));
    expect(x.sansAppui).toEqual([]);
    // L'échantignolle tenait le bout de deux pannes, une de chaque travée.
    for (const id of ['PA-g3-1', 'PA-g3-2']) expect(dit(x, id), id).toBe(true);
    for (const id of ['PA-g3-3', 'PA-g2-2', 'PA-d9-2']) expect(dit(x, id), id).toBe(false);
    expect(taux(x, 'PA-g3-2')).toBeCloseTo(taux(N, 'PA-g3-2'), 4);
    expect(x.r.hypotheses.join('\n')).toMatch(/⚠ Barres qui se touchent sans être assemblées : /);
  });

  it('ou une panne dessinée sur les traverses', () => {
    const tracer = (z: number): ProjectParams => avec(D, tracerBarre(D, { profil: 'IPE 160', nuance: 'S235', start: v3(6000, 5000, z), end: v3(12000, 5000, z), role: 'panne' }));
    const posee = lire(tracer(6700));
    expect(posee.sansAppui).toEqual([]);
    expect(dit(posee, 'LIBRE-L1')).toBe(true);
    // Cinq mètres plus haut, elle ne touche rien.
    const enLAir = lire(tracer(12000));
    expect(enLAir.r.sansAppui).toEqual([expect.objectContaining({ id: 'LIBRE-L1', bouts: 2 })]);
    expect(enLAir.de('LIBRE-L1').raison).toMatch(/^ses deux bouts/);
  });

  it('n’accuse pas la main de ce que le générateur laisse lui-même à assembler', () => {
    // ⚠ Sous une ferme, les potelets n'ont pas d'attache de tête.
    const p = getTemplate('ferme-treillis')!.build();
    const m = buildProject(p);
    expect(boutsLibres(m, barresAssemblees(m)).aAssembler.map((b) => b.role)).toContain('potelet');
    const panne = m.members.find((b) => b.role === 'panne') as Member;
    const x = lire(avec(p, deplacer(p, m, [panne.id], vers(0, 60, 6))));
    expect(x.r.hypotheses.join('\n')).not.toMatch(/sans être assemblées/);
  });
});

describe('une panne coupée puis éclissée', () => {
  /** Une éclisse de 400 × 100 × 8 contre son âme, à cheval sur la coupe, tenue par quatre boulons. */
  const eclissee = (): ProjectParams => {
    const panne = M.members.find((m) => m.id === 'PA-g3-2') as Member;
    const f = memberFrame(panne);
    const contreLAme = (s: number, z: number): Vec3 => sectionPointAt(f, panne.start, s, { y: (getProfile(panne.profileId) as IProfile).tw / 2, z });
    let p = avec(D, couper(D, M, panne.id, 3000));
    const sommets = [contreLAme(2800, -50), contreLAme(3200, -50), contreLAme(3200, 50), contreLAme(2800, 50)];
    p = avec(p, tracerTole(p, buildProject(p), { sommets, vers: f.ay, epaisseur: 8, nuance: 'S235', porteur: null }));
    for (const s of [2850, 2950, 3050, 3150]) p = avec(p, percer(p, buildProject(p), contreLAme(s, 0), f.ay, 18)?.retouche ?? null);
    return p;
  };

  it('n’est ni vérifiée ni tombée : le calcul ne couvre pas cette continuité', () => {
    const x = lire(eclissee());
    const morceaux = x.m.members.filter((m) => m.id.startsWith('LIBRE-') && m.role === 'panne');
    expect(barresAssemblees(x.m).get(morceaux[0]?.id as string)?.has(morceaux[1]?.id as string)).toBe(true);
    expect(x.sansAppui).toEqual([]);
    for (const { id } of morceaux) {
      expect(x.de(id).raison).toMatch(/ne couvre pas cette continuité/);
      expect(x.r.parPiece.get(id)).not.toHaveProperty('tombe');
    }
    // Elle porte toujours sa part : ses voisines n'en prennent pas plus.
    expect(taux(x, 'PA-g2-2')).toBeCloseTo(taux(N, 'PA-g2-2'), 4);
  });
});
