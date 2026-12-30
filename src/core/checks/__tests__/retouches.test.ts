import { describe, expect, it } from 'vitest';
import { chargerModele, modeleDuPlan } from '../../analysis/frameModel';
import { combinations, intensities } from '../../analysis/loadCases';
import { plansDePortique, type PlanDePortique } from '../../analysis/plans';
import { poidsMort } from '../../analysis/poidsMort';
import { barresAssemblees } from '../../analysis/retouches';
import { piedsDuBatiment } from '../../bom/scellements';
import { buildProject } from '../../build/buildProject';
import { avecRetouches, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import { getProfile } from '../../catalog/index';
import { copier } from '../../edition3d/copier';
import { couper } from '../../edition3d/couper';
import { deplacer } from '../../edition3d/mouvoir';
import { translation } from '../../edition3d/mouvement';
import { effacer } from '../../edition3d/effacer';
import { changer } from '../../edition3d/proprietes';
import { tracerBarre } from '../../edition3d/tracer';
import type { Retouche } from '../../edition3d/carnet';
import type { Member } from '../../geometry/member';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { dimensionner } from '../dimensionner';
import { partsDesDiagonales } from '../palees';
import { runChecks } from '../index';
import type { CheckLine, ChecksReport } from '../types';

const D = DEFAULT_PROJECT;
const M = buildProject(D);
const R = runChecks(D, M);
const avec = (p: ProjectParams, r: Retouche | string | null): ProjectParams => {
  if (r === null || typeof r === 'string') throw new Error(`refus : ${r}`);
  return { ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
};
interface Lu {
  readonly m: StructuralModel;
  readonly r: ChecksReport;
  readonly de: (id: string) => CheckLine | undefined;
}
const lire = (p: ProjectParams): Lu => {
  const m = buildProject(p);
  const r = runChecks(p, m);
  return { m, r, de: (id) => r.parPiece.get(id)?.ligne ?? r.lines.find((l) => l.mark === m.members.find((b) => b.id === id)?.mark && !r.parPiece.has(id)) };
};
/** Le projet d'origine, une retouche sans effet mise à part : le rapport y est tenu pièce par pièce. */
const N = lire(avecRetouches(D, { barres: { 'LI-inconnue': { efface: true } } }));

/** Toute pièce du modèle est soit vérifiée, soit nommée avec sa raison. */
const sansTrou = ({ m, r }: Lu): void => {
  const connus = new Set([...r.lines, ...r.nonVerifiables].map((x) => x.mark));
  expect([...new Set(m.members.filter((b) => !connus.has(b.mark)).map((b) => b.id))]).toEqual([]);
  // Et pièce par pièce : jamais le résultat d'une autre, de même repère, à la place du sien.
  const PORTIQUE = ['poteau', 'traverse', 'console', 'membrure-sup', 'membrure-inf', 'montant', 'diagonale'];
  expect(m.members.filter((b) => PORTIQUE.includes(b.role) && !r.parPiece.has(b.id)).map((b) => b.id)).toEqual([]);
  for (const [id, x] of r.parPiece) if (x.ligne) expect(x.ligne.ratio, id).toBeLessThanOrEqual((r.byMark.get(x.ligne.mark) ?? 0) + 1e-9);
};

describe('portique retouché', () => {
  it('se calcule pour lui-même : un poteau allégé ne change pas les autres', () => {
    const x = lire(avec(D, changer(D, M, ['1-PG'], { profil: 'IPE 300' })));
    sansTrou(x);
    expect(x.de('1-PG')?.ratio).toBeGreaterThan((N.de('1-PG')?.ratio ?? 0) * 1.2);
    // Le portique du milieu, lui, n'a pas bougé. Au poids des tôles près : il se répartit sur tout le bâtiment.
    for (const id of ['3-PG', '3-TG', '0-PG', '0-TG']) expect(x.de(id)?.ratio).toBeCloseTo(N.de(id)?.ratio ?? 0, 4);
    // Et la traverse qu'il porte prend plus.
    expect(x.de('1-TG')?.mark).not.toBe(x.de('3-TG')?.mark);
  });

  it('retoucher celui du milieu ne fait pas passer sa pièce pour celle des autres', () => {
    const x = lire(avec(D, changer(D, M, ['2-PG', '3-PG'], { profil: 'HEB 300' })));
    for (const id of ['1-PG', '4-PG']) expect(x.de(id)?.ratio).toBeCloseTo(N.de(id)?.ratio ?? 0, 4);
    expect(x.de('2-PG')?.profileId).toBe('HEB 300');
  });

  it('deux traverses de profils différents restent assemblées au faîtage', () => {
    const x = lire(avec(D, changer(D, M, ['1-TG'], { profil: 'IPE 450' })));
    sansTrou(x);
    expect(x.r.nonVerifiables.filter((n) => n.retouche)).toEqual([]);
    // Le portique tient : ses moments restent du même ordre.
    expect(Math.abs(x.de('1-TD')?.myEd ?? 0)).toBeGreaterThan(0.4 * Math.abs(N.de('1-TD')?.myEd ?? 0));
    expect(Math.abs(x.de('1-TD')?.myEd ?? 0)).toBeLessThan(2 * Math.abs(N.de('1-TD')?.myEd ?? 0));
  });

  it('écarté de ses voisins, il reprend moins, et l’un d’eux davantage', () => {
    const r = deplacer(D, M, ['2-PG', '2-PD', '2-TG', '2-TD', '2-CG', '2-CD'], translation(v3(2000, 0, 0)));
    const x = lire(avec(D, r));
    // De 6 et 6 mètres à 8 et 4 : le portique déplacé reprend toujours six mètres, le deuxième sept, le quatrième cinq.
    const rapport = (repere: string): number => (x.r.reactions.find((a) => a.repere === repere)?.compression.fz ?? 0) / (R.reactions.find((a) => a.repere === repere)?.compression.fz ?? 1);
    const deplace = x.r.reactions.find((a) => a.repere === 'A3′');
    expect(deplace?.x).toBe(14000);
    expect((deplace?.compression.fz ?? 0) / (R.reactions.find((a) => a.repere === 'A3')?.compression.fz ?? 1)).toBeCloseTo(1, 2);
    expect(rapport('A2')).toBeGreaterThan(1.1);
    expect(rapport('A4')).toBeLessThan(0.9);
    expect(rapport('A5')).toBeCloseTo(1, 2);
  });

  it('un portique recopié entre deux files est vérifié, et a ses réactions', () => {
    const r = copier(D, M, ['2-PG', '2-PD', '2-TG', '2-TD', '2-CG', '2-CD'], [translation(v3(3000, 0, 0))]);
    const x = lire(avec(D, r));
    sansTrou(x);
    expect(x.r.reactions.map((a) => a.repere).filter((a) => a.includes('′'))).toEqual(['A3′', 'B3′']);
    // Ses voisins ne sont pas déchargés pour autant ; ses jarrets et ses platines pèsent un peu sur la moyenne.
    for (const a of R.reactions) expect((x.r.reactions.find((b) => b.repere === a.repere)?.compression.fz ?? 0) / a.compression.fz, a.repere).toBeCloseTo(1, 2);
    // Il prend la moitié de la travée.
    const [neuf, voisin] = ['A3′', 'A3'].map((q) => x.r.reactions.find((a) => a.repere === q)?.compression.fz ?? 0);
    expect(neuf).toBeGreaterThan(0.4 * (voisin ?? 0));
    expect(neuf).toBeLessThan(0.7 * (voisin ?? 0));
  });

  it('nomme ses pièces quand il ne tient plus', () => {
    // Pieds articulés, un poteau en moins : plus rien ne porte le versant.
    const p: ProjectParams = { ...D, frame: { ...D.frame, baseFixity: 'articule' } };
    const x = lire(avec(p, effacer(p, buildProject(p), ['2-PD'])));
    sansTrou(x);
    // Leurs repères sont vérifiés ailleurs : c'est la pièce, et la tête du rapport, qui le disent.
    for (const id of ['2-TG', '2-TD', '2-CD', '2-PG']) expect(x.r.parPiece.get(id)).toMatchObject({ ligne: null, raison: expect.stringContaining('portique 3 ne tient pas') as string });
    expect(x.r.hypotheses.some((t) => t.startsWith('⚠ Hors du calcul') && t.includes('portique 3'))).toBe(true);
    expect(x.de('1-PG')?.ratio).toBeGreaterThan(0);
  });

  it('une pièce sortie de son plan met le portique hors du calcul, et le dit', () => {
    const f = avecRetouches(D, { barres: { '2-TG': { debut: v3(0, 0, 0), fin: v3(700, 0, 0) } } });
    const x = lire(f);
    sansTrou(x);
    expect(x.r.parPiece.get('2-TG')?.ligne).toBeNull();
    expect(x.r.parPiece.get('3-TG')?.ligne).not.toBeNull();
  });

  it('une barre dessinée sans attache ne fait pas tomber le portique', () => {
    const r = tracerBarre(D, { profil: 'HEA 200', nuance: 'S235', start: v3(12000, 6000, 0), end: v3(12000, 6000, 5000), role: 'poteau' });
    const x = lire(avec(D, r));
    sansTrou(x);
    expect(x.de('2-PG')?.ratio).toBeCloseTo(N.de('2-PG')?.ratio ?? 0, 3);
    // Les deux façades gardent leur lettre.
    expect(x.r.reactions.filter((a) => a.repere.startsWith('A3')).map((a) => a.y)).toEqual(R.reactions.filter((a) => a.repere.startsWith('A3')).map((a) => a.y));
  });

  it('un poteau ajouté sous la traverse ne reçoit ni le vent ni le bardage des façades', () => {
    const t = M.members.find((m) => m.id === '2-TG') as Member;
    const z = t.start.z + ((t.end.z - t.start.z) * (6000 - t.start.y)) / (t.end.y - t.start.y);
    const p = avec(D, tracerBarre(D, { profil: 'HEA 200', nuance: 'S235', start: v3(12000, 6000, 0), end: v3(12000, 6000, z), role: 'poteau' }));
    const m = buildProject(p);
    const plan = plansDePortique(p, m).plans.find((x) => x.nom === '3') as PlanDePortique;
    const fm = modeleDuPlan(p, plan, barresAssemblees(m));
    const q = intensities(p.loads, poidsMort(p, m));
    const poids = (42.3 * 9.81) / 1000;
    for (const comb of combinations(p.loads)) {
      const { elements } = chargerModele(fm, p, q, comb);
      const sien = elements.filter((_, i) => fm.segments[i]?.memberId.startsWith('LIBRE-'));
      expect(sien.length).toBeGreaterThan(0);
      for (const e of sien) {
        expect(e.qPerp, comb.label).toBeCloseTo(0, 6);
        expect(Math.abs(e.qAxial), comb.label).toBeCloseTo(poids * (comb.factors.G ?? 0), 2);
      }
    }
    const x = lire(p);
    sansTrou(x);
    expect(x.r.reactions.filter((a) => a.repere.endsWith('3')).map((a) => a.repere)).toEqual(['A3', 'C3', 'B3']);
    expect(x.r.hypotheses.some((t) => t.startsWith('Poteaux placés entre les deux façades'))).toBe(true);
    // Il soulage la traverse, et le pied qu'il prend se voit sur la descente de charges.
    expect(x.de('2-TG')?.ratio).toBeLessThan(N.de('2-TG')?.ratio ?? 0);
    expect(x.r.reactions.find((a) => a.repere === 'C3')?.compression.fz).toBeGreaterThan(20);
  });

  it('un poteau penché garde son défaut d’aplomb et son second ordre', () => {
    const x = lire(avecRetouches(D, { barres: { '2-PG': { debut: v3(0, -400, 0) } } }));
    sansTrou(x);
    expect(x.de('2-PG')?.ratio).toBeGreaterThan(0);
    expect(x.r.reactions.some((a) => a.repere === 'A3' && Math.abs(a.y + 400) < 1)).toBe(true);
  });
});

describe('pieds et poids du bâtiment', () => {
  const nommes = (p: ProjectParams): void => {
    const m = buildProject(p);
    const poteaux = new Set(m.members.filter((b) => b.role === 'poteau').map((b) => b.id));
    const reactions = new Set(runChecks(p, m).reactions.map((a) => a.repere));
    const scelles = piedsDuBatiment(m, p).filter((x) => poteaux.has(x.porteur.id));
    expect(scelles.length).toBeGreaterThan(0);
    expect(scelles.map((x) => x.repere).filter((x) => !reactions.has(x))).toEqual([]);
    expect(new Set(scelles.map((x) => x.repere)).size).toBe(scelles.length);
  };

  it('chaque pied porte le même nom sur la descente de charges et sur le plan de scellement', () => {
    nommes(D);
    nommes(avec(D, deplacer(D, M, ['2-PG', '2-CG'], translation(v3(0, -150, 0)))));
    nommes(avec(D, copier(D, M, ['2-PG', '2-PD', '2-TG', '2-TD', '2-CG', '2-CD'], [translation(v3(3000, 0, 0))])));
  });

  it('un poteau coupé en deux ne double pas le poids des façades', () => {
    const [avant, coupe] = [poidsMort(D, M), avec(D, couper(D, M, '2-PG', 2500) as Retouche)];
    const apres = poidsMort(coupe, buildProject(coupe));
    expect(apres.longPans[0] / avant.longPans[0]).toBeCloseTo(1, 2);
    expect(apres.longPans[1]).toBeCloseTo(avant.longPans[1], 6);
    expect(apres.toiture).toBeCloseTo(avant.toiture, 6);
    expect(apres.pignons).toBeCloseTo(avant.pignons, 6);
  });

  it('un potelet effacé n’allège pas le pignon', () => {
    const p = avec(D, effacer(D, M, ['PT-01']));
    expect(poidsMort(p, buildProject(p)).pignons / poidsMort(D, M).pignons).toBeCloseTo(1, 1);
  });

  it('une palée effacée ne rend plus rien à ses pieds, les autres davantage', () => {
    const diagonales = M.members.filter((m) => m.role === 'contreventement' && m.id.startsWith('CVP-0-0')).map((m) => m.id);
    expect(diagonales.length).toBeGreaterThan(0);
    const x = lire(avec(D, effacer(D, M, diagonales)));
    const file = (r: ChecksReport, f: string): readonly { readonly h: number }[] => r.palees.filter((a) => a.pieds[0].startsWith(f));
    expect(R.palees.some((a) => a.pieds[0] === 'A1')).toBe(true);
    expect(x.r.palees.some((a) => a.pieds[0] === 'A1')).toBe(false);
    // Le vent, lui, n'a pas changé.
    const total = (l: readonly { readonly h: number }[]): number => l.reduce((t, a) => t + a.h, 0);
    expect(total(file(x.r, 'A'))).toBeCloseTo(total(file(R, 'A')), 6);
    expect(file(x.r, 'B')).toEqual(file(R, 'B'));
  });
});

describe('barre en plusieurs tronçons', () => {
  it('flambe et fléchit sur sa longueur entière', () => {
    const r = couper(D, M, '2-TG', 5000);
    const x = lire(avec(D, r as Retouche));
    sansTrou(x);
    const [a, b] = (r as { crees: readonly string[] }).crees.map((id) => x.de(id));
    const entiere = N.de('2-TG');
    expect(a?.lcrY).toBeCloseTo(entiere?.lcrY ?? 0, 0);
    expect(b?.lcrY).toBeCloseTo(entiere?.lcrY ?? 0, 0);
    expect(a?.fleche?.limite).toBeCloseTo(entiere?.fleche?.limite ?? 0, 2);
    // Rien n'assemble les deux moitiés : le rapport le dit, sur la ligne et en tête.
    expect(a?.avertissements.some((t) => t.includes('reste à dessiner'))).toBe(true);
    expect(x.r.hypotheses.some((t) => t.includes('sans être assemblées'))).toBe(true);
  });

  it.each([
    ['à deux pans', D, '2-TG'],
    ['à un pan', { ...D, grid: { ...D.grid, roofType: 'monopente' } } as ProjectParams, '2-TR'],
  ] as const)('éclissée d’usine, la traverse %s se vérifie comme d’un seul tenant', (_, p, id) => {
    const muette = { barres: { 'LI-inconnue': { efface: true } } } as const;
    const eclissee: ProjectParams = { ...p, connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true } } };
    const entiere = lire(avecRetouches(p, muette)).de(id);
    const x = lire(avecRetouches(eclissee, muette));
    for (const t of [`${id}a`, `${id}b`]) {
      const l = x.de(t);
      expect(l?.lcrY, t).toBeCloseTo(entiere?.lcrY ?? 0, 0);
      expect(l?.lcrZ, t).toBeCloseTo(entiere?.lcrZ ?? 0, 0);
      expect(l?.fleche?.limite, t).toBeCloseTo(entiere?.fleche?.limite ?? 0, 2);
      // Le poids des éclisses, réparti sur le bâtiment, y ajoute quelques dixièmes de millimètre.
      expect((l?.fleche?.valeur ?? 0) / (entiere?.fleche?.valeur ?? 1), t).toBeCloseTo(1, 1);
    }
  });

  it('éclissée, elle ne reçoit pas cet avertissement', () => {
    const p: ProjectParams = { ...D, connections: { ...D.connections, splice: { ...D.connections.splice, enabled: true } } };
    const x = lire(avec(p, changer(p, buildProject(p), ['2-PG'], { nuance: 'S355' })));
    expect(x.r.hypotheses.some((t) => t.includes('sans être assemblées'))).toBe(false);
  });
});

