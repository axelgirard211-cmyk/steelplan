import { getProfile } from '../catalog/index';
import type { Profile } from '../catalog/types';
import { entraxeDesBoulons, holeDiameter, minEdgeDistance, rayonDeRondelle, type BoltSpec } from './connections';
import type { ProjectParams } from './project';
import { ailesBoulonnees, auMillimetre, boulonDeChaqueCote, TOLERANCE } from './trusquinage';

/**
 * L'ATTACHE D'UNE PANNE : les deux boulons qui tiennent chacun de ses bouts sur son
 * échantignolle, et la cornière qu'il faut pour les recevoir.
 *
 * Une seule écriture : le perçage de la panne et celui de la cornière, la place de celle-ci, sa
 * longueur, et l'avertissement quand l'une des deux est trop étroite.
 *
 * ⚠⚠ Les boulons se posaient à ±20 mm du centre de gravité, quel que soit le profil. Sur un
 * IPE, leur rondelle montait sur le congé : de 3,5 mm pour un IPE 160, de 10 pour un IPE 240.
 * Sur un U, l'un des deux tombait dans l'âme, ou à côté d'elle, dans le vide.
 */
export interface AttacheDePanne {
  /**
   * Dessous de la panne, depuis son CENTRE DE GRAVITÉ (mm) : −h/2 sur un I ou un U, mais −cz sur
   * un Z ou un C, dont les ailes inégales décalent le centre de gravité.
   */
  readonly z: number;
  /** Files de boulons en travers de la panne, dans le repère de sa section (mm) : deux, ou une seule si la semelle n'en loge pas deux. */
  readonly ys: readonly number[];
  /** Rangs de boulons, depuis le bout de la panne (mm) : un seul, ou deux quand il n'y a qu'une file. */
  readonly rangs: readonly number[];
  /** Milieu des files, depuis le talon de la cornière (mm). */
  readonly duTalon: number;
  /** Ce qu'il faut de cornière aux boulons des deux pannes qui s'y rencontrent (mm). */
  readonly longueur: number;
  /** Les rondelles s'assoient à plat et les trous gardent leur pince, dans la semelle de la panne. */
  readonly dansLaPanne: boolean;
  /** Et dans l'aile couchée de la cornière. */
  readonly dansLaCorniere: boolean;
}

export function attacheDePanne(panne: Profile, corniere: Profile | undefined, bolt: BoltSpec): AttacheDePanne {
  const pince = minEdgeDistance(bolt);
  // Le plat de l'aile couchée, compté du talon : après le congé, rondelle comprise, et avant la pince.
  const [debut, fin] = corniere?.shape === 'L' ? [corniere.t + corniere.r + rayonDeRondelle(bolt), corniere.a2 - pince] : [0, 1000];
  const { ys, loge } = filesDansLaSemelle(panne, bolt, (fin - debut) / 2);
  const [gauche = 0, droite = gauche] = ys;
  const demi = (droite - gauche) / 2;
  // ⚠ À deux trous du bout : plus près, le boulon déchirerait la semelle.
  const premier = 2 * holeDiameter(bolt);
  const rangs = ys.length === 0 ? [] : ys.length === 1 ? [premier, premier + entraxeDesBoulons(bolt)] : [premier];
  return {
    z: ailesBoulonnees(panne, bolt)[1]?.z ?? -panne.h / 2,
    ys,
    rangs,
    duTalon: auMillimetre((debut + fin) / 2, debut + demi, fin - demi),
    longueur: Math.ceil((2 * (Math.max(0, ...rangs) + pince)) / 10) * 10,
    dansLaPanne: loge,
    dansLaCorniere: demi <= (fin - debut) / 2 + TOLERANCE,
  };
}

/**
 * Files de boulons dans la semelle basse, tant que la cornière ne laisse pas moins de `place` de
 * part et d'autre de leur milieu.
 *
 * Un I se tient des deux côtés de son âme. L'aile d'un C ou d'un Z en prend deux côte à côte si
 * elle est assez large ; sinon, comme celle d'un U, une seule, et les deux boulons se suivent.
 */
function filesDansLaSemelle(panne: Profile, bolt: BoltSpec, place: number): { ys: readonly number[]; loge: boolean } {
  if (panne.shape === 'I') {
    const { y, loge } = boulonDeChaqueCote(panne, bolt, place);
    return { ys: [-y, y], loge };
  }
  const aile = ailesBoulonnees(panne, bolt)[1];
  const milieu = aile?.ys[0];
  if (!aile || milieu === undefined) return { ys: [], loge: false };
  if (panne.shape === 'C' || panne.shape === 'Z') {
    const demi = entraxeDesBoulons(bolt) / 2;
    const u = milieu + panne.cy;
    // Entre les deux plis de la tôle, celui de l'âme et celui de la lèvre.
    const plat = Math.min(u, panne.aile - u) - panne.t - panne.r - rayonDeRondelle(bolt);
    if (demi <= Math.min(plat, place)) return { ys: [milieu - demi, milieu + demi], loge: true };
  }
  return { ys: [milieu], loge: aile.loge };
}

/** L'attache des pannes de ce projet. */
export function attacheDesPannes(p: ProjectParams): AttacheDePanne {
  const { purlinCleat, secondaryBolt } = p.connections;
  return attacheDePanne(getProfile(p.secondary.purlins.profile), purlinCleat.enabled ? getProfile(purlinCleat.profile) : undefined, secondaryBolt);
}

/** Longueur des échantignolles : celle demandée, ou ce qu'il faut à leurs boulons (mm). */
export function longueurDEchantignolle(p: ProjectParams): number {
  return Math.max(p.connections.purlinCleat.length, attacheDesPannes(p).longueur);
}
