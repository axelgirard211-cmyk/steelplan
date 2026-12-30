import { describe, expect, it } from 'vitest';
import { solveFrame2d } from '../../analysis/frame2d';
import { buildFrameModel, chargerModele } from '../../analysis/frameModel';
import { combinations, intensities } from '../../analysis/loadCases';
import { poidsMort } from '../../analysis/poidsMort';
import { getProfile } from '../../catalog/index';
import { effortsAuxNoeuds } from '../../checks/assemblages/index';
import { modeleDeCharges } from '../../climat/index';
import { contourJarret, jarretCouche } from '../../geometry/jarret';
import { fibreAbscissa, memberFrame, sectionPointAt } from '../../geometry/member';
import { rad2deg } from '../../math/tolerance';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import { leftSlopeRad, rightSlopeRad } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { isValid, validateProject } from '../../model/validate';
import { buildProject } from '../buildProject';
import { tronconsBoulonnes } from '../connections/raccords';
import type { Plate, StructuralModel } from '../types';

/**
 * FAÎTAGE D'UN TOIT À DEUX PENTES INÉGALES.
 *
 * ⚠ Les deux platines sont dans le plan bissecteur des versants : elles penchent. Le jarret de
 * faîtage gardait pourtant sa racine d'aplomb : sous un toit à 10 et 60 %, il s'arrêtait d'un côté
 * à neuf centimètres de sa platine, et traversait les deux de l'autre. Et la platine se réglait sur
 * la pente la plus raide, quand les deux traverses la rencontrent sous la moyenne des deux angles.
 */
const toit = (slope: number, slopeRight: number, jarret = true): ProjectParams => ({
  ...D,
  grid: { ...D.grid, nBays: 1, asymmetric: slope !== slopeRight, slope, slopeRight },
  frame: { ...D.frame, ridgeHaunch: { ...D.frame.ridgeHaunch, enabled: jarret } },
});

const CAS: readonly { readonly nom: string; readonly p: ProjectParams }[] = [
  { nom: '10 et 10 %', p: toit(10, 10) },
  { nom: '5 et 20 %', p: toit(5, 20) },
  { nom: '60 et 10 %', p: toit(60, 10) },
  { nom: '20 et 60 %, sans jarret', p: toit(20, 60, false) },
];

/** Repère d'une platine : sa normale, et le haut de sa tôle. */
const repere = (pl: Plate): { readonly n: Vec3; readonly haut: Vec3 } => ({ n: normalize(cross(pl.u, pl.v)), haut: pl.v.z >= 0 ? pl.v : scale(pl.v, -1) });
const platine = (m: StructuralModel, cote: 'G' | 'D'): Plate => m.plates.find((x) => x.id === `0-T${cote}-PLF`)!;

