import { describe, expect, it } from 'vitest';
import type { CoteDessin } from '../annotations';
import { poser } from '../poser';
import { regleDe } from '../regle';
import { cleDeRef, empreintes, reecrire, retouchesVides, type EntiteDessin, type RetouchesDePlanche } from '../retouches';
import { DrawScene, pt, type DrawEntity } from '../scene';
import type { Sheet } from '../sheet';
import { retouchee, suivre } from '../suiviDesRetouches';

/** Ce que l'onglet Plans dit avant d'imprimer : à revoir, planche par planche, et ce qui n'a plus de planche. */

const feuille = (id: string, longueur: number, texte = 'TR1'): Sheet => {
  const s = new DrawScene();
  s.rectangle(pt(20, 50), pt(20 + longueur, 60));
  s.texte(pt(30, 80), texte);
  return { id, kind: 'detail', titre: `Planche ${id}`, format: 'A3', echelle: 20, scene: s };
};
const cote: CoteDessin = { kind: 'cote', a: pt(20, 50), b: pt(120, 50), decalage: -8, texte: '', layer: 'cotation', echelle: 0 };

let n = 0;
/** Une cote posée, le texte d'origine effacé ou déplacé. */
function retoucher(s: Sheet, nouvelles: readonly EntiteDessin[], texte?: 'efface' | 'deplace'): RetouchesDePlanche {
  const cles = empreintes(s.scene.entities);
  const [k, e] = [...s.scene.entities.entries()].find(([, x]) => x.kind === 'texte') as [number, Extract<DrawEntity, { kind: 'texte' }>];
  const ref = { type: 'generee', cle: cles[k] as string } as const;
  const changes = texte === undefined ? [] : [{ el: { ref }, par: texte === 'efface' ? [] : [{ ...e, at: pt(40, 90) }] }];
  const { retouches, suite, neuves } = reecrire(retouchesVides(s.id), changes, nouvelles, () => `s${++n}`);
  const ecrits = new Map<string, EntiteDessin | null>([...(suite.get(cleDeRef(ref)) ?? []).map((c) => [c.slice(2), e] as const), ...neuves.map((c) => [c.slice(2), null] as const)]);
  return poser(regleDe(s, undefined, cles), s, retouches, ecrits, cles);
}
const parPlanche = (...l: RetouchesDePlanche[]): ReadonlyMap<string, RetouchesDePlanche> => new Map(l.map((r) => [r.planche, r]));

const [A, B] = [feuille('a', 100), feuille('b', 100)];

describe('suivre', () => {
  it('ne dit rien tant que tout est à sa place', () => {
    const r = parPlanche(retoucher(A, [cote], 'deplace'), retoucher(B, [cote], 'efface'));
    expect(suivre([A, B], r)).toEqual({ planches: [], orphelines: [] });
    expect(suivre([feuille('a', 100), feuille('b', 100)], r).planches).toEqual([]);
  });

  it('compte chaque planche que le modèle a changée, dans l’ordre du dossier', () => {
    const r = parPlanche(retoucher(B, [cote]), retoucher(A, [cote], 'deplace'));
    const l = suivre([feuille('a', 110, 'TR2'), feuille('c', 40), feuille('b', 110)], r).planches;
    // Sur « a », la cote et le texte déplacé : celui-ci cache son origine, et ne compte qu'une fois.
    expect(l.map((x) => [x.sheet.titre, x.nombre])).toEqual([
      ['Planche a', 2],
      ['Planche b', 1],
    ]);
  });

  it('compte aussi un effacement dont l’objet est revenu autrement', () => {
    const r = parPlanche(retoucher(A, [], 'efface'));
    expect(suivre([feuille('a', 100, 'TR2')], r).planches.map((x) => x.nombre)).toEqual([1]);
  });

  it('nomme les retouches dont la planche n’est plus au dossier, sauf les bordereaux, qui n’en sont pas', () => {
    const perdue = { ...retoucher(B, [cote]), titre: 'Assemblage TR2' };
    const r = parPlanche(retoucher(A, [cote]), perdue, { ...retouchesVides('bordereau-debit'), masques: ['x'] });
    expect(suivre([A], r)).toEqual({ planches: [], orphelines: [perdue] });
  });
});

it('ne recompose une planche que si elle a changé, ou ses retouches', () => {
  const r = retoucher(A, [cote]);
  expect(retouchee(A, r)).toBe(retouchee(A, r));
  expect(retouchee(feuille('a', 110), r).aRevoir).toBe(1);
  expect(retouchee(A, r).aRevoir).toBe(0);
  expect(retouchee(A, undefined).sheet).toBe(A);
});
