import { describe, expect, it } from 'vitest';
import { getProfile } from '../../../catalog/index';
import { fibreAbscissa, memberFrame, type Member } from '../../../geometry/member';
import { add, distance, dot, scale, sub, v3, type Vec3 } from '../../../math/vec3';
import { DEFAULT_PROJECT } from '../../../model/defaults';
import type { ProjectParams } from '../../../model/project';
import type { Retouches3d } from '../../../model/retouches3d';
import { listerBoulons } from '../../bolts';
import { buildProject } from '../../buildProject';
import { plateFrame } from '../../connections/geom';
import type { Plate, StructuralModel } from '../../types';
import { piece, retoucher } from './outils';

/**
 * LE JOINT D'UNE TRAVERSE EN DEUX TRONÇONS, une fois la main passée dessus.
 *
 * C'est l'assemblage du faîtage : il se reprend comme lui quand on change un tronçon, qu'on le
 * déplace ou qu'on épaissit une platine.
 */
const P: ProjectParams = { ...DEFAULT_PROJECT, connections: { ...DEFAULT_PROJECT.connections, splice: { ...DEFAULT_PROJECT.connections.splice, enabled: true } } };
const M = buildProject(P);
const EP = P.connections.splice.thickness;

interface Joint {
  readonly bas: Member;
  readonly haut: Member;
  /** Platine du tronçon bas, et celle du haut. */
  readonly a: Plate;
  readonly b: Plate;
}
const jointDe = (m: StructuralModel): Joint => ({ bas: piece(m.members, '2-TGa'), haut: piece(m.members, '2-TGb'), a: piece(m.plates, '2-TGa-PLR'), b: piece(m.plates, '2-TGb-PLR') });
const apres = (r: Partial<Retouches3d>): StructuralModel => retoucher(P, r);
const boulonsDuJoint = (m: StructuralModel): number => listerBoulons(m.members, m.plates).filter((b) => b.pieces.includes('2-TGa-PLR')).length;

/** Où l'axe d'une barre rencontre sa coupe. */
const nu = (m: Member, bout: 'start' | 'end'): Vec3 => {
  const f = memberFrame(m);
  return add(m.start, scale(f.ax, fibreAbscissa(f, m.start, bout === 'start' ? m.cutStart : m.cutEnd, { y: 0, z: 0 })));
};

/** Chaque platine contre la coupe de son tronçon, les deux l'une contre l'autre, leurs trous en face. */
function attendreFerme(m: StructuralModel): void {
  const { bas, haut, a, b } = jointDe(m);
  const { n } = plateFrame(a);
  expect(Math.abs(dot(plateFrame(b).n, n))).toBeCloseTo(1, 9);
  for (const [q, pl] of [[nu(bas, 'end'), a], [nu(haut, 'start'), b]] as const) expect(Math.abs(dot(sub(pl.origin, q), n))).toBeCloseTo(pl.thickness / 2, 6);
  expect(Math.abs(dot(sub(b.origin, a.origin), n))).toBeCloseTo((a.thickness + b.thickness) / 2, 6);
  expect([a.pairedWith, b.pairedWith]).toEqual([b.id, a.id]);
  const tiges = listerBoulons(m.members, m.plates).filter((x) => x.pieces.includes(a.id) || x.pieces.includes(b.id));
  expect(tiges).toHaveLength(a.holes.length);
  for (const t of tiges) {
    expect([...t.pieces].sort()).toEqual([a.id, b.id]);
    expect(t.grip).toBeCloseTo(a.thickness + b.thickness, 6);
  }
  expect(m.constats).toEqual([]);
}

/** Étendue d'une platine selon la hauteur de section d'une barre, depuis son axe (mm). */
const etendue = (pl: Plate, m: Member): readonly [number, number] => {
  const { az } = memberFrame(m);
  const zs = pl.outline.map((q) => dot(sub(add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z))), m.start), az));
  return [Math.min(...zs), Math.max(...zs)];
};