describe.each(CAS)('faîtage d’un toit à $nom', ({ p }) => {
  const m = buildProject(p);

  it('le projet est de ceux que la saisie accepte', () => expect(isValid(validateProject(p))).toBe(true));

  it('la racine de chaque jarret s’applique sur sa platine, de haut en bas', () => {
    const jarrets = m.haunches.filter((h) => /^0-JF[GD]$/.test(h.id));
    expect(jarrets).toHaveLength(p.frame.ridgeHaunch.enabled ? 2 : 0);
    for (const h of jarrets) {
      const pl = platine(m, h.id.endsWith('G') ? 'G' : 'D');
      const { haut, bas } = contourJarret(h);
      const versLaTraverse = Math.sign(dot(sub(h.tip, pl.origin), repere(pl).n));
      for (const [quoi, q] of [['haut', haut], ['bas', bas]] as const) {
        expect(dot(sub(q, pl.origin), repere(pl).n) * versLaTraverse, `${h.id}, ${quoi} de la racine`).toBeCloseTo(pl.thickness / 2, 3);
      }
    }
  });

  it('chaque platine affleure le dessus de sa traverse, et déborde en bas de ce qu’on a demandé', () => {
    for (const cote of ['G', 'D'] as const) {
      const pl = platine(m, cote);
      const { haut } = repere(pl);
      const tr = m.members.find((x) => x.id === `0-T${cote}`)!;
      const f = memberFrame(tr);
      const cut = cote === 'G' ? tr.cutEnd : tr.cutStart;
      const h = getProfile(tr.profileId).h;
      const fibres = [-h / 2, h / 2].map((z) => sectionPointAt(f, tr.start, fibreAbscissa(f, tr.start, cut, { y: 0, z }), { y: 0, z }));
      const jarret = m.haunches.find((x) => x.id === `0-JF${cote}`);
      const cotes = [...fibres, ...(jarret ? [contourJarret(jarret).bas] : [])].map((q) => dot(sub(q, pl.origin), haut));
      const zs = pl.outline.map((q) => dot(scale(pl.v, q.z), haut));
      const dessus = Math.max(...cotes) - Math.max(...zs);
      const dessous = Math.min(...cotes) - Math.min(...zs);
      expect(dessus, `${cote}, dessus`).toBeGreaterThanOrEqual(-1e-6);
      expect(dessus, `${cote}, dessus`).toBeLessThan(1);
      expect(dessous, `${cote}, dessous`).toBeGreaterThanOrEqual(p.connections.ridge.overhang - 1e-6);
      expect(dessous, `${cote}, dessous`).toBeLessThan(p.connections.ridge.overhang + 1);
    }
  });

  it('platines et jarrets sont ceux d’un toit à deux versants égaux, sous la moyenne des deux angles', () => {
    const moyenne = rad2deg((leftSlopeRad(p.grid) + rightSlopeRad(p.grid)) / 2);
    const egal = buildProject({ ...p, grid: { ...p.grid, asymmetric: false, slopeUnit: 'degres', slope: moyenne } });
    for (const cote of ['G', 'D'] as const) {
      const [a, b] = [platine(m, cote), platine(egal, cote)];
      for (const [i, q] of a.outline.entries()) {
        expect(q.y).toBeCloseTo(b.outline[i]!.y, 6);
        expect(q.z).toBeCloseTo(b.outline[i]!.z, 6);
      }
      expect(a.holes.length).toBe(b.holes.length);
      for (const [i, t] of a.holes.entries()) expect(t.at.z, `boulon ${i}`).toBeCloseTo(b.holes[i]!.at.z, 6);
      const [x, y] = [m, egal].map((modele) => modele.haunches.find((h) => h.id === `0-JF${cote}`));
      if (x && y) for (const cle of ['semelle', 'avance', 'hauteur'] as const) expect(jarretCouche(x)[cle], cle).toBeCloseTo(jarretCouche(y)[cle], 3);
    }
  });

  it('l’effort se lit d’équerre à la platine, le même depuis chaque traverse', () => {
    // ⚠ Il l'était d'aplomb : sur une platine penchée, une part du tranchant passait en traction, ou l'inverse.
    const angle = (leftSlopeRad(p.grid) + rightSlopeRad(p.grid)) / 2;
    const charges = modeleDeCharges(p);
    const q = intensities(charges, poidsMort(p, m));
    const fm = buildFrameModel(p, m);
    for (const comb of combinations(charges).filter((c) => c.kind === 'ELU')) {
      const res = solveFrame2d(chargerModele(fm, p, q, comb));
      const lu = effortsAuxNoeuds(fm, res, comb, { amplification: 1, portique: '', boulonnes: tronconsBoulonnes(m.plates) }).faitage!;
      const sommet = Math.max(...fm.nodes.map((x) => x.z));
      const abouts = fm.segments.flatMap((s, i) => {
        const f = res.endForces[i]!;
        if (s.role !== 'traverse') return [];
        if (Math.abs(fm.nodes[s.a]!.z - sommet) < 1) return [{ n: f.N1, v: f.V1 }];
        return Math.abs(fm.nodes[s.b]!.z - sommet) < 1 ? [{ n: f.N2, v: f.V2 }] : [];
      });
      expect(abouts).toHaveLength(2);
      for (const { n, v } of abouts) {
        const lues = [1, -1].map((sens) => ({
          n: n * Math.cos(angle) + sens * v * Math.sin(angle),
          v: Math.abs(v * Math.cos(angle) - sens * n * Math.sin(angle)),
        }));
        const ecart = Math.min(...lues.map((x) => Math.hypot(x.n - lu.n, x.v - lu.v)));
        expect(ecart, comb.label).toBeLessThan(1);
      }
    }
  });
});

it('le repère d’essai est direct : une platine d’aplomb a son haut vers le ciel', () => {
  const { haut, n } = repere(platine(buildProject(toit(10, 10)), 'G'));
  expect(add(haut, scale(n, 0)).z).toBeCloseTo(1, 9);
});
