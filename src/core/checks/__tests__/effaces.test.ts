import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { avecRetouches, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import { listerBoulons } from '../../build/bolts';
import type { Plate, StructuralModel } from '../../build/types';
import { changer } from '../../edition3d/proprietes';
import { copier } from '../../edition3d/copier';
import { deplacer } from '../../edition3d/mouvoir';
import { effacer } from '../../edition3d/effacer';
import { translation } from '../../edition3d/mouvement';
import { tracerBarre } from '../../edition3d/tracer';
import type { Retouche } from '../../edition3d/carnet';
import type { Member } from '../../geometry/member';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { runChecks } from '../index';
import type { ChecksReport } from '../types';

/**
 * CE QUE LA MAIN A ÔTÉ, le rapport doit le dire : une pièce qui n'est plus dans le modèle n'y est
 * nommée nulle part, et la vérification qui comptait sur elle se lit comme avant.
 */

const D = DEFAULT_PROJECT;
const M = buildProject(D);
const avec = (p: ProjectParams, r: Retouche | string | null): ProjectParams => {
  if (r === null || typeof r === 'string') throw new Error(`refus : ${r}`);
  return { ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
};
const lire = (p: ProjectParams): { readonly m: StructuralModel; readonly r: ChecksReport } => {
  const m = buildProject(p);
  return { m, r: runChecks(p, m) };
};
const sans = (p: ProjectParams, m: StructuralModel, ids: readonly string[]): { readonly m: StructuralModel; readonly r: ChecksReport } => lire(avec(p, effacer(p, m, ids)));
const dits = (r: ChecksReport, debut: string): string[] => r.hypotheses.filter((h) => h.startsWith(debut));

const AMPUTES = '⚠ Assemblages dont la main a effacé une pièce : ';
const RETOUCHES = '⚠ Assemblages retouchés à la main : ';

describe('une pièce d’assemblage effacée à la main', () => {
  it.each([
    ['2-PG-PLP', 'platine de pied (PO1)'],
    ['2-PG-PLA', 'platine d’about (TR1)'],
    ['2-TG-PLF', 'platine d’about (TR1)'],
    ['2-PG-PF', 'plat de fermeture de poteau (PO1)'],
    ['2-PG-RDBa', 'raidisseur de poteau (PO1)'],
    ['2-JG', 'jarret (TR1)'],
  ])('%s : %s est nommé, le rapport le comptait encore', (id, dit) => {
    const { m, r } = sans(D, M, [id]);
    expect([...m.plates, ...m.haunches].some((x) => x.id === id)).toBe(false);
    expect(dits(r, AMPUTES)).toEqual([`${AMPUTES}${dit}. Leur vérification porte sur le détail courant du projet, où cette pièce est encore : ils restent à justifier.`]);
  });

  it('plusieurs se disent par nature, et chaque repère une fois', () => {
    const { r } = sans(D, M, ['1-PG-RDBa', '1-PG-RDBb', '3-PD-RDBa', '1-JG', '0-PG-PLP']);
    expect(dits(r, AMPUTES)[0]).toMatch(/^⚠ [^:]*: [^.]*platine de pied \(PO\d\)[^.]*raidisseur de poteau \(PO\d(, PO\d)?\)[^.]*jarret \(TR\d\)\./);
  });

  it('un cordon effacé : la tôle qu’il soudait', () => {
    const w = M.welds.find((x) => x.id === '2-PG-PLP-SO');
    const { m, r } = sans(D, M, [w?.id ?? '']);
    const repere = m.plates.find((x) => x.id === '2-PG-PLP')?.mark ?? '';
    expect(repere).not.toBe('');
    expect(dits(r, RETOUCHES)[0]).toMatch(new RegExp(`^${RETOUCHES}${repere}\\.`));
  });

  it('avec le poteau entier : il n’y a plus d’assemblage à justifier', () => {
    const { r } = sans(D, M, ['2-PG-PLP', '2-PG-RDBa', '2-PG']);
    expect(dits(r, AMPUTES)).toEqual([]);
    expect(dits(r, RETOUCHES)).toEqual([]);
  });

  it('rien à dire d’un bâtiment qu’on ne touche pas, ni de celui qu’on déplace d’un bloc', () => {
    expect(runChecks(D, M).hypotheses.filter((h) => h.startsWith('⚠ Assemblages'))).toEqual([]);
    const tout = [...M.members, ...M.plates, ...M.haunches].map((x) => x.id);
    const ailleurs = avec(D, deplacer(D, M, tout, translation(v3(20_000, 5000, 0))));
    expect(lire(ailleurs).r.hypotheses.filter((h) => h.startsWith('⚠ Assemblages'))).toEqual([]);
    const { r } = sans(ailleurs, buildProject(ailleurs), ['2-PG-PLP']);
    expect(dits(r, AMPUTES)[0]).toContain('platine de pied (PO1)');
  });

  it('⚠ aucune tôle, aucune petite attache ne disparaît en silence', () => {
    // Une de chaque sorte : ce que dit son nom une fois ôtés les chiffres, le versant et la pièce qui la porte.
    const sorte = (id: string): string => id.replace(/\d+/g, '').replace(/^-[A-Z]+[ab]?/, '').replace(/[ab]$|-[gd]-?$/, '');
    for (const [nom, p] of projetsDEpreuve().filter(([n]) => n === 'vierge, éclissé' || n === 'ferme-treillis')) {
      const m = buildProject(p);
      const avant = new Set(runChecks(p, m).hypotheses.map((h) => h.replace(/[\d,]+/g, '')));
      const vues = new Set<string>();
      const petites = m.members.filter((x) => x.role === 'attache' || x.role === 'equerre');
      for (const { id } of [...m.plates, ...m.haunches, ...petites]) {
        if (vues.has(sorte(id))) continue;
        vues.add(sorte(id));
        const alertes = sans(p, m, [id]).r.hypotheses.filter((h) => !avant.has(h.replace(/[\d,]+/g, '')) && !h.startsWith('Modèle retouché'));
        expect(alertes.length, `${nom} : ${id} effacé`).toBeGreaterThan(0);
      }
      expect(vues.size, [...vues].join(' ')).toBeGreaterThan(8);
    }
  }, 60_000);
});

describe('une barre percée ou grugée à la main', () => {
  it('reste à justifier : elle se vérifie en section pleine', () => {
    const trou = { s: 2500, at: { y: 0, z: 60 }, d: 60, through: 'y' } as const;
    const perce = lire(avecRetouches(D, { trousDeBarre: { '2-PG': { rebouches: [], ajoutes: [trou] } } }));
    expect(perce.m.members.find((x) => x.id === '2-PG')?.holes.some((h) => h.d === 60)).toBe(true);
    expect(dits(perce.r, RETOUCHES)[0]).toContain(perce.m.members.find((x) => x.id === '2-PG')?.mark ?? '?');
  });
});

describe('l’attache d’une barre effacée à la main : le rapport dit pourquoi elle manque', () => {
  it('le gousset d’un potelet, à côté de ceux que le générateur n’a pas pu poser', () => {
    // Des potelets trop étroits entre des poteaux larges : celui du milieu, seul, a son gousset.
    const p: ProjectParams = {
      ...D,
      frame: { ...D.frame, columnProfile: 'HEB 300' },
      secondary: { ...D.secondary, gablePosts: { ...D.secondary.gablePosts, profile: 'IPE 120' } },
    };
    const m = buildProject(p);
    const tete = m.plates.find((pl) => pl.kind === 'gousset-tete') as Plate;
    expect(dits(runChecks(p, m), 'Potelets')).toHaveLength(1);
    const { r } = sans(p, m, [tete.id]);
    const [place, main] = dits(r, 'Potelets');
    expect(place).toContain('n’a pas trouvé de place sous la traverse');
    expect(main).toContain('leur gousset a été effacé à la main');
    expect(main).toContain(`Potelets ${m.members.find((x) => `${x.id}-GT` === tete.id)?.mark ?? '?'} `);
  });

  it('le plat d’about d’une diagonale', () => {
    const { r } = sans(D, M, ['CVT-0-0-d1-PC0']);
    expect(dits(r, 'Diagonales')).toEqual([expect.stringMatching(/^Diagonales CV1 vérifiées en barre, alors que l’attache d’un de leurs abouts a été effacée à la main : .* kN au plus par diagonale\.$/)]);
  });

  it('⚠ le gousset au pied d’une diagonale raide : elle descend à son poteau, elle ne pose pas au sol', () => {
    const d = M.members.find((x) => x.id === 'CVG-0-0-d1') as Member;
    expect(Math.min(d.start.z, d.end.z)).toBeLessThan(500);
    const { r } = sans(D, M, ['0-PG-GC-CVG-0-0-d1-0']);
    expect(dits(r, '⚠ Barres qui se touchent sans être assemblées')[0]).toContain(d.mark);
    expect(r.sansAppui).toEqual([]);
    // Une béquille dessinée loin de tout pose, elle, sur le sol.
    const seule = lire(avec(D, tracerBarre(D, { profil: 'CHS 60.3x4', nuance: 'S235', start: v3(15_000, -3000, 0), end: v3(12_000, 0, 5000), role: 'contreventement' })));
    expect(seule.r.sansAppui).toEqual([]);
  });
});

describe('l’équerre d’angle effacée', () => {
  it('⚠ la lisse de pignon ne se boulonne pas dans l’âme du poteau, à travers le vide', () => {
    const { m, r } = sans(D, M, ['ATL-00-g']);
    const lisse = m.members.find((x) => x.id === 'LIP-00-0') as Member;
    expect(lisse.holes.filter((h) => h.s < 500)).toEqual([]);
    expect(m.members.find((x) => x.id === '0-PG')?.holes.filter((h) => h.from === 'LIP-00-0')).toEqual([]);
    expect(listerBoulons(m.members, m.plates).filter((b) => b.pieces.includes('0-PG') && b.pieces.includes('LIP-00-0'))).toEqual([]);
    expect(dits(r, '⚠ Barres qui se touchent sans être assemblées')[0]).toContain(lisse.mark);
    // Celle du dessus garde la sienne.
    expect(m.members.find((x) => x.id === 'LIP-01-0')?.holes.filter((h) => h.s < 500).length).toBeGreaterThan(0);
  });
});

describe('une diagonale que rien ne croise', () => {
  const SEULES = 'Diagonales que rien ne croise : ';
  const taux = (x: { readonly r: ChecksReport }, id: string): number => x.r.parPiece.get(id)?.ligne?.ratio ?? NaN;
  const intact = lire(avecRetouches(D, { barres: { 'LI-inconnue': { efface: true } } }));
  const d2 = M.members.find((x) => x.id === 'CVP-0-0-d2') as Member;
  const sansD2 = avec(D, effacer(D, M, [d2.id]));

  it('⚠ flambe quand le vent tourne : elle gardait le taux d’une croix', () => {
    const x = lire(sansD2);
    expect(taux(intact, 'CVP-0-0-d1')).toBeLessThan(0.3);
    expect(taux(x, 'CVP-0-0-d1')).toBeGreaterThan(5 * taux(intact, 'CVP-0-0-d1'));
    expect(x.r.parPiece.get('CVP-0-0-d1')?.ligne?.gouverne).toBe('flambement');
    // Les autres croix, de même repère, ne bougent pas.
    expect(taux(x, 'CVP-0-1-d1')).toBeCloseTo(taux(intact, 'CVP-0-1-d1'), 4);
    expect(dits(x.r, SEULES)).toHaveLength(1);
  });

  it('redessinée à la main, la seconde refait la croix', () => {
    const x = lire(avec(sansD2, tracerBarre(sansD2, { profil: d2.profileId, nuance: d2.grade, start: d2.start, end: d2.end, role: 'contreventement' })));
    expect(taux(x, 'CVP-0-0-d1')).toBeCloseTo(taux(intact, 'CVP-0-0-d1'), 4);
    expect(dits(x.r, SEULES)).toEqual([]);
  });

  it('menée dans la travée voisine, elle les laisse seules toutes les deux', () => {
    const x = lire(avec(D, deplacer(D, M, [d2.id], translation(v3(6000, 0, 0)))));
    for (const id of ['CVP-0-0-d1', d2.id]) expect(x.r.parPiece.get(id)?.ligne?.gouverne, id).toBe('flambement');
  });

  it('dessinée seule dans une travée nue, elle l’est aussi ; une croix entière recopiée, non', () => {
    const [bas, haut] = [M.members.find((x) => x.id === 'CVP-0-0-d1') as Member, 12_000];
    const une = lire(avec(D, tracerBarre(D, { profil: bas.profileId, nuance: bas.grade, start: { ...bas.start, x: bas.start.x + haut }, end: { ...bas.end, x: bas.end.x + haut }, role: 'contreventement' })));
    expect(une.r.parPiece.get('LIBRE-L1')?.ligne?.gouverne).toBe('flambement');
    const deux = lire(avec(D, copier(D, M, ['CVP-0-0-d1', d2.id], [translation(v3(haut, 0, 0))])));
    expect(deux.m.members.filter((x) => x.id.startsWith('LIBRE-') && x.role === 'contreventement')).toHaveLength(2);
    expect(dits(deux.r, SEULES)).toEqual([]);
  });

  it('un autre profil n’y change rien, et une ossature en K n’en a pas', () => {
    expect(dits(lire(avec(D, changer(D, M, ['CVP-0-0-d1'], { profil: 'CHS 88.9x5' }))).r, SEULES)).toEqual([]);
    const k: ProjectParams = { ...D, bracing: { ...D.bracing, wall: { ...D.bracing.wall, shape: 'k' } } };
    expect(dits(lire(avec(k, changer(k, buildProject(k), ['2-PG'], { profil: 'HEB 300' }))).r, SEULES)).toEqual([]);
  });
});
