import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { contourDeTrou } from '../../geometry/holes';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, cross, dot, scale, sub, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { buildProject } from '../buildProject';
import { contourJarret } from '../jarret';
import { assignAssemblyMarks } from '../marks';
import type { StructuralModel } from '../types';

/**
 * LE REPÈRE DIT LA PIÈCE, NI PLUS NI MOINS.
 *
 * Deux pièces du même repère sortent du même plan : on doit pouvoir poser l'une
 * sur l'autre, en la retournant s'il le faut, et que tout tombe en face. Deux
 * pièces de repères différents ne le peuvent pas — sinon l'atelier fabrique deux
 * fois la même sous deux noms.
 *
 * ⚠ Rien ici ne relit les signatures du repérage : on prend les points de la
 * pièce DANS L'ESPACE — les sommets de ses abouts, ses trous, ses tôles — et l'on
 * essaie les gestes un à un. C'est ce que ferait un compagnon avec les deux
 * pièces sur l'établi.
 */

interface Point {
  readonly nom: string;
  readonly q: readonly [number, number, number];
}

/** Repère DIRECT de la barre, quel que soit celui du modèle, et son milieu. */
function versEtabli(m: Member): (q: Vec3) => [number, number, number] {
  const f = memberFrame(m);
  const ay = cross(f.az, f.ax);
  const contour = sectionOutline(getProfile(m.profileId), 1).outer;
  const s0 = Math.min(...contour.map((q) => fibreAbscissa(f, m.start, m.cutStart, q)));
  const s1 = Math.max(...contour.map((q) => fibreAbscissa(f, m.start, m.cutEnd, q)));
  return (q) => {
    const d = sub(q, m.start);
    return [dot(d, f.ax) - (s0 + s1) / 2, dot(d, ay), dot(d, f.az)];
  };
}

/** Points d'une barre nue dans l'espace : sommets des deux abouts, trous et leur sens, grugeages. */
function pointsDeBarre(m: Member, nom: string): { nom: string; q: Vec3 }[] {
  const f = memberFrame(m);
  const contour = sectionOutline(getProfile(m.profileId), 1).outer;
  const out = contour.flatMap((q) =>
    [m.cutStart, m.cutEnd].map((c) => ({ nom, q: sectionPointAt(f, m.start, fibreAbscissa(f, m.start, c, q), q) })),
  );
  for (const h of m.holes) {
    const q = sectionPointAt(f, m.start, h.s, h.at);
    const n = h.through === 'y' ? f.ay : f.az;
    // Deux points sur l'axe du foret : le trou a une place ET une direction.
    out.push({ nom: `${nom} Ø${h.d}`, q: add(q, scale(n, 5)) }, { nom: `${nom} Ø${h.d}`, q: add(q, scale(n, -5)) });
  }
  return out;
}

function pointsDePiece(m: Member, model?: StructuralModel): Point[] {
  const etabli = versEtabli(m);
  const out = pointsDeBarre(m, 'barre');
  if (model) {
    for (const pl of model.plates.filter((x) => x.porteur === m.id)) {
      const P = (q: { y: number; z: number }): Vec3 => add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z)));
      for (const q of pl.outline) out.push({ nom: `tôle ${pl.thickness} ${pl.grade}`, q: P(q) });
      for (const h of pl.holes) for (const q of contourDeTrou(h, 4)) out.push({ nom: `trou de tôle ${h.d}`, q: P(q) });
    }
    for (const h of model.haunches.filter((x) => x.porteur === m.id)) {
      const k = contourJarret(h);
      for (const q of [k.haut, k.bas, k.pointe]) out.push({ nom: `jarret ${h.profileId}`, q });
    }
    for (const x of model.members.filter((y) => y.porteur === m.id)) out.push(...pointsDeBarre(x, x.profileId));
  }
  return out.map(({ nom, q }) => ({ nom, q: etabli(q) }));
}

/** Les huit gestes qui gardent l'axe de la barre sur lui-même. */
const GESTES = ([1, -1] as const).flatMap((ky) =>
  ([1, -1] as const).flatMap((kz) =>
    [false, true].map((echange) => ({ sens: ky * kz * (echange ? -1 : 1), ky, kz, echange })),
  ),
);

function superposables(a: readonly Point[], b: readonly Point[], tolerance: number): boolean {
  if (a.length !== b.length) return false;
  return GESTES.some((g) =>
    a.every(({ nom, q: [s, y, z] }) => {
      const [i, j, k] = [g.sens * s, g.ky * (g.echange ? z : y), g.kz * (g.echange ? y : z)];
      return b.some((p) => p.nom === nom && Math.hypot(p.q[0] - i, p.q[1] - j, p.q[2] - k) <= tolerance);
    }),
  );
}

