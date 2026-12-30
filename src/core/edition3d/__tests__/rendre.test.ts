import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import type { StructuralModel } from '../../build/types';
import { distance, EZ, v3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { SANS_RETOUCHE_3D } from '../../model/retouches3d';
import type { Retouche } from '../carnet';
import { copier } from '../copier';
import { remettreSurSesFiles, rendreAuGenerateur, toutRendre } from '../effacer';
import { changerTout } from '../ensemble';
import { piecesDe } from '../lexique';
import { rotation, translation, type Mouvement } from '../mouvement';
import { deplacer } from '../mouvoir';

/**
 * RENDRE AU GÉNÉRATEUR, dans un bâtiment que la main a tourné de trente degrés.
 *
 * ⚠ La place que le générateur donne à une pièce est sur les files du projet. Le poteau rendu y
 * retournait, seul, à vingt mètres du bâtiment dont il est.
 */
type Geste = (p: ProjectParams, m: StructuralModel) => Retouche;
const enchainer = (p0: ProjectParams, ...l: readonly Geste[]): ProjectParams => l.reduce((p, f) => ({ ...p, ...f(p, buildProject(p)) }), p0);

const TOUR = rotation(v3(3000, 8000, 0), EZ, 30);
const tourner: Geste = (p, m) => deplacer(p, m, piecesDe(m), TOUR);
/** Dans les axes du bâtiment tourné. */
const bouger = (id: string, x: number): Geste => (p, m) => deplacer(p, m, [id], translation(TOUR.direction(v3(x, 0, 0))));
const rendre = (ids: (m: StructuralModel) => readonly string[]): Geste => (p, m) => rendreAuGenerateur(p, m, ids(m));
const grossir: Geste = (p, m) => changerTout(p, m, ['1-PG'], { profil: 'IPE 450' });
/** Un poteau et sa console, recopiés quatre mètres devant le long pan. */
const doubler =
  (t: Mouvement): Geste =>
  (p, m) =>
    copier(p, m, ['3-PG'], [translation(t.direction(v3(0, -4000, 0)))]);
const SUR_PLACE = translation(v3(0, 0, 0));

/** Ce qui sépare ces deux charpentes, la seconde une fois menée par `t` (mm) ; ce sont les mêmes pièces. */
function ecart(m: StructuralModel, voulue: StructuralModel, t: Mouvement): number {
  expect(piecesDe(m)).toEqual(piecesDe(voulue));
  return Math.max(...voulue.members.flatMap((b, i) => (['start', 'end'] as const).map((k) => distance(t.point(b[k]), (m.members[i] as typeof b)[k]))));
}

describe('dans un bâtiment tourné', () => {
  it('une pièce rendue reprend sa place dans le bâtiment, et non sur les files', () => {
    const p = enchainer(D, tourner, bouger('2-PG', 300), grossir, rendre(() => ['2-PG']));
    expect(ecart(buildProject(p), buildProject(enchainer(D, grossir)), TOUR)).toBeLessThan(0.001);
  });

  it('le bâtiment pris tout entier revient sur ses files, comme le générateur le fait', () => {
    const p = enchainer(D, tourner, bouger('2-PG', 300), grossir, rendre(piecesDe));
    expect(p.retouches3d).toEqual(SANS_RETOUCHE_3D);
  });

  it('remis sur ses files, il garde ce que la main y a changé, et les pièces ajoutées le suivent', () => {
    const p = enchainer(D, tourner, grossir, doubler(TOUR), remettreSurSesFiles);
    const chezLui = enchainer(D, grossir, doubler(SUR_PLACE));
    expect(p.retouches3d.barres).toEqual(chezLui.retouches3d.barres);
    expect(Object.keys(p.retouches3d.barres)).toEqual(['1-PG']);
    expect(ecart(buildProject(p), buildProject(chezLui), SUR_PLACE)).toBeLessThan(0.001);
  });

  it('tout rendre ne laisse que les pièces ajoutées', () => {
    const p = enchainer(D, tourner, grossir, bouger('2-PG', 300), doubler(TOUR), toutRendre);
    expect(p.retouches3d.barres).toEqual({});
    expect(ecart(buildProject(p), buildProject(enchainer(D, doubler(SUR_PLACE))), SUR_PLACE)).toBeLessThan(0.001);
  });
});
