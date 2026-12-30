import type { IProfile, Profile } from '../catalog/types';
import { holeDiameter, minEdgeDistance, rayonDeRondelle, type BoltSpec } from './connections';

/**
 * TRUSQUINAGE des pièces de façade : où passent les boulons dans l'aile d'une
 * lisse, d'un linteau ou d'une traverse basse qui se plaque sur son appui.
 *
 * ⚠⚠ Seul le U était prévu. Une lisse en Z, en C ou en IPE, que la saisie propose
 * et que le dimensionnement choisit, partait SANS UN TROU : ni attache, ni
 * boulons à la nomenclature, ni perçage du poteau, et rien ne le signalait.
 */
export interface AileBoulonnee {
  /** Cote de sa face extérieure, dans le repère de la section (mm). */
  readonly z: number;
  /** Files de boulons (mm) : une seule, ou une de chaque côté de l'âme d'un I. */
  readonly ys: readonly number[];
  /** La rondelle s'assoit sur le plat et le trou garde sa pince au bord de l'aile. */
  readonly loge: boolean;
}

/**
 * Jeu laissé entre la rondelle et le congé quand la largeur le permet (mm). C'est
 * lui qui retrouve les entraxes du catalogue ArcelorMittal : 60 mm sur un IPE 220
 * et 66 sur un IPE 240 pour des M12, 72 sur un IPE 270 pour des M16.
 */
const JEU_AU_CONGE = 3;

/** On ne reproche pas à une aile le demi-millimètre qui manque : l'IPE 140 en M12 est à 0,45 de sa pince (mm). */
export const TOLERANCE = 0.5;

/**
 * Cote entière la plus proche de celle voulue, entre l'assise de la rondelle et la
 * pince du bord ; au milieu des deux quand l'une passe avant l'autre.
 */
export function auMillimetre(voulue: number, assise: number, limite: number): number {
  const [mini, maxi] = [Math.ceil(assise), Math.floor(limite)];
  return mini <= maxi ? Math.min(maxi, Math.max(mini, Math.round(voulue))) : Math.round((assise + limite) / 2);
}

/**
 * Un boulon de chaque côté de l'âme d'un I : sa distance à l'axe (mm). `place` : ce que la pièce
 * d'en face laisse au plus.
 */
export function boulonDeChaqueCote(pr: IProfile, bolt: BoltSpec, place = Infinity): { readonly y: number; readonly loge: boolean } {
  const assise = pr.tw / 2 + pr.r + rayonDeRondelle(bolt);
  const limite = pr.b / 2 - minEdgeDistance(bolt);
  return { y: auMillimetre(assise + JEU_AU_CONGE, assise, Math.min(limite, place)), loge: assise <= limite + TOLERANCE };
}

/** Les deux ailes d'un profil de façade, celle des z positifs d'abord ; aucune pour un tube ou une cornière. */
export function ailesBoulonnees(pr: Profile, bolt: BoltSpec): readonly AileBoulonnee[] {
  const pince = minEdgeDistance(bolt);
  switch (pr.shape) {
    case 'I': {
      const { y, loge } = boulonDeChaqueCote(pr, bolt);
      return [{ z: pr.h / 2, ys: [y, -y], loge }, { z: -pr.h / 2, ys: [y, -y], loge }];
    }
    case 'U': {
      // Au milieu de l'aile, ou plus loin de l'âme si le congé n'y laisse pas asseoir la rondelle.
      const assise = pr.tw + pr.r + rayonDeRondelle(bolt);
      const loge = pr.b - Math.max(pr.b / 2, assise) >= pince;
      const ys = [auMillimetre(pr.b / 2, assise, pr.b - pince) - pr.cy];
      return [{ z: pr.h / 2, ys, loge }, { z: -pr.h / 2, ys, loge }];
    }
    case 'C':
    case 'Z': {
      // Au milieu du plat, entre l'âme et le bord tombé. La cote se compte du centre
      // de gravité, et l'aile haute d'un Z part à l'opposé de la basse.
      const haute = Math.round(pr.shape === 'C' ? (pr.t + pr.aile2) / 2 : (pr.t - pr.aile2) / 2);
      const loge = Math.min(pr.aile, pr.aile2) / 2 - pr.t - pr.r >= rayonDeRondelle(bolt);
      return [
        { z: pr.h - pr.cz, ys: [haute - pr.cy], loge },
        { z: -pr.cz, ys: [Math.round((pr.t + pr.aile) / 2) - pr.cy], loge },
      ];
    }
    default:
      return [];
  }
}

/**
 * Premier boulon d'une lisse sur le poteau ou le potelet où elle s'arrête, depuis l'axe de
 * celui-ci (mm). Elle n'en prend que la demi-semelle : la lisse voisine s'appuie sur l'autre.
 *
 * ⚠ À deux trous de son bout, la tête du boulon tombait dans le congé de l'âme — 4,3 + 21 mm sur
 * un IPE 400 —, ni posable ni serrable : il s'écarte de l'âme du congé, du rayon de l'écrou et
 * d'un jeu. ⚠ Et sans regarder la rive, un M16 passait à 5 mm de celle d'un IPE 160.
 */
export function boulonAuPoteau(appui: Profile, bolt: BoltSpec): { readonly x: number; readonly loge: boolean } {
  const ame = appui.shape === 'I' || appui.shape === 'U' ? appui.tw / 2 + appui.r : 0;
  // Demi-diagonale d'un écrou hexagonal : 0,87 fois le diamètre nominal.
  const assise = ame + 0.87 * bolt.d + 2;
  const limite = appui.b / 2 - minEdgeDistance(bolt);
  return { x: auMillimetre(2 * holeDiameter(bolt), assise, limite), loge: assise <= limite + TOLERANCE };
}

/** D'où l'atelier trace les positions en travers d'une barre, dans le repère de sa section. */
export interface LigneDeTrace {
  readonly y: number;
  readonly z: number;
  /** Son nom, tel qu'on l'écrit après « depuis ». */
  readonly nom: string;
}

/**
 * ⚠ Une ligne que l'on peut MARQUER. L'axe d'un I est au milieu de sa hauteur et de
 * sa semelle ; le centre de gravité d'une cornière ou d'un U n'est nulle part : la
 * section d'une membrure cotait « 31 depuis l'axe » un trou que le trusquin prend à
 * 65 du talon.
 */
export function ligneDeTrace(pr: Profile): LigneDeTrace {
  switch (pr.shape) {
    case 'L':
      return { y: -pr.cy, z: -pr.cz, nom: 'le talon' };
    case 'U':
      return { y: -pr.cy, z: 0, nom: 'le dos de l’âme' };
    case 'C':
    case 'Z':
      return { y: -pr.cy, z: -pr.cz, nom: 'le dos de l’âme et le dessous' };
    default:
      return { y: 0, z: 0, nom: 'l’axe du profil' };
  }
}
