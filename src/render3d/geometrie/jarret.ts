import { contourJarret } from '../../core/build/jarret';
import type { Haunch } from '../../core/build/types';
import { getProfile } from '../../core/catalog/index';
import type { Pt2 } from '../../core/geometry/section';
import { cross, dot, length, normalize, sub } from '../../core/math/vec3';
import { mm, type Forme, type Pose } from './forme';
import { taillerPrisme, type Bout } from './prisme';
import { cycleDe, nuancer, ouvrir, type Region } from './region';
import { Tailleur } from './solide';

/**
 * JARRET — une section en T filée le long de sa semelle, coupée d'aplomb contre
 * la platine et en sifflet sous la traverse.
 *
 * C'est ainsi qu'il se fabrique : un tronçon du profil de la traverse, refendu en
 * biais. Le T garde ses congés d'âme, et les deux coupes sont planes d'un bord à
 * l'autre de la semelle.
 *
 * ⚠ La semelle est DANS la hauteur du renfort, comme sur les plans, dans la masse
 * et dans l'implantation des boulons de platine. La vue la posait en dessous : le
 * jarret y descendait 13 mm plus bas que sur le détail.
 */

/** Facettes par quart de congé. */
const SEG = 5;

export interface Jarret {
  readonly pose: Pose;
  /** Section en T, semelle en bas, z compté depuis sa sous-face. */
  readonly section: Region;
  readonly debut: Bout;
  readonly fin: Bout;
  /** Hauteur du T au-dessus de la sous-face, à la racine haute. */
  readonly hauteur: number;
  readonly cle: string;
}

/** Repère, section et coupes d'un jarret — `null` s'il n'est pas taillé dans un I. */
export function lireJarret(h: Haunch): Jarret | null {
  const profil = getProfile(h.profileId);
  if (profil.shape !== 'I') return null;
  const c = contourJarret(h);
  const x = normalize(sub(c.pointe, c.bas));
  const vers = sub(c.haut, c.bas);
  const y = normalize(cross(vers, x));
  const pose: Pose = { x, y, z: cross(x, y), o: c.bas };
  const hauteur = dot(vers, pose.z);
  const pied = dot(vers, x);
  const long = length(sub(c.pointe, c.bas));

  const { b, tw, tf } = profil;
  const r = Math.max(0, Math.min(profil.r, (hauteur - tf) / 2, (b - tw) / 2));
  const conge = (cote: 1 | -1): Pt2[] =>
    Array.from({ length: SEG + 1 }, (_, k) => {
      const a = (Math.PI / 2) * (k / SEG);
      // Du plat de la semelle vers l'âme : l'arc est centré hors du métal.
      return { y: cote * (tw / 2 + r - r * Math.sin(a)), z: tf + r - r * Math.cos(a) };
    });
  const contour: Pt2[] = [
    { y: -b / 2, z: 0 },
    { y: b / 2, z: 0 },
    { y: b / 2, z: tf },
    ...conge(1),
    { y: tw / 2, z: hauteur },
    { y: -tw / 2, z: hauteur },
    ...conge(-1).reverse(),
    { y: -b / 2, z: tf },
  ];
  return {
    pose,
    section: { exterieur: cycleDe(contour), vides: [] },
    // Les deux coupes passent par la racine haute : elles s'y rejoignent.
    debut: { x: 0, py: 0, pz: pied / hauteur },
    fin: { x: long, py: 0, pz: (pied - long) / hauteur },
    hauteur,
    cle: [h.profileId, mm(hauteur), mm(pied), mm(long)].join('|'),
  };
}

export function formeDeJarret(h: Haunch): Forme | null {
  const j = lireJarret(h);
  if (!j) return null;
  return {
    cle: `j|${j.cle}`,
    pose: j.pose,
    tailler: () => {
      const t = new Tailleur();
      taillerPrisme(t, nuancer(ouvrir(j.section), () => []), j.debut, j.fin);
      return t.solide();
    },
  };
}
