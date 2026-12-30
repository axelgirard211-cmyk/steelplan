import type { Draft } from 'immer';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildProject } from '../../core/build/buildProject';
import type { StructuralModel } from '../../core/build/types';
import { blocDeplace } from '../../core/edition3d/bloc';
import { piecesDe } from '../../core/edition3d/lexique';
import { composer, rotation, translation, type Mouvement } from '../../core/edition3d/mouvement';
import { deplacer } from '../../core/edition3d/mouvoir';
import { distance, EZ, v3 } from '../../core/math/vec3';
import { DEFAULT_PROJECT as D } from '../../core/model/defaults';
import type { ProjectParams } from '../../core/model/project';
import { checksReport, structuralModel } from '../derived';
import { useProjectStore } from '../store';

/**
 * ⚠ TOURNER LE BÂTIMENT, PUIS CHANGER SA PORTÉE. Chaque pièce gardait l'écart qui la menait d'une
 * place où elle n'était plus : trois cent soixante barres sur quatre cent vingt-cinq partaient de
 * travers, et la travée ajoutée restait où le bâtiment n'était plus.
 */
const GESTES: readonly (readonly [string, Mouvement])[] = [
  ['déplacé', translation(v3(5000, 3000, 0))],
  ['tourné d’équerre', rotation(v3(15_000, 10_000, 0), EZ, 90)],
  ['tourné de biais, et monté', composer(rotation(v3(15_000, 10_000, 0), EZ, 20), translation(v3(0, 0, 1200)))],
];

type Recette = (d: Draft<ProjectParams>) => void;
const SAISIES: readonly (readonly [string, Recette])[] = [
  ['une travée de plus', (d) => void (d.grid.nBays += 1)],
  ['deux mètres de portée', (d) => void (d.grid.span += 2000)],
  ['une pente plus forte', (d) => void ((d.grid.slope = 25), (d.grid.slopeRight = 25))],
  ['un mètre de haut', (d) => void (d.grid.eaveHeight += 1000)],
  ['d’autres poteaux', (d) => void (d.frame.columnProfile = 'HEA 400')],
  ['d’autres traverses, et leurs jarrets', (d) => void ((d.frame.rafterProfile = 'IPE 400'), (d.frame.ridgeHaunch.enabled = true))],
  ['une porte', (d) => void ((d.ouvertures.enabled = true), d.ouvertures.items.push({ id: 'OU1', face: 'long-pan-gauche', type: 'porte', position: 1900, largeur: 1200, hauteur: 2100, allege: 0 }))],
];

const projet = (): ProjectParams => useProjectStore.getState().project;
const saisir = (recette: Recette): void => useProjectStore.getState().edit('Saisie', recette);
const ouvrir = (p: ProjectParams): void => useProjectStore.getState().loadProject(p);
const mene = (p: ProjectParams, t: Mouvement): ProjectParams => {
  const m = buildProject(p);
  return { ...p, ...deplacer(p, m, piecesDe(m), t) };
};

/** Ce qui sépare cette charpente de l'autre, une fois celle-ci menée par `t` (mm) ; ses pièces doivent être les mêmes. */
function ecart(m: StructuralModel, voulue: StructuralModel, t: Mouvement): number {
  const noms = (x: StructuralModel): string[] => [...x.members, ...x.plates, ...x.haunches].map((q) => `${q.id} ${q.mark}`);
  expect(noms(m)).toEqual(noms(voulue));
  return Math.max(
    ...voulue.members.flatMap((b, i) => (['start', 'end'] as const).map((bout) => distance(t.point(b[bout]), (m.members[i] as typeof b)[bout]))),
    ...voulue.plates.map((x, i) => distance(t.point(x.origin), (m.plates[i] as typeof x).origin)),
  );
}

beforeEach(() => ouvrir(D));

describe('un bâtiment mené ailleurs, dont on change ensuite les paramètres', () => {
  it.each(GESTES)('y reste, avec tout ce qu’il gagne : %s', (_, t) => {
    for (const [quoi, saisie] of SAISIES) {
      ouvrir(D);
      saisir(saisie);
      const voulue = structuralModel(projet());
      const taux = checksReport(projet()).maxRatio;
      ouvrir(mene(D, t));
      saisir(saisie);
      expect(ecart(structuralModel(projet()), voulue, t), quoi).toBeLessThan(0.01);
      expect(structuralModel(projet()).constats, quoi).toEqual([]);
      expect(checksReport(projet()).maxRatio, quoi).toBeCloseTo(taux, 4);
    }
  }, 60_000);

  it('garde ce que l’on y a retouché, et ne dérive pas d’une saisie à l’autre', () => {
    const [, tour] = GESTES[2] as (typeof GESTES)[number];
    // Un poteau écarté de trente centimètres, dans les axes du bâtiment, puis le tout tourné.
    const un: ProjectParams = { ...D, ...deplacer(D, buildProject(D), ['2-PG'], translation(v3(300, 0, 0))) };
    ouvrir(mene(un, tour));
    for (let i = 0; i < 12; i++) saisir((d) => void (d.grid.span += i % 2 === 0 ? 2000 : -2000));
    expect(ecart(structuralModel(projet()), buildProject(un), tour)).toBeLessThan(0.001);
    const bloc = blocDeplace(projet(), structuralModel(projet()));
    expect(Object.keys(bloc?.projet.retouches3d.barres ?? {})).toEqual(['2-PG']);
  }, 30_000);

  it('se tape chiffre après chiffre : ce qui n’est pas un bâtiment ne déplace rien', () => {
    const [, t] = GESTES[1] as (typeof GESTES)[number];
    ouvrir(mene(D, t));
    const avant = projet().retouches3d;
    for (const portee of [0, 2, 22, 220, 2200]) saisir((d) => void (d.grid.span = portee));
    expect(projet().retouches3d).toBe(avant);
    saisir((d) => void (d.grid.span = 22_000));
    expect(ecart(structuralModel(projet()), buildProject({ ...D, grid: { ...D.grid, span: 22_000 } }), t)).toBeLessThan(0.01);
  });

  it('se défait et se refait d’un coup', () => {
    ouvrir(mene(D, GESTES[1]?.[1] as Mouvement));
    const avant = projet();
    saisir((d) => void (d.grid.nBays += 1));
    const apres = projet();
    expect(useProjectStore.getState().past).toHaveLength(1);
    useProjectStore.getState().undo();
    expect(projet()).toEqual(avant);
    useProjectStore.getState().redo();
    expect(projet()).toEqual(apres);
  });

  it('un prix, une charge, un titre n’y touchent pas', () => {
    ouvrir(mene(D, GESTES[2]?.[1] as Mouvement));
    const avant = projet().retouches3d;
    saisir((d) => void (d.meta.nom = 'Hangar'));
    saisir((d) => void (d.loads.loads.permanent = 0.8));
    expect(projet().retouches3d).toBe(avant);
  });

  it('une pièce déplacée seule garde, elle, l’écart qu’on lui a donné', () => {
    const seule: ProjectParams = { ...D, ...deplacer(D, buildProject(D), ['2-PG'], translation(v3(300, 0, 0))) };
    ouvrir(seule);
    saisir((d) => void (d.grid.span += 2000));
    expect(projet().retouches3d).toBe(seule.retouches3d);
  });
});