describe('ossature secondaire retouchée', () => {
  it('effacer une panne charge ses voisines, et elles seules', () => {
    const x = lire(avec(D, effacer(D, M, ['PA-g4-1'])));
    sansTrou(x);
    // Une bande et demie au lieu d'une ; le poids propre, lui, ne change pas. Les autres ne
    // varient que d'un millième : le poids des pannes, réparti au m² de toiture, a baissé d'une panne.
    const plein = N.de('PA-g4-1')?.ratios.section ?? 0;
    for (const id of ['PA-g3-1', 'PA-g5-1']) expect((x.de(id)?.ratios.section ?? 0) / plein).toBeCloseTo(1.46, 1);
    for (const id of ['PA-g2-1', 'PA-g6-1', 'PA-g3-2', 'PA-g5-0']) expect(x.de(id)?.ratios.section).toBeCloseTo(N.de(id)?.ratios.section ?? 0, 2);
  });

  it('autour du faîtage aussi, des deux côtés', () => {
    const [aGauche, faitiere, aDroite] = ['PA-g7-1', 'PA-g8-1', 'PA-d15-1'] as const;
    const plus = (efface: string, id: string): number => (lire(avec(D, effacer(D, M, [efface]))).de(id)?.ratios.section ?? 0) / (N.de(id)?.ratios.section ?? 1);
    // La faîtière porte un demi-entraxe de chaque versant : une voisine en moins, d'un côté ou de l'autre, lui en donne un et demi.
    expect(plus(aGauche, faitiere)).toBeCloseTo(1.46, 1);
    expect(plus(aDroite, faitiere)).toBeCloseTo(plus(aGauche, faitiere), 3);
    // Sans elle, chaque versant tient sa couverture jusqu'au sommet.
    expect(plus(faitiere, aGauche)).toBeCloseTo(1.46, 1);
    expect(plus(faitiere, aDroite)).toBeCloseTo(plus(faitiere, aGauche), 3);
  });

  it('en ajouter une entre deux les soulage', () => {
    const [a, b] = ['PA-g3-1', 'PA-g4-1'].map((id) => M.members.find((m) => m.id === id));
    const d = v3(0, ((b?.start.y ?? 0) - (a?.start.y ?? 0)) / 2, ((b?.start.z ?? 0) - (a?.start.z ?? 0)) / 2);
    const r = copier(D, M, ['PA-g3-1'], [translation(d)]);
    const x = lire(avec(D, r));
    sansTrou(x);
    const id = r.crees.find((c) => x.m.members.find((m) => m.id === c)?.role === 'panne') ?? '';
    const plein = N.de('PA-g3-1')?.ratios.section ?? 0;
    // Demi-bande : la moitié de la charge de toiture, pas du poids propre ; trois quarts pour ses voisines.
    expect((x.de(id)?.ratios.section ?? 0) / plein).toBeCloseTo(0.54, 1);
    expect((x.de('PA-g3-1')?.ratios.section ?? 0) / plein).toBeCloseTo(0.77, 1);
    expect(x.de('PA-g3-2')?.ratios.section).toBeCloseTo(N.de('PA-g3-2')?.ratios.section ?? 0, 2);
    // Même repère : la ligne du rapport reste celle de la plus chargée.
    expect(x.r.byMark.get(x.m.members.find((m) => m.id === id)?.mark ?? '')).toBeCloseTo(N.de('PA-g3-1')?.ratio ?? 0, 2);
  });

  it('effacer les liernes rend sa portée d’axe faible à la panne', () => {
    const l = M.members.filter((m) => m.role === 'lierne').map((m) => m.id);
    const x = lire(avec(D, effacer(D, M, l)));
    expect(x.de('PA-g3-1')?.lcrZ).toBeCloseTo(6000, 0);
    expect(N.de('PA-g3-1')?.lcrZ).toBeCloseTo(3000, 0);
  });

  it('une palée en moins : l’autre reprend tout', () => {
    const l = M.members.filter((m) => m.id.startsWith('CVP-0-0')).map((m) => m.id);
    const x = lire(avec(D, effacer(D, M, l)));
    const reste = M.members.find((m) => m.id.startsWith('CVP-4-0'))?.id ?? '';
    const autre = M.members.find((m) => m.id.startsWith('CVP-4-1'))?.id ?? '';
    expect(Math.abs(x.de(reste)?.nEd ?? 0)).toBeCloseTo(2 * Math.abs(N.de(reste)?.nEd ?? 0), 3);
    expect(x.de(autre)?.mark).toBeDefined();
    expect(x.r.hypotheses.some((t) => t.includes('palée de long-pan sur 2'))).toBe(true);
    const plus = lire(avec(D, effacer(D, M, M.members.filter((m) => /^CVP-\d-0/.test(m.id)).map((m) => m.id))));
    expect(plus.r.hypotheses.some((t) => t.includes('Plus aucune palée de long-pan'))).toBe(true);
  });
});

