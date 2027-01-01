import { getProfile } from '../catalog/index';
import { contourJarret } from '../geometry/jarret';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../geometry/member';
import { add, cross, dot, EY, EZ, normalize, scale, sub, v3, type Vec3 } from '../math/vec3';
import { epaisseurParoi } from './bolts';
import { jarretsParTraverse } from './connections/liaisons';
import type { Haunch, Plate } from './types';

/**
 * LES FACES INFÉRIEURES D'UN PORTIQUE : ce qui coiffe les potelets d'un pignon, et sous quoi
 * leur gousset de tête se soude. La semelle basse des traverses, celle des jarrets, et la tranche
 * basse des platines de faîtage.
 *
 * ⚠ Seules la semelle de la traverse et une platine de faîtage d'aplomb l'étaient. Sous un faîtage
 * dissymétrique, dont les platines penchent, le potelet du sommet n'était attaché à rien ; sous un
 * jarret, il montait dans sa semelle.
 *
 * Tout s'y compte dans le repère du PIGNON : `y` le long de lui, `x` en travers, `z` l'altitude.
 * C'est celui du projet, sauf quand la main a tourné le portique ou le bâtiment.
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

/** Un pignon : l'horizontale de son plan (unitaire), et ses traverses. */
export interface Pignon {
  readonly axe: Vec3;
  readonly traverses: readonly Member[];
}

/** Un point du bâtiment, dans le repère d'un pignon d'axe `axe`. */
export const dansLePignon = (q: Vec3, axe: Vec3): Vec3 => v3(dot(q, cross(axe, EZ)), dot(q, axe), q.z);

/** Au-delà, une traverse n'est plus celle du pignon (mm) : la demi-semelle du plus large des poteaux. */
const DEPORT_MAXI = 160;

/** L'horizontale du plan d'une traverse, dans le même sens d'une traverse à l'autre et d'un pignon à l'autre ; `null` si elle est debout. */
export function axeDuPignon(traverse: Member): Vec3 | null {
  const { ax } = memberFrame(traverse);
  const l = Math.hypot(ax.x, ax.y);
  if (l < 1e-6) return null;
  const sens = ax.y > 1e-9 || (ax.y > -1e-9 && ax.x > 0) ? 1 / l : -1 / l;
  return v3(sens * ax.x, sens * ax.y, 0);
}

/** Le portique qui passe au-dessus d'un potelet, dont l'axe peut s'écarter du sien pour tenir ses lisses. */
export function pignonAuDessus(potelet: Member, members: readonly Member[]): Pignon | null {
  const traverses: Member[] = [];
  let axe: Vec3 | null = null;
  for (const m of members) {
    const ici = m.role === 'traverse' ? axeDuPignon(m) : null;
    if (!ici || Math.abs(dansLePignon(sub(potelet.end, m.start), ici).x) > DEPORT_MAXI) continue;
    if (axe && Math.abs(dot(axe, ici)) < 0.999) continue;
    axe ??= ici;
    traverses.push(m);
  }
  return axe && { axe, traverses };
}

export function sousFaces(members: readonly Member[], haunches: readonly Haunch[], plates: readonly Plate[], axe: Vec3 = EY): SousFace[] {
  const traverses = members.filter((m) => m.role === 'traverse' && Math.abs(dot(memberFrame(m).ax, axe)) > 1e-6);
  const rangees = (p: Vec3, q: Vec3, libre = false): Pick<SousFace, 'de' | 'a' | 'bute'> => deGaucheADroite(dansLePignon(p, axe), dansLePignon(q, axe), libre);
  const semelle = (id: string) => {
    const pr = getProfile(id);
    return { largeur: pr.b, paroi: epaisseurParoi(pr, { through: 'z' }) };
  };
  const faces = [
    ...traverses.map((tr) => {
      const f = memberFrame(tr);
      const q = { y: 0, z: (f.az.z >= 0 ? -1 : 1) * (getProfile(tr.profileId).h / 2) };
      const bout = (c: Member['cutStart']): Vec3 => sectionPointAt(f, tr.start, fibreAbscissa(f, tr.start, c, q), q);
      return { quoi: 'traverse' as const, piece: tr.id, traverse: tr, ...rangees(bout(tr.cutStart), bout(tr.cutEnd)), ...semelle(tr.profileId) };
    }),
    // ⚠ Y compris le jarret à cheval sur un joint de traverse : le potelet s'arrêtait dessous, sans gousset.
    ...[...jarretsParTraverse(haunches, traverses)].flatMap(([id, l]) => {
      const traverse = traverses.find((m) => m.id === id) as Member;
      return l.map((h) => {
        const c = contourJarret(h);
        return { quoi: 'jarret' as const, piece: h.id, traverse, ...rangees(c.bas, c.pointe, true), ...semelle(h.profileId) };
      });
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
          ...rangees(add(milieu, demi), add(milieu, scale(demi, -1))),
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

/** Deux faces plus proches que cela sont à la même hauteur : le calcul ne les départage pas (mm). */
const A_HAUTEUR = 1e-3;

/** La face qu'on rencontre la première en montant à l'ordonnée `y`. À la même hauteur, sous deux portiques qui se touchent, celle du premier. */
export function premiereFace(faces: readonly SousFace[], y: number): SousFace | null {
  let basse: SousFace | null = null;
  for (const f of faces) {
    if (y < f.de.y || y > f.a.y) continue;
    if (!basse || altitudeDe(f, y) < altitudeDe(basse, y) - A_HAUTEUR) basse = f;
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