describe('joint d’une traverse en deux tronçons, repris après la main', () => {
  it('se retrouve tel que le générateur le pose', () => {
    attendreFerme(M);
    expect(boulonsDuJoint(M)).toBe(2 * P.connections.splice.rows);
  });

  it('prend la platine du plus haut des deux profils quand un seul tronçon en change', () => {
    const m = apres({ barres: { '2-TGb': { profil: 'IPE 300' } } });
    const { bas, haut, a, b } = jointDe(m);
    expect(haut.profileId).toBe('IPE 300');
    attendreFerme(m);
    expect(boulonsDuJoint(m)).toBe(boulonsDuJoint(M));
    for (const pl of [a, b]) {
      // Elle affleure le dessus des deux, et couvre le plus haut, dessous compris.
      expect(etendue(pl, bas)[1]).toBeCloseTo(getProfile('IPE 360').h / 2, 6);
      expect(etendue(pl, haut)[1]).toBeCloseTo(getProfile('IPE 300').h / 2, 6);
      expect(etendue(pl, bas)[0]).toBeLessThanOrEqual(-getProfile('IPE 360').h / 2 - P.connections.splice.overhang + 1e-6);
    }
  });

  it('raccourcit le tronçon dont on épaissit la platine, et lui seul', () => {
    const m = apres({ toles: { '2-TGa-PLR': { epaisseur: EP + 12 } } });
    attendreFerme(m);
    const noeud = piece(M.members, '2-TGa').end;
    const { bas, haut } = jointDe(m);
    expect(distance(nu(bas, 'end'), noeud)).toBeCloseTo(EP + 12, 6);
    expect(distance(nu(haut, 'start'), noeud)).toBeCloseTo(EP, 6);
  });

  it.each([
    ['levé de douze centimètres', v3(0, 0, 120)],
    ['glissé d’un demi-mètre vers le faîtage', scale(memberFrame(piece(M.members, '2-TGa')).ax, 500)],
  ])('suit les deux tronçons : %s', (_, d) => {
    const m = apres({ barres: { '2-TGa': { fin: d }, '2-TGb': { debut: d } } });
    attendreFerme(m);
    expect(boulonsDuJoint(m)).toBe(boulonsDuJoint(M));
    expect(distance(jointDe(m).a.origin, add(jointDe(M).a.origin, d))).toBeLessThan(6);
  });

  it('se referme sur un tronçon qu’on n’a reculé que de quelques centimètres', () => {
    const recul = scale(memberFrame(piece(M.members, '2-TGa')).ax, -60);
    attendreFerme(apres({ barres: { '2-TGa': { fin: recul } } }));
  });

  it('se défait au-delà d’une hauteur de profil, et le dit', () => {
    const loin = scale(memberFrame(piece(M.members, '2-TGa')).ax, -1500);
    const m = apres({ barres: { '2-TGa': { fin: loin } } });
    expect(m.plates.filter((pl) => pl.id.startsWith('2-TG') && pl.id.endsWith('-PLR'))).toEqual([]);
    expect(m.constats.map((c) => [c.piece, c.nature])).toContainEqual(['2-TGa', 'noeud']);
  });

  it('ne se boulonne pas sur un trait de scie', () => {
    const m = apres({ barres: { '2-TGa': { coupeFin: { retrait: 300, normale: v3(1, 0, 0), franche: true } } } });
    expect(m.plates.filter((pl) => pl.id.startsWith('2-TG') && pl.id.endsWith('-PLR'))).toEqual([]);
  });

  it('un jarret d’un autre profil, posé à la main à cheval dessus, pend sous la semelle de la traverse', () => {
    const { bas } = jointDe(M);
    const { ax, az } = memberFrame(bas);
    const pose = (racine: Vec3): number | undefined => {
      const m = apres({ jarretsLibres: [{ id: 'J1', profil: 'IPE 200', nuance: 'S235', racine, pointe: add(racine, scale(ax, 900)), bas: scale(az, -1), hauteur: 150, libelle: '' }] });
      return piece(m.haunches, 'JARRET-J1').sousAxe;
    };
    const sousLaSemelle = getProfile(bas.profileId).h / 2;
    expect(pose(add(bas.end, scale(ax, -2000)))).toBeCloseTo(sousLaSemelle, 6);
    // ⚠ Aucun tronçon ne portait ses deux bouts : il se posait à la demi-hauteur de son propre profil, dans la traverse.
    expect(pose(add(bas.end, scale(ax, -400)))).toBeCloseTo(sousLaSemelle, 6);
  });
});