describe('poutre au vent d’un toit à un seul versant', () => {
  const p = projetsDEpreuve().find(([n]) => n === 'auvent-monopente')![1];
  const m = buildProject(p);
  const parts = (q: ProjectParams): Map<string, number> => new Map(partsDesDiagonales(q, buildProject(q)));
  const poutres = [...new Set(m.members.filter((b) => b.id.startsWith('CVT-')).map((b) => b.id.replace(/-[^-]+$/, '')))];

  it('garde son effort tant qu’on n’y touche pas, où que tombe le milieu de ses diagonales', () => {
    const ailleurs = avec(p, changer(p, m, [m.members.find((b) => b.role === 'poteau')?.id ?? ''], { nuance: 'S355' }));
    expect(poutres.length).toBeGreaterThan(1);
    expect(parts(ailleurs)).toEqual(new Map());
  });

  it('en reprend le double quand l’autre est effacée', () => {
    const [une, autre] = [poutres[0] as string, poutres.at(-1) as string];
    const seule = parts(avec(p, effacer(p, m, m.members.filter((b) => b.id.startsWith(`${une}-`)).map((b) => b.id))));
    const restent = m.members.filter((b) => b.id.startsWith(`${autre}-`)).map((b) => b.id);
    expect(restent.map((id) => seule.get(id))).toEqual(restent.map(() => poutres.length / (poutres.length - 1)));
  });
});

