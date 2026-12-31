import { getProfile } from '../catalog/index';
import { contourJarret } from '../geometry/jarret';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../geometry/member';
import { add, cross, normalize, scale, type Vec3 } from '../math/vec3';
import { epaisseurParoi } from './bolts';
import { surLAxe } from './connections/geom';
import type { Haunch, Plate } from './types';

/**
 * LES FACES INFÉRIEURES D'UN PORTIQUE : ce qui coiffe les potelets d'un pignon, et sous quoi
 * leur gousset de tête se soude. La semelle basse des traverses, celle des jarrets, et la tranche
 * basse des platines de faîtage.
 *
 * ⚠ Seules la semelle de la traverse et une platine de faîtage d'aplomb l'étaient. Sous un faîtage
 * dissymétrique, dont les platines penchent, le potelet du sommet n'était attaché à rien ; sous un
 * jarret, il montait dans sa semelle.
 */
export interface SousFace {
  readonly quoi: 'traverse' | 'jarret' | 'faitage';
  /** La pièce dont c'est la face : barre, jarret ou tôle. */
  readonly piece: string;
  /** La traverse qui la porte. */
  readonly traverse: Member;
  /** Ses deux bouts, de gauche à droite du pignon. */
  readonly de: Vec3;
  readonly a: Vec3;
  /** Une platine est-elle soudée à ce bout ? La pointe d'un jarret, elle, meurt sous la traverse. */
  readonly bute: { readonly de: boolean; readonly a: boolean };
  /** Sa largeur en travers du portique, et l'épaisseur du métal qui reçoit un cordon (mm). */
  readonly largeur: number;
  readonly paroi: number;
}

export function sousFaces(members: readonly Member[], haunches: readonly Haunch[], plates: readonly Plate[]): SousFace[] {
  const traverses = members.filter((m) => m.role === 'traverse' && Math.abs(memberFrame(m).ax.y) > 1e-6);
  const semelle = (id: string) => {
    const pr = getProfile(id);
    return { largeur: pr.b, paroi: epaisseurParoi(pr, { through: 'z' }) };
  };
  const faces = [
    ...traverses.map((tr) => {
      const f = memberFrame(tr);
      const q = { y: 0, z: (f.az.z >= 0 ? -1 : 1) * (getProfile(tr.profileId).h / 2) };
      const bout = (c: Member['cutStart']): Vec3 => sectionPointAt(f, tr.start, fibreAbscissa(f, tr.start, c, q), q);
      return { quoi: 'traverse' as const, piece: tr.id, traverse: tr, ...deGaucheADroite(bout(tr.cutStart), bout(tr.cutEnd)), ...semelle(tr.profileId) };
    }),
    ...haunches.flatMap((h) => {
      const traverse = traverses.find((m) => surLAxe(h.root, m, 2) && surLAxe(h.tip, m, 2));
      if (!traverse) return [];
      const c = contourJarret(h);
      return [{ quoi: 'jarret' as const, piece: h.id, traverse, ...deGaucheADroite(c.bas, c.pointe, true), ...semelle(h.profileId) }];
    }),
    ...plates.flatMap((pl) => {
      const traverse = pl.id.endsWith('-PLF') ? traverses.find((m) => m.id === pl.porteur) : undefined;
      if (!traverse) return [];
      const zs = pl.outline.map((q) => q.z);
      const ys = pl.outline.map((q) => q.y);
      const milieu = add(pl.origin, scale(pl.v, pl.v.z >= 0 ? Math.min(...zs) : Math.max(...zs)));
      const demi = scale(normalize(cross(pl.u, pl.v)), pl.thickness / 2);
      return [
        {
          quoi: 'faitage' as const,
          piece: pl.id,
          traverse,
          ...deGaucheADroite(add(milieu, demi), add(milieu, scale(demi, -1))),
          largeur: Math.max(...ys) - Math.min(...ys),
          paroi: pl.thickness,
        },
      ];
    }),
  ];
  return faces.filter((f) => f.a.y - f.de.y > 1e-3);
}

/** Les deux bouts d'une face, rangés ; `libre` dit que le second ne bute sur rien. */
function deGaucheADroite(p: Vec3, q: Vec3, libre = false): Pick<SousFace, 'de' | 'a' | 'bute'> {
  return p.y <= q.y ? { de: p, a: q, bute: { de: true, a: !libre } } : { de: q, a: p, bute: { de: !libre, a: true } };
}

/** Pente d'une face le long du pignon (dz/dy). */
export const penteDe = (f: SousFace): number => (f.a.z - f.de.z) / (f.a.y - f.de.y);

/** Altitude d'une face à l'ordonnée `y`. */
export const altitudeDe = (f: SousFace, y: number): number => f.de.z + penteDe(f) * (y - f.de.y);

/** La face qu'on rencontre la première en montant à l'ordonnée `y`. */
export function premiereFace(faces: readonly SousFace[], y: number): SousFace | null {
  let basse: SousFace | null = null;
  for (const f of faces) {
    if (y < f.de.y || y > f.a.y) continue;
    if (!basse || altitudeDe(f, y) < altitudeDe(basse, y)) basse = f;
  }
  return basse;
}

/** Ce qu'un gousset peut dépasser de la tranche d'une platine sans que son cordon y perde (mm). */
const AFFLEURE = 0.5;
/** De la platine qui termine une semelle au gousset soudé à côté : leurs deux cordons (mm). */
const ENTRE_CORDONS = 10;
/** D'un gousset à la platine de faîtage qui descend à côté de lui : de quoi y passer l'électrode (mm). */
const PLACE_DE_SOUDER = 30;

/**
 * La face sous laquelle se soude un gousset d'épaisseur `t` centré en `y`, s'il y tient tout
 * entier et que ses deux cordons se déposent ; sinon `null`.
 */
export function faceDuGousset(faces: readonly SousFace[], y: number, t: number): SousFace | null {
  const f = premiereFace(faces, y);
  if (!f) return null;
  const [g0, g1] = [y - t / 2, y + t / 2];
  // Tout entier sous elle : ni sur le bord de deux platines, ni à cheval sur la pointe d'un jarret.
  if (premiereFace(faces, g0 + AFFLEURE) !== f || premiereFace(faces, g1 - AFFLEURE) !== f) return null;
  if (f.quoi === 'faitage') return f;
  if (f.bute.de && g0 < f.de.y + ENTRE_CORDONS + t / 2) return null;
  if (f.bute.a && g1 > f.a.y - ENTRE_CORDONS - t / 2) return null;
  const serre = faces.some((x) => x.quoi === 'faitage' && g1 > x.de.y - PLACE_DE_SOUDER && g0 < x.a.y + PLACE_DE_SOUDER);
  return serre ? null : f;
}
