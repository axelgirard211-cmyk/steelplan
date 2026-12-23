import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../core/build/buildProject';
import { rectangle } from '../../../core/build/connections/geom';
import { piece, projetsDEpreuve, retoucher } from '../../../core/build/retouches/__tests__/outils';
import type { StructuralModel } from '../../../core/build/types';
import { memberFrame } from '../../../core/geometry/member';
import { dot, scale, sub, v3, type Vec3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT as D } from '../../../core/model/defaults';
import type { Retouches3d, SoudureLibre, ToleLibre } from '../../../core/model/retouches3d';
import type { Solide } from '../solide';
import { cordonsDe, type Cordon } from '../soudures';

/** CORDONS D'UN MODÈLE CHANGÉ À LA MAIN : chacun se voit, là où il est, sur la longueur qu'on lui donne. */

const M = buildProject(D);

/** Un hangar compte six cents cordons pour vingt formes : chacune n'est taillée qu'une fois. */
const formes = new Map<string, Solide>();
function forme({ cle, tailler }: Cordon): Solide {
  const s = formes.get(cle) ?? tailler();
  formes.set(cle, s);
  return s;
}

/** Le bourrelet passe-t-il à moins de `rayon` de ce point ? À la boîte de chacun de ses triangles. */
function passePres(c: Cordon, p: Vec3, rayon: number): boolean {
  const { positions, indices } = forme(c);
  const d = sub(p, c.pose.o);
  const q = [dot(d, c.pose.x), dot(d, c.pose.y), dot(d, c.pose.z)] as const;
  const lire = (i: number, k: number): number => positions[(indices[i] as number) * 3 + k] as number;
  for (let i = 0; i < indices.length; i += 3) {
    let d2 = 0;
    for (const k of [0, 1, 2] as const) {
      const [u, v, w] = [lire(i, k), lire(i + 1, k), lire(i + 2, k)];
      d2 += Math.max(Math.min(u, v, w) - q[k], q[k] - Math.max(u, v, w), 0) ** 2;
    }
    if (d2 < rayon * rayon) return true;
  }
  return false;
}

/** Les cordons de chaque soudure. */
function parSoudure(m: StructuralModel): Map<string, Cordon[]> {
  const out = new Map<string, Cordon[]>();
  for (const c of cordonsDe(m)) for (const id of c.soudures) out.set(id, [...(out.get(id) ?? []), c]);
  return out;
}

/** Les soudures sans cordon, ou dont le cordon passe loin de leur point d'amorce : à plus du rayon d'un tube, celui d'une fente étant sur son axe. */
function malPlacees(m: StructuralModel): string[] {
  const cordons = parSoudure(m);
  return m.welds.filter((w) => !cordons.get(w.id)?.some((c) => passePres(c, w.at, 60))).map((w) => w.id);
}

const longueur = (c: Cordon): number => {
  const { min, max } = forme(c);
  return Math.round((max[0] - min[0]) * 10) / 10;
};

const raidisseur = piece(M.plates, '1-PG-RDHb').outline;
const oreille: ToleLibre = {
  id: 'A',
  nature: 'libre',
  nuance: 'S235',
  epaisseur: 10,
  contour: [{ y: -150, z: 0 }, { y: 150, z: 0 }, { y: 150, z: 120 }, { y: -150, z: 120 }],
  trous: [],
  porteur: '3-TG',
  origine: v3(3000, 0, -180),
  u: v3(1, 0, 0),
  v: v3(0, 0, -1),
  libelle: 'oreille',
};
const tube = memberFrame(piece(M.members, 'CVT-0-0-d1')).ax;

describe('cordons d’un modèle changé à la main', () => {
  it('passent par leur point d’amorce dans tous les modèles du générateur', () => {
    for (const [nom, p] of projetsDEpreuve()) expect(malPlacees(buildProject(p)), nom).toEqual([]);
  });

  it.each<[string, Partial<Retouches3d>]>([
    ['raidisseur recoupé à mi-hauteur', { toles: { '1-PG-RDHb': { contour: raidisseur.map((q) => ({ y: q.y, z: Math.min(q.z, 0) })) } } }],
    ['raidisseur qui ne touche plus rien', { toles: { '1-PG-RDHb': { contour: rectangle(30, 30) } } }],
    ['platine de pied glissée', { toles: { '2-PG-PLP': { deplacement: v3(0, 40, 0) } } }],
    ['plat de diagonale sorti de son tube', { toles: { 'CVT-0-0-d1-PC0': { deplacement: scale(tube, -400) } } }],
    ['échantignolle et équerre changées de profil', { barres: { 'AT-g3-1': { profil: 'IPE 120' }, 'ATL-00-g': { profil: 'SHS 80x80x4' } } }],
    ['traverse changée en tube, jarret dessous', { barres: { '3-TG': { profil: 'CHS 219.1x6.3' } } }],
    ['oreille pendue au milieu d’une traverse', { tolesLibres: [oreille] }],
    ['platine recopiée au milieu d’une traverse', { tolesLibres: [{ ...oreille, nature: 'platine-about', origine: v3(3000, 0, 0), u: v3(0, 1, 0), v: v3(0, 0, 1), contour: rectangle(200, 400) }] }],
  ])('%s : chaque soudure garde le sien', (_, r) => {
    const m = retoucher(D, r);
    expect(malPlacees(m)).toEqual([]);
    expect(parSoudure(m).size).toBe(m.welds.length);
  });

  const avecSoudure = (s: Partial<SoudureLibre>): Cordon[] => {
    const ici = retoucher(D, { tolesLibres: [oreille] });
    const posee = ici.welds.find((w) => w.between[1] === 'TOLE-A');
    if (!posee) throw new Error('oreille non soudée');
    const de: SoudureLibre = { id: 'S', type: 'angle-double', gorge: 5, longueur: 100, continu: true, entre: ['3-TG', 'TOLE-A'], at: posee.at, ...s };
    return parSoudure(retoucher(D, { tolesLibres: [oreille], souduresLibres: [de] })).get('CORDON-S') ?? [];
  };

  it('ne montrent que la longueur demandée, d’un côté ou des deux', () => {
    expect(avecSoudure({}).map(longueur)).toEqual([100, 100]);
    expect(avecSoudure({ longueur: 300 }).map(longueur)).toEqual([300, 300]);
    expect(avecSoudure({ type: 'angle' }).map(longueur)).toEqual([100]);
    // Dans quelque ordre que les deux pièces aient été écrites.
    expect(avecSoudure({ entre: ['TOLE-A', '3-TG'] }).map(longueur)).toEqual([100, 100]);
  });

  it('se voient à part de ceux du générateur, même entre les deux mêmes pièces', () => {
    const at = piece(M.welds, '2-PG-PLA-SS').at;
    const m = retoucher(D, { souduresLibres: [{ id: 'S', type: 'angle', gorge: 4, longueur: 120, continu: true, entre: ['2-TG', '2-PG-PLA'], at }] });
    const [siens, dEux] = [parSoudure(m).get('CORDON-S') ?? [], parSoudure(m).get('2-PG-PLA-SS') ?? []];
    expect(siens.map((c) => c.soudures)).toEqual([['CORDON-S']]);
    expect(dEux.map((c) => [...c.soudures].sort())).toEqual([['2-PG-PLA-SA', '2-PG-PLA-SI', '2-PG-PLA-SS']]);
    expect(siens.some((c) => passePres(c, at, 10))).toBe(true);
  });
});