const perce: ProjectParams = {
  ...DEFAULT_PROJECT,
  ouvertures: {
    enabled: true,
    profile: 'UPE 160',
    grade: 'S235',
    items: [
      { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 },
      { id: 'P2', face: 'pignon-est', type: 'porte', position: 6500, largeur: 1000, hauteur: 2200, allege: 0 },
    ],
  },
};
const CAS: [string, StructuralModel][] = [
  ...TEMPLATES.map((t): [string, StructuralModel] => [t.id, buildProject(t.build())]),
  ['percé', buildProject(perce)],
];

const parCle = (l: readonly Member[], cle: (m: Member) => string): Map<string, Member[]> => {
  const out = new Map<string, Member[]>();
  for (const m of l) (out.get(cle(m)) ?? out.set(cle(m), []).get(cle(m))!).push(m);
  return out;
};

describe('repère de débit', () => {
  for (const [nom, model] of CAS) {
    const reperes = parCle(model.members, (m) => m.mark);

    it(`${nom} : les pièces d’un même repère se superposent`, () => {
      for (const [mark, [modele, ...autres]] of reperes) {
        const a = pointsDePiece(modele as Member);
        for (const m of autres) {
          expect(superposables(a, pointsDePiece(m), 1.2), `${mark} : ${modele!.id} et ${m.id}`).toBe(true);
        }
      }
    });

    it(`${nom} : deux repères sont deux pièces différentes`, () => {
      const types = [...reperes.values()].map((l) => ({ m: l[0] as Member, points: pointsDePiece(l[0] as Member) }));
      for (const [i, a] of types.entries()) {
        for (const b of types.slice(i + 1)) {
          if (a.m.role !== b.m.role || a.m.profileId !== b.m.profileId || a.m.grade !== b.m.grade) continue;
          expect(superposables(a.points, b.points, 0.01), `${a.m.mark} = ${b.m.mark}`).toBe(false);
        }
      }
    });
  }
});

describe('repère d’assemblage', () => {
  for (const [nom, model] of CAS) {
    const principales = model.members.filter((m) => m.porteur === null);
    const reperes = parCle(principales, (m) => m.assemblage);

    it(`${nom} : les pièces finies d’un même repère se superposent, tôles et pièces soudées comprises`, () => {
      for (const [mark, [modele, ...autres]] of reperes) {
        const a = pointsDePiece(modele as Member, model);
        for (const m of autres) {
          expect(superposables(a, pointsDePiece(m, model), 1.2), `${mark} : ${modele!.id} et ${m.id}`).toBe(true);
        }
      }
    });

    it(`${nom} : deux repères sont deux pièces finies différentes`, () => {
      const types = [...reperes.values()].map((l) => ({ m: l[0] as Member, points: pointsDePiece(l[0] as Member, model) }));
      for (const [i, a] of types.entries()) {
        for (const b of types.slice(i + 1)) {
          if (a.m.role !== b.m.role || a.m.profileId !== b.m.profileId || a.m.grade !== b.m.grade) continue;
          expect(superposables(a.points, b.points, 0.01), `${a.m.assemblage} = ${b.m.assemblage}`).toBe(false);
        }
      }
    });
  }
});

describe('lettres de variante', () => {
  it('passe de Z à AA : la 27ᵉ variante d’une même barre n’est pas marquée « [ »', () => {
    // Un long bâtiment percé ou retouché à la main y arrive : chaque potelet porte ses équerres ailleurs.
    const model = buildProject(DEFAULT_PROJECT);
    const po = model.members.find((m) => m.role === 'poteau')!;
    const tole = model.plates.find((pl) => pl.porteur === po.id)!;
    const copies = Array.from({ length: 60 }, (_, i) => ({ ...po, id: `P${i}` }));
    const toles = copies.map((m, i) => ({ ...tole, id: `T${i}`, porteur: m.id, origin: add(tole.origin, { x: 0, y: 0, z: 10 * i }) }));
    const lettres = assignAssemblyMarks(copies, toles, []).map((m) => m.assemblage.slice(po.mark.length));
    expect(new Set(lettres).size).toBe(60);
    expect([lettres[0], lettres[25], lettres[26], lettres[27], lettres[52]]).toEqual(['A', 'Z', 'AA', 'AB', 'BA']);
  });
});