describe('dimensionnement automatique d’un projet retouché', () => {
  /*
   * ⚠ Ce test prenait un IPE 200, et ne passait que par un défaut du calcul : des HEB 600 sur des
   * IPE 330 étaient refusés comme instables, et le poteau courant restait plus lourd. Aucune
   * traverse du catalogue ne retient la tête d'un IPE 200 sur ce portique-là.
   */
  it('ne cherche pas à régler le profil que la main a choisi', () => {
    const p = avec(D, changer(D, M, ['2-PG'], { profil: 'IPE 240' }));
    const x = dimensionner(p);
    expect(x.insuffisants).toEqual([]);
    // Les autres poteaux ne s'alourdissent pas pour lui : c'est la traverse qui raidit son portique.
    const sansLui = dimensionner(D).projet.frame.columnProfile;
    expect(getProfile(x.projet.frame.columnProfile).G).toBeLessThanOrEqual(getProfile(sansLui).G);
    expect(x.projet.retouches3d.barres['2-PG']?.profil).toBe('IPE 240');
  }, 30_000);
});

describe('tout projet, après une retouche quelconque', () => {
  it.each(projetsDEpreuve())('%s : aucune pièce ne sort du rapport en silence', (_, p) => {
    const m = buildProject(p);
    const cible = m.members.find((b) => b.id.startsWith('2-') && b.role === 'poteau');
    const x = lire(avec(p, changer(p, m, [cible?.id ?? ''], { nuance: 'S355' })));
    sansTrou(x);
    expect(x.r.nonVerifiables.filter((n) => n.retouche)).toEqual([]);
  });

  it('les modèles fournis n’ont aucune barre qui se touche sans être assemblée', () => {
    for (const t of TEMPLATES) {
      const p = t.build();
      const x = lire(avec(p, changer(p, buildProject(p), [buildProject(p).members[0]?.id ?? ''], { nuance: 'S355' })));
      expect([t.id, x.r.hypotheses.filter((h) => h.includes('sans être assemblées'))]).toEqual([t.id, []]);
    }
  });
});
