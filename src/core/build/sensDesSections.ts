import type { Profile } from '../catalog/types';
import type { MemberRole } from '../geometry/member';
import { sectionOutline } from '../geometry/section';

/**
 * DE QUEL CÔTÉ SE TOURNE UNE SECTION QUI N'EST PAS SYMÉTRIQUE.
 *
 * ⚠ L'arbalétrier d'une ferme en cornières était posé comme son entrait, talon en bas. Les
 * échantignolles se soudaient sur la tranche de deux ailes dressées, douze millimètres chacune.
 * Talon en haut, l'aile couchée porte les pannes, et l'aile dressée descend le long du gousset,
 * vers les barres de treillis qui s'y boulonnent.
 */

/** Sens de l'axe z d'une section : +1 vers le ciel, −1 vers le sol. */
export function sensDeLaSection(role: MemberRole, profil: Profile): 1 | -1 {
  return role === 'membrure-sup' && profil.shape === 'L' ? -1 : 1;
}

/**
 * Distance de l'axe d'une pièce à sa face haute (mm).
 *
 * ⚠ Ce n'est la demi-hauteur que pour une section symétrique : l'axe d'une cornière passe près
 * de son talon, à 34 mm du dos d'une L 120. Calées sur la demi-hauteur, les pannes flottaient ou
 * s'enfonçaient de 26 mm, sur toutes les fermes.
 */
export function hauteurDuDessus(role: MemberRole, profil: Profile): number {
  const sens = sensDeLaSection(role, profil);
  return Math.max(...sectionOutline(profil, 1).outer.map((q) => sens * q.z));
}
