import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { avecRetouches, projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import type { Retouche } from '../../edition3d/carnet';
import { copier } from '../../edition3d/copier';
import { couper } from '../../edition3d/couper';
import { effacer } from '../../edition3d/effacer';
import { translation } from '../../edition3d/mouvement';
import { deplacer } from '../../edition3d/mouvoir';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { runChecks } from '../index';
import { bandesDesLisses } from '../lisses';
import type { ChecksReport } from '../types';

/**
 * CE QUI TIENT DE CÔTÉ les barres d'un portique, une fois la main passée.
 *
 * ⚠ Un seul portique se calcule pour tous ceux qui lui ressemblent. Les pannes effacées au droit
 * d'un autre ne se lisaient nulle part ; les lisses effacées autour d'un poteau, elles, se lisaient
 * sur tous. Chaque barre répond maintenant de ce qui la tient, elle.
 */

const D = DEFAULT_PROJECT;
const M = buildProject(D);
const avec = (p: ProjectParams, r: Retouche | string | null): ProjectParams => {
  if (r === null || typeof r === 'string') throw new Error(`refus : ${r}`);
  return { ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
};
const rapport = (p: ProjectParams): ChecksReport => runChecks(p, buildProject(p));
const libre = (r: ChecksReport, id: string): number => Math.round(r.parPiece.get(id)?.ligne?.lcrZ ?? NaN);
const taux = (r: ChecksReport, id: string): number => r.parPiece.get(id)?.ligne?.ratio ?? NaN;
/** Une retouche sans objet : le rapport se tient alors pièce par pièce. */
const N = rapport(avecRetouches(D, { barres: { 'LI-inconnue': { efface: true } } }));

describe('poteaux tenus par leurs lisses', () => {
  it.each(projetsDEpreuve())('%s : sans effet, la main ne change aucune longueur libre', (_, p) => {
    const plusGrandes = (r: ChecksReport): number[] =>
      ['poteau', 'traverse', 'console'].map((role) => Math.max(0, ...r.lines.filter((l) => l.role === role).map((l) => Math.round(l.lcrZ))));
    expect(plusGrandes(rapport(avecRetouches(p, { barres: { 'LI-inconnue': { efface: true } } })))).toEqual(plusGrandes(rapport(p)));
  });

  it('effacer les lisses autour d’un poteau le libère, lui seul', () => {
    // À 2 340 de part et d'autre de la file 2 : il reste celles de 1 000 et de 3 680.
    const r = rapport(avec(D, effacer(D, M, ['LI-01-0', 'LI-01-1'])));
    expect(['1-PG', '2-PG', '3-PG', '1-PD'].map((id) => libre(r, id))).toEqual([2680, 1340, 1340, 1340]);
    expect(taux(r, '1-PG')).toBeGreaterThan(taux(N, '1-PG') * 1.1);
    expect(taux(r, '2-PG')).toBeCloseTo(taux(N, '2-PG'), 3);
    expect(r.hypotheses.find((h) => h.startsWith('Maintien latéral des poteaux'))).toMatch(/2\s680 mm au plus/);
  });

  it('une seule lisse suffit à le tenir', () => {
    expect(libre(rapport(avec(D, effacer(D, M, ['LI-01-1']))), '1-PG')).toBe(1340);
  });

  it('écartée de lui, une lisse ne le tient plus', () => {
    const r = rapport(avec(D, deplacer(D, M, ['LI-01-0', 'LI-01-1'], translation(v3(0, -400, 0)))));
    expect(['1-PG', '2-PG'].map((id) => libre(r, id))).toEqual([2680, 1340]);
  });

  it('descendue, elle le tient plus bas', () => {
    // 1 000, 1 840 puis 3 680.
    expect(libre(rapport(avec(D, deplacer(D, M, ['LI-01-0', 'LI-01-1'], translation(v3(0, 0, -500))))), '1-PG')).toBe(1840);
  });

  it('ajoutée, elle le tient aussi', () => {
    const p = avec(D, effacer(D, M, ['LI-01-0', 'LI-01-1']));
    const r = rapport(avec(p, copier(p, buildProject(p), ['LI-00-0'], [translation(v3(0, 0, 1400))])));
    expect(libre(r, '1-PG')).toBe(1400);
  });

  it('un poteau coupé en deux n’est pas tenu à son joint', () => {
    const p = avec(D, couper(D, M, '2-PG', 2500) as Retouche);
    const deux = buildProject(p).members.filter((m) => m.role === 'poteau' && m.start.x === 12_000 && m.start.y === 0).map((m) => m.id);
    expect(deux).toHaveLength(2);
    expect(deux.map((id) => libre(rapport(p), id))).toEqual([1340, 1340]);
    const r = rapport(avec(p, effacer(p, buildProject(p), ['LI-01-1', 'LI-01-2'])));
    expect(deux.map((id) => libre(r, id))).toEqual([2680, 2680]);
  });
});

describe('traverses tenues par leurs pannes', () => {
  it('effacer celles qui se posent sur l’une la libère, où qu’elle soit', () => {
    const pas = libre(N, '1-TG');
    for (const file of [1, 2, 3, 4]) {
      const r = rapport(avec(D, effacer(D, M, [`PA-g4-${file - 1}`, `PA-g4-${file}`])));
      expect([1, 2, 3, 4].map((i) => libre(r, `${i}-TG`)), `file ${file + 1}`).toEqual([1, 2, 3, 4].map((i) => (i === file ? 2 * pas : pas)));
      expect(taux(r, `${file}-TG`), `file ${file + 1}`).toBeGreaterThan(taux(N, `${file}-TG`) * 1.2);
    }
  });

  it('une traverse coupée en deux n’est pas tenue à son joint', () => {
    const p = avec(D, couper(D, M, '2-TG', 5000) as Retouche);
    const m = buildProject(p);
    const deux = m.members.filter((x) => x.role === 'traverse' && x.start.x === 12_000 && x.start.y < 9999 && x.end.y < 10_001).map((x) => x.id);
    expect(deux).toHaveLength(2);
    // La panne la plus proche du joint, ôtée des deux côtés.
    const joint = m.members.find((x) => x.id === deux[0])?.end.y ?? 0;
    const pres = m.members.filter((x) => x.role === 'panne' && x.start.y < 10_000).sort((a, b) => Math.abs(a.start.y - joint) - Math.abs(b.start.y - joint))[0];
    const rang = pres?.id.replace(/-\d+$/, '') ?? '';
    const r = rapport(avec(p, effacer(p, m, [`${rang}-1`, `${rang}-2`])));
    expect(deux.map((id) => libre(r, id))).toEqual([2 * libre(N, '2-TG'), 2 * libre(N, '2-TG')]);
  });
});

describe('bardage porté par une lisse retouchée', () => {
  // Au millimètre : les perçages y tombent, l'axe s'en écarte d'une fraction.
  const bandes = (r: Retouche | string | null, ids: readonly string[]): number[] => {
    const p = avec(D, r);
    const b = bandesDesLisses(p, buildProject(p));
    return ids.map((id) => Math.round(b.get(id) ?? NaN));
  };

  it('effacée, ses voisines de la travée se partagent son mur', () => {
    // De 1 000 à 3 680 : la moitié chacune, et les 100 mm qui pendent sous la première.
    const sans = effacer(D, M, ['LI-01-1']);
    expect(bandes(sans, ['LI-00-1', 'LI-02-1'])).toEqual([1440, 2010]);
    expect(bandes(sans, ['LI-00-0', 'LI-02-0'])).toEqual([770, 1340]);
    const r = rapport(avec(D, effacer(D, M, ['LI-01-1'])));
    expect(r.parPiece.get('LI-02-1')?.ligne?.myEd).toBeCloseTo(((N.parPiece.get('LI-02-1')?.ligne?.myEd ?? 0) * 2010) / 1340, 2);
    expect(taux(r, 'LI-02-0')).toBeCloseTo(taux(N, 'LI-02-0'), 6);
  });

  it('rentrée en deçà de la file des poteaux, elle reste de sa façade', () => {
    const rentree = deplacer(D, M, ['LI-01-1'], translation(v3(0, 400, 0)));
    expect(bandes(rentree, ['LI-00-1', 'LI-01-1', 'LI-02-1', 'LI-11-1'])).toEqual([770, 1340, 1340, 1340]);
  });

  it('un bout qui dépasse dans la travée voisine n’y porte rien', () => {
    const glissee = deplacer(D, M, ['LI-01-1'], translation(v3(300, 0, 200)));
    expect(bandes(glissee, ['LI-00-2', 'LI-01-2', 'LI-02-2'])).toEqual([770, 1340, 1340]);
    expect(bandes(glissee, ['LI-00-1', 'LI-01-1', 'LI-02-1'])).toEqual([870, 1340, 1240]);
  });
});
