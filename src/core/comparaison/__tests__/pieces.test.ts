import { describe, expect, it } from 'vitest';
import { buildBom, type Bom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import type { StructuralModel } from '../../build/types';
import { memberFrame } from '../../geometry/member';
import { dot, scale, sub, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { comparerPieces, type ComparaisonPieces, type PieceComparee } from '../pieces';

const etat = (p: ProjectParams): { model: StructuralModel; bom: Bom } => {
  const model = buildProject(p);
  return { model, bom: buildBom(p, model) };
};
const D = DEFAULT_PROJECT;
const DEPART = etat(D);

const depuisLeDepart = (p: ProjectParams): ComparaisonPieces => comparerPieces(DEPART, etat(p));

const piece = (c: ComparaisonPieces, repere: string): PieceComparee => {
  const x = c.pieces.find((q) => (q.apres ?? q.avant)?.repere === repere);
  if (!x) throw new Error(`repère ${repere} absent de la comparaison`);
  return x;
};

/** Tout repère de l'arrivée est cité une fois, et une seule : rien ne se perd. */
function toutEstCite(c: ComparaisonPieces, p: ProjectParams): void {
  const { bom } = etat(p);
  const cites = c.pieces.flatMap((x) => (x.apres ? [x.apres.repere] : []));
  const attendus = [...bom.debit.map((l) => l.mark), ...bom.toles.map((l) => l.mark)];
  expect(new Set(cites).size).toBe(cites.length);
  expect(new Set(cites)).toEqual(new Set([...attendus, ...cites]));
  for (const r of attendus) expect(cites).toContain(r);
}

describe('ce qui change d’un indice à l’autre', () => {
  it('ne trouve rien entre un projet et lui-même', () => {
    const c = depuisLeDepart(D);
    expect(c.pieces.every((x) => x.statut === 'identique')).toBe(true);
    expect(c.aFabriquer).toBe(0);
    expect(c.masseAFabriquer).toBe(0);
    expect(c.boulonnerie).toEqual([]);
    toutEstCite(c, D);
  });

  it('une platine plus épaisse : la tôle se refait, le poteau se reprend à la soudure', () => {
    const c = depuisLeDepart({
      ...D,
      connections: { ...D.connections, columnBase: { ...D.connections.columnBase, thickness: 30 } },
    });
    const tole = piece(c, 'PP1');
    expect(tole.statut).toBe('modifiee');
    expect(tole.differences).toEqual(['épaisseur 25 → 30 mm (+5)']);
    expect(tole.aFabriquer).toBe(12);

    // ⚠ Le poteau est débité, percé, grugé : il reste bon. L'annoncer « à refaire »
    // ferait jeter douze IPE 400.
    const poteau = piece(c, 'PO1');
    expect(poteau.statut).toBe('soudee');
    expect(poteau.aFabriquer).toBe(0);
    expect(poteau.differences).toEqual(['tôle soudée modifiée : PP1']);
    expect(poteau.reprise).toBe('12 pièces à reprendre à la soudure, barre inchangée');

    // La seule masse à refaire est celle des douze platines.
    expect(c.masseAFabriquer).toBeCloseTo(12 * (tole.apres?.masseUnitaire ?? 0), 6);
    // La tige d'ancrage traverse la platine : 5 mm de plus.
    expect(c.boulonnerie.map((b) => [b.avant, b.apres])).toEqual([
      [48, 0],
      [0, 48],
    ]);
  });

  it('un autre profil : la pièce est dite modifiée, avec l’ancien et le nouveau', () => {
    const c = depuisLeDepart({ ...D, frame: { ...D.frame, columnProfile: 'IPE 450' } });
    const poteau = piece(c, 'PO1');
    expect(poteau.statut).toBe('modifiee');
    expect(poteau.differences[0]).toBe('IPE 400 → IPE 450');
    expect(poteau.reprise).toBe('');
    expect(poteau.aFabriquer).toBe(12);
    // Une panne n'a pas bougé d'un millimètre : elle reste bonne.
    expect(piece(c, 'PA1').statut).toBe('identique');
  });

  it('une travée de plus : seules les pièces en plus sont à lancer', () => {
    const p = { ...D, grid: { ...D.grid, nBays: 6 } };
    const c = depuisLeDepart(p);
    const poteau = piece(c, 'PO1');
    expect(poteau.statut).toBe('quantite');
    expect(poteau.differences).toEqual(['12 → 14 pièces']);
    expect(poteau.aFabriquer).toBe(2);
    expect(c.compte.modifiee + c.compte.nouvelle + c.compte.supprimee).toBe(0);
    toutEstCite(c, p);
  });

  it('l’aller et le retour se répondent : ce qui est nouveau dans un sens disparaît dans l’autre', () => {
    const p = { ...D, secondary: { ...D.secondary, rails: { ...D.secondary.rails, enabled: false } } };
    const sans = etat(p);
    const aller = comparerPieces(DEPART, sans);
    const retour = comparerPieces(sans, DEPART);
    const reperes = (c: ComparaisonPieces, s: PieceComparee['statut']): string[] =>
      c.pieces.filter((x) => x.statut === s).map((x) => (x.apres ?? x.avant)?.repere ?? '');
    expect(aller.compte.supprimee).toBeGreaterThan(0);
    expect(reperes(aller, 'supprimee')).toEqual(reperes(retour, 'nouvelle'));
    expect(aller.masseApres).toBe(retour.masseAvant);
  });

  it('un repère qui change de nom sans changer de forme n’est pas à refaire', () => {
    /*
     * ⚠ Le piège que ce module existe pour éviter : les repères se numérotent
     * dans l'ordre d'apparition. On renomme ici PA1 en PA9 sans rien toucher
     * d'autre — la pièce est la même, l'étiquette seule est à refaire.
     */
    const renommer = (s: string): string => (s === 'PA1' ? 'PA9' : s);
    const model: StructuralModel = {
      ...DEPART.model,
      members: DEPART.model.members.map((m) => ({ ...m, mark: renommer(m.mark) })),
    };
    const bom = buildBom(D, model);
    const c = comparerPieces(DEPART, { model, bom });
    const panne = piece(c, 'PA9');
    expect(panne.statut).toBe('renommee');
    expect(panne.differences).toEqual(['s’appelait PA1']);
    expect(c.aFabriquer).toBe(0);
  });

  it('un trou de plus dans une tôle : on perce la pièce existante', () => {
    // Un trou ajouté dans l'axe d'une platine, tous les autres à leur place.
    const cible = DEPART.model.plates.find((q) => q.mark === 'PP1');
    if (!cible) throw new Error('pas de platine PP1');
    const modele = cible.holes[0];
    if (!modele) throw new Error('platine sans trou');
    const model: StructuralModel = {
      ...DEPART.model,
      plates: DEPART.model.plates.map((q) =>
        q.mark === 'PP1' ? { ...q, holes: [...q.holes, { ...modele, s: 0, at: { y: 0, z: 0 } }] } : q,
      ),
    };
    const c = comparerPieces(DEPART, { model, bom: buildBom(D, model) });
    const tole = piece(c, 'PP1');
    expect(tole.statut).toBe('modifiee');
    expect(tole.reprise).toBe('percer 1 trou de plus sur la pièce existante');
    expect(tole.aFabriquer).toBe(0);
  });

  it('une coupe de même angle, penchée de l’autre côté : la barre se refait, et ce n’est pas un grugeage', () => {
    const symetrique = (n: Vec3, axe: Vec3): Vec3 => sub(scale(axe, 2 * dot(n, axe)), n);
    const members = DEPART.model.members.map((m) =>
      m.mark === 'TR1' ? { ...m, cutEnd: { ...m.cutEnd, normal: symetrique(m.cutEnd.normal, memberFrame(m).ax) } } : m,
    );
    const model = { ...DEPART.model, members };
    const traverse = piece(comparerPieces(DEPART, { model, bom: buildBom(D, model) }), 'TR1');
    expect(traverse.statut).toBe('modifiee');
    expect(traverse.differences).toContain('coupe ou grugeage modifié');
    expect(traverse.reprise).toBeNull();
  });

  it('les masses avant et après sont celles des deux nomenclatures', () => {
    const p = { ...D, frame: { ...D.frame, rafterProfile: 'IPE 400' as const } };
    const c = depuisLeDepart(p);
    expect(c.masseAvant).toBe(DEPART.bom.totals.massSteel);
    expect(c.masseApres).toBe(etat(p).bom.totals.massSteel);
    expect(c.masseAFabriquer).toBeLessThanOrEqual(c.masseApres);
  });
});
