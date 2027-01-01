import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { gabaritLibre } from '../../build/gabarit';
import { grouperParRepere } from '../../build/marks';
import { projetsDEpreuve } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import { dimensionner } from '../../checks/dimensionner';
import { runChecks } from '../../checks/index';
import { DEPLACEE_D_UN_BLOC } from '../../checks/retouches';
import type { ChecksReport } from '../../checks/types';
import { proposer } from '../../comparaison/scenarios';
import type { Member, MemberRole } from '../../geometry/member';
import { distance, v3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { blocDeplace, surSesFiles } from '../bloc';
import { effacer } from '../effacer';
import { piecesDe } from '../lexique';
import { rotation, translation, type Mouvement } from '../mouvement';
import { deplacer } from '../mouvoir';
import { changer } from '../proprietes';

/**
 * ⚠ TOUT PRENDRE, PUIS DÉPLACER. La toiture, les façades et le sol restaient où les
 * paramètres les placent : la panne de rive, à vingt-trois mètres de son égout, portait
 * toute la toiture qui l'en séparait, et un bâtiment vérifié passait à 3,93.
 */
const Z = v3(0, 0, 1);

const faire = (p: ProjectParams, ids: (m: StructuralModel) => readonly string[], t: Mouvement): ProjectParams => {
  const m = buildProject(p);
  return { ...p, ...deplacer(p, m, ids(m), t) };
};
const tout = (p: ProjectParams, t: Mouvement): ProjectParams => faire(p, piecesDe, t);
const deRole = (...roles: MemberRole[]) => (m: StructuralModel): string[] => m.members.filter((b) => roles.includes(b.role)).map((b) => b.id);
const verifier = (p: ProjectParams): ChecksReport => runChecks(p, buildProject(p));
const bloc = (p: ProjectParams): ReturnType<typeof blocDeplace> => blocDeplace(p, buildProject(p));

const PROJETS = [['le projet par défaut', D] as const, ...projetsDEpreuve().filter(([n]) => ['ferme-treillis', 'auvent-monopente, pignon distinct', 'batiment-industriel, éclissé'].includes(n))];
const GESTES: readonly (readonly [string, Mouvement])[] = [
  ['loin, et trois mètres plus haut', translation(v3(35_000, 23_000, 3700))],
  ['de douze millimètres', translation(v3(12.5, 0, 0))],
  ['d’un quart de tour', rotation(v3(0, 0, 0), Z, 90)],
  ['de trente degrés', rotation(v3(15_000, 10_000, 0), Z, 30)],
  ['d’un demi-tour', rotation(v3(15_000, 10_000, 0), Z, 180)],
];

describe('une charpente déplacée d’un bloc', () => {
  it.each(PROJETS)('garde les taux qu’elle avait, où qu’on la mène : %s', (_, p) => {
    const taux = (r: ChecksReport): string[] => [...r.lines.map((l) => `${l.mark} ${l.ratio.toFixed(2)}`), ...r.assemblages.map((a) => `${a.id} ${a.ratio.toFixed(2)}`)].sort();
    const avant = taux(verifier(p));
    for (const [nom, t] of GESTES) expect(taux(verifier(tout(p, t))), nom).toEqual(avant);
  }, 30_000);

  it('n’a plus une retouche, remise sur ses files', () => {
    for (const [nom, t] of GESTES) expect(bloc(tout(D, t))?.projet.retouches3d.barres, nom).toEqual({});
  });

  it('le dit en tête du rapport, et rien ne se dit d’une charpente en place', () => {
    expect(verifier(tout(D, translation(v3(0, 5000, 0)))).hypotheses[0]).toBe(DEPLACEE_D_UN_BLOC);
    expect(verifier(D).hypotheses).not.toContain(DEPLACEE_D_UN_BLOC);
    expect(bloc(D)).toBeNull();
  });

  it('laisse le même passage, et demande les mêmes tôles', () => {
    const p = tout(D, rotation(v3(0, 0, 0), Z, 30));
    const [avant, apres] = [buildProject(D), buildProject(p)];
    const passage = gabaritLibre(surSesFiles(p, apres).modele);
    expect(passage.largeur).toBeCloseTo(gabaritLibre(avant).largeur, 2);
    expect(passage.hauteur).toBeCloseTo(gabaritLibre(avant).hauteur, 2);
    const portees = (q: ProjectParams, m: StructuralModel): string[] => buildBom(q, m).enveloppe.pans.flatMap((x) => x.appuis.map((a) => a.v.toFixed(2)));
    expect(portees(p, apres)).toEqual(portees(D, avant));
  });

  it.each(PROJETS)('se commande pareil : %s', (_, p) => {
    const liste = (q: ProjectParams): string[] => {
      const m = buildProject(q);
      const { debit, toles, bolts, welds } = buildBom(q, m);
      return [
        ...grouperParRepere(m.members, (b) => b.assemblage).map(([repere, l]) => `${l.length} ${repere} assemblés`),
        ...debit.map((l) => `${l.quantity} ${l.mark} ${l.length.toFixed(1)}`),
        ...toles.map((l) => `${l.quantity} ${l.mark}`),
        ...bolts.map((l) => `${l.count} ${l.designation} ${l.usage}`),
        ...welds.map((l) => `${l.count} ${l.designation} ${l.note}`),
      ];
    };
    const avant = liste(p);
    // ⚠ D'un angle quelconque, plus rien ne tombe juste : une cote au demi-millimètre changeait de côté.
    const quelconques = [0.449, 217.383].map((deg) => [`de ${deg}°`, rotation(v3(0, 0, 0), Z, deg)] as const);
    for (const [nom, t] of [...GESTES, ...quelconques]) expect(liste(tout(p, t)), nom).toEqual(avant);
  }, 30_000);

  it('garde la pièce qu’on y a changée, avant ou après', () => {
    const plus = (p: ProjectParams): ProjectParams => ({ ...p, ...(changer(p, buildProject(p), ['2-PG'], { profil: 'HEA 300' }) as Partial<ProjectParams>) });
    const t = translation(v3(0, 40_000, 0));
    const place = (p: ProjectParams): readonly [Member, Member] => ['2-PG', '2-TG'].map((id) => buildProject(p).members.find((m) => m.id === id)) as [Member, Member];
    const ici = place(plus(D));
    const taux = (p: ProjectParams): string[] => verifier(p).lines.map((l) => `${l.mark} ${l.ratio.toFixed(3)}`);
    const voulus = taux(plus(D));
    for (const p of [plus(tout(D, t)), tout(plus(D), t)]) {
      expect(bloc(p)?.projet.retouches3d.barres['2-PG']?.profil).toBe('HEA 300');
      // ⚠ À quarante mètres, son nu extérieur se lisait du mauvais côté, et le poteau quittait ses lisses.
      for (const [i, m] of place(p).entries()) {
        expect(distance(m.start, t.point((ici[i] as Member).start))).toBeLessThan(0.01);
        expect(distance(m.end, t.point((ici[i] as Member).end))).toBeLessThan(0.01);
      }
      expect(taux(p)).toEqual(voulus);
    }
  });

  it('suit les charges qu’on lui donne, sur les mêmes pièces', () => {
    const p = tout(D, translation(v3(0, 40_000, 0)));
    const m = buildProject(p);
    const lourde = { ...p, loads: { ...p.loads, loads: { ...p.loads.loads, permanent: 1.5 } } };
    expect(runChecks(lourde, m).maxRatio).toBeGreaterThan(runChecks(p, m).maxRatio + 0.05);
    expect(runChecks(p, m).maxRatio).toBeCloseTo(verifier(D).maxRatio, 6);
  });
});

describe('ce qui se calcule sur d’autres paramètres', () => {
  /** Les barres de ce projet sont celles de l'autre, menées par `t`. */
  const memeCharpente = (p: ProjectParams, voulu: ProjectParams, t: Mouvement): void => {
    const [m, v] = [buildProject(p), buildProject(voulu)];
    expect(m.members.map((b) => `${b.id} ${b.profileId}`)).toEqual(v.members.map((b) => `${b.id} ${b.profileId}`));
    expect(Math.max(...v.members.map((b, i) => distance(t.point(b.start), (m.members[i] as Member).start)))).toBeLessThan(0.01);
    expect(m.constats).toEqual([]);
  };

  // ⚠ Chaque profil essayé déplaçait l'axe des pièces d'un bâtiment tourné sans qu'elles le suivent : on dimensionnait une ruine.
  it('se dimensionne comme sur ses files, et reste où on l’a mené', () => {
    const t = rotation(v3(15_000, 10_000, 0), Z, 30);
    const voulu = dimensionner(D);
    const r = dimensionner(tout(D, t));
    expect(r.changements).toEqual(voulu.changements);
    expect(r.masseApres).toBeCloseTo(voulu.masseApres, 3);
    memeCharpente(r.projet, voulu.projet, t);
  }, 60_000);

  it('une variante à une travée de moins aussi', () => {
    const t = rotation(v3(15_000, 10_000, 0), Z, 90);
    memeCharpente(proposer(tout(D, t), 'travees-moins').projet, proposer(D, 'travees-moins').projet, t);
  }, 60_000);

  it('déjà au plus juste, ses retouches ne changent pas d’un micron', () => {
    const p = tout(dimensionner(D).projet, rotation(v3(15_000, 10_000, 0), Z, 30));
    expect(dimensionner(p).projet).toEqual(p);
  }, 60_000);
});

describe('ce qui n’est pas un bloc', () => {
  it.each([
    ['la moitié des portiques écartée', faire(D, (m) => m.members.filter((b) => Math.max(b.start.x, b.end.x) < 15_000).map((b) => b.id), translation(v3(-3000, 0, 0)))],
    ['la toiture levée', faire(D, deRole('traverse', 'panne'), translation(v3(0, 0, 1000)))],
    ['la charpente couchée', tout(D, rotation(v3(15_000, 10_000, 0), v3(1, 0, 0), 90))],
    ['la charpente effacée', { ...D, ...effacer(D, buildProject(D), piecesDe(buildProject(D))) }],
  ] as const)('se calcule où il est : %s', (_, p) => {
    const m = buildProject(p);
    expect(blocDeplace(p, m)).toBeNull();
    expect(surSesFiles(p, m).modele).toBe(m);
  });
});
