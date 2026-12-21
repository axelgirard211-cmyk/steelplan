import { describe, expect, it } from 'vitest';
import { buildProject } from '../../core/build/buildProject';
import { JEU_GRUGEAGE } from '../../core/build/grugeages';
import { piecesDeDebit, type PieceDeDebit } from '../../core/drawing/sheets/element';
import { cutLengths } from '../../core/geometry/member';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import type { FreeMember, ProjectParams } from '../../core/model/project';
import { elementToDstv } from '../dstv';

/**
 * Bloc AK d'une solive grugée, lu comme le lirait la machine.
 *
 * Porteuse IPE 300 (dessus à 3150), solive IPE 200 à fleur de dessus : grugeage
 * de 30 × 75 depuis l'about porteur, about à 13,55 de l'axe porteur.
 */

const libre = (id: string, profile: string, x0: number, x1: number, y0: number, y1: number, z: number): FreeMember => ({
  id,
  profile,
  grade: 'S275',
  start: { x: x0, y: y0, z },
  end: { x: x1, y: y1, z },
  rotation: 0,
  label: id,
});

function piece(...solives: FreeMember[]): PieceDeDebit[] {
  const p: ProjectParams = {
    ...DEFAULT_PROJECT,
    freeMembers: [libre('P', 'IPE 300', 1000, 1000, 0, 6000, 3000), ...solives],
  };
  return piecesDeDebit(buildProject(p)).filter((e) => e.membre.id.startsWith('LIBRE-S'));
}

const OPTS = { meta: DEFAULT_PROJECT.meta };
const MOTS = new Set(['ST', 'BO', 'AK', 'EN']);

/** Tous les blocs AK, chacun en liste de [face, x, y]. */
function blocsAK(contenu: string): [string, number, number][][] {
  const l = contenu.trimEnd().split('\n').map((x) => x.trim());
  const out: [string, number, number][][] = [];
  for (let i = 0; i < l.length; i += 1) {
    if (l[i] !== 'AK') continue;
    const bloc: [string, number, number][] = [];
    for (let k = i + 1; k < l.length && !MOTS.has(l[k] as string); k += 1) {
      const [face, x, y] = (l[k] as string).split(/\s+/);
      bloc.push([face as string, Number(x), Number(y)]);
    }
    out.push(bloc);
  }
  return out;
}

const FACE = 7.1 / 2 + JEU_GRUGEAGE;

describe('DSTV — solive grugée', () => {
  const [e] = piece(libre('S', 'IPE 200', 1000, 5000, 3000, 3000, 3050));
  const contenu = elementToDstv(e!, OPTS) as string;
  const blocs = blocsAK(contenu);
  const L = Number(cutLengths(e!.membre).axis.toFixed(2));

  it('porte la longueur de débit éboutée dans l’en-tête', () => {
    expect(L).toBeCloseTo(4000 - FACE, 2);
    expect(contenu).toContain(`  ${L.toFixed(2)}\n`);
  });

  it('décrit l’âme par sa silhouette grugée, sans point doublé ni aller-retour', () => {
    const ame = blocs.find((b) => b[0]![0] === 'v')!;
    const pts = ame.map(([, x, y]) => `${x} ${y}`);
    // Fermé sur son point de départ.
    expect(pts[0]).toBe(pts[pts.length - 1]);
    // Grugeage de 30 × 75 en tête, dès l'about (origine des abscisses = face de coupe).
    expect(new Set(pts)).toEqual(new Set(['0 0', `${L} 0`, `${L} 200`, '75 200', '75 170', '0 170']));
    expect(pts).toHaveLength(7);
  });

  it('raccourcit la semelle supérieure, et ne touche pas l’inférieure', () => {
    const o = blocs.filter((b) => b[0]![0] === 'o');
    expect(o).toHaveLength(1);
    const xs = o[0]!.map(([, x]) => x);
    const ys = o[0]!.map(([, , y]) => y);
    expect(Math.min(...xs)).toBe(75);
    expect(Math.max(...xs)).toBe(L);
    expect([Math.min(...ys), Math.max(...ys)]).toEqual([0, 100]);
    expect(blocs.some((b) => b[0]![0] === 'u')).toBe(false);
  });

  it('garde chaque bloc sur une seule face', () => {
    for (const b of blocs) expect(new Set(b.map(([f]) => f)).size).toBe(1);
  });
});

describe('DSTV — grugeages aux deux fibres et aux deux abouts', () => {
  // Même hauteur que la porteuse, entre deux porteuses : quatre grugeages.
  const [e] = piece(libre('S', 'IPE 300', 1000, 4000, 3000, 3000, 3000));
  const p2: ProjectParams = {
    ...DEFAULT_PROJECT,
    freeMembers: [
      libre('P', 'IPE 300', 1000, 1000, 0, 6000, 3000),
      libre('Q', 'IPE 300', 4000, 4000, 0, 6000, 3000),
      libre('S', 'IPE 300', 1000, 4000, 3000, 3000, 3000),
    ],
  };
  const [e2] = piecesDeDebit(buildProject(p2)).filter((x) => x.membre.id === 'LIBRE-S');

  it('grugue haut et bas sur l’about porteur', () => {
    const blocs = blocsAK(elementToDstv(e!, OPTS) as string);
    const ame = blocs.find((b) => b[0]![0] === 'v')!;
    const L = Number(cutLengths(e!.membre).axis.toFixed(2));
    // 30 de grugeage sous le dessus (300 → 270) et au-dessus du dessous (0 → 30).
    expect(new Set(ame.map(([, x, y]) => `${x} ${y}`))).toEqual(
      new Set(['0 30', '75 30', '75 0', `${L} 0`, `${L} 300`, '75 300', '75 270', '0 270']),
    );
    expect(ame).toHaveLength(9);
    expect(blocs.filter((b) => b[0]![0] === 'o')).toHaveLength(1);
    expect(blocs.filter((b) => b[0]![0] === 'u')).toHaveLength(1);
  });

  it('donne à chaque semelle un seul tronçon entre ses deux grugeages', () => {
    expect(e2!.membre.notches).toHaveLength(4);
    const blocs = blocsAK(elementToDstv(e2!, OPTS) as string);
    const L = Number(cutLengths(e2!.membre).axis.toFixed(2));
    for (const face of ['o', 'u']) {
      const s = blocs.filter((b) => b[0]![0] === face);
      expect(s).toHaveLength(1);
      const xs = s[0]!.map(([, x]) => x);
      expect(Math.min(...xs)).toBe(75);
      expect(Math.max(...xs)).toBeCloseTo(L - 75, 2);
    }
  });
});
