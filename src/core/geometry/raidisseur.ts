import type { IProfile, SteelGradeId } from '../catalog/types';
import type { Pt2 } from './section';
import { gorgeUsuelle } from './weld';

/**
 * CE QUI RAIDIT L'ÂME D'UN POTEAU EN I à un niveau : une tôle de chaque côté de l'âme,
 * entre les deux semelles, ou le plat qui ferme le poteau en tête.
 *
 * ⚠ La SEULE écriture de ses dimensions. La tôle découpée en atelier et celle que
 * compte la vérification du genou sortent d'ici : une largeur recalculée à part
 * ferait tenir sur le papier un raidisseur plus large que celui qu'on soude.
 */
export interface RaidisseurDeNiveau {
  readonly epaisseur: number;
  /** Largeur d'UN côté, de l'âme au bord libre (mm). */
  readonly largeur: number;
  /** Ce qui, au droit du congé âme-semelle, ne touche pas la semelle (mm). */
  readonly coin: number;
  readonly nuance: SteelGradeId;
  /** Cordons sur chaque semelle, d'un côté de l'âme : un par face de la tôle, ou un seul, par-dessous. */
  readonly cordons: 1 | 2;
  /** Leur gorge (mm). */
  readonly gorge: number;
}

/** Arrondi au plat commercial inférieur : une largeur au millimètre ne se débite pas en plat. */
const PAS_LARGEUR = 5;

export function raidisseurDuPoteau(po: IProfile, epaisseur: number, nuance: SteelGradeId): RaidisseurDeNiveau {
  // En retrait du bord de semelle, pour loger le cordon sans mordre l'arête.
  const largeur = Math.floor(((po.b - po.tw) / 2 - 2) / PAS_LARGEUR) * PAS_LARGEUR;
  // Le coin dégage le congé du profil, plus le cordon qui passe devant.
  const coin = Math.ceil((po.r + 3) / PAS_LARGEUR) * PAS_LARGEUR;
  return { epaisseur, largeur, coin, nuance, cordons: 2, gorge: gorgeUsuelle(epaisseur, po.tf) };
}

/**
 * PLAT DE FERMETURE : il couvre toute la section du poteau, coupé en tête dans le plan du
 * toit. Soudé par-dessous seulement : il affleure la traverse et la panne s'y pose.
 */
export function platDeFermeture(po: IProfile, epaisseur: number, nuance: SteelGradeId): RaidisseurDeNiveau {
  return { epaisseur, largeur: (po.b - po.tw) / 2, coin: po.r, nuance, cordons: 1, gorge: gorgeUsuelle(epaisseur, po.tf) };
}

/** Longueur de ses cordons, d'UN côté de l'âme : sous les deux semelles, et le long de l'âme, congés compris (mm). */
export const cordonsDeFermeture = (po: IProfile): { readonly semelles: number; readonly ame: number } => ({
  semelles: po.b - po.tw - 2 * po.r,
  ame: Math.PI * po.r + hauteurDroite(po),
});

/** Hauteur droite de l'âme, entre congés (mm). */
export const hauteurDroite = (po: IProfile): number => po.h - 2 * (po.tf + po.r);

/** Hauteur à garnir entre les semelles du poteau (mm). */
export const profondeurDeRaidissage = (po: IProfile): number => po.h - 2 * po.tf;

/**
 * Contour d'une tôle, son origine au centre : `y` s'éloigne de l'âme, `z` va d'une
 * semelle à l'autre. Les deux coins abattus sont du côté de l'âme.
 */
export function contourDuRaidisseur(r: RaidisseurDeNiveau, profondeur: number): Pt2[] {
  const l = r.largeur / 2;
  const d = profondeur / 2;
  const c = Math.min(r.coin, r.largeur - 1, d - 1);
  return [
    { y: -l + c, z: -d },
    { y: l, z: -d },
    { y: l, z: d },
    { y: -l + c, z: d },
    { y: -l, z: d - c },
    { y: -l, z: -d + c },
  ];
}

/** Une ligne de soudure du raidisseur, dans le repère de sa tôle. */
export interface BordSoude {
  readonly sur: 'semelle' | 'ame';
  readonly a: Pt2;
  readonly b: Pt2;
}

/**
 * Les trois bords soudés d'un contour rendu par `contourDuRaidisseur` : un sur
 * chaque semelle, un sur l'âme, entre les coins abattus. Chacun reçoit deux
 * cordons, un sur chaque face de la tôle.
 *
 * La gamme en compte la longueur, le plan y pointe ses symboles et la vue 3D y
 * pose ses cordons : trois lectures d'une même ligne.
 */
export function bordsSoudes(contour: readonly Pt2[]): readonly BordSoude[] {
  const [piedCoin, piedLibre, teteLibre, teteCoin, ameHaut, ameBas] = contour;
  if (!piedCoin || !piedLibre || !teteLibre || !teteCoin || !ameHaut || !ameBas) return [];
  return [
    { sur: 'semelle', a: piedCoin, b: piedLibre },
    { sur: 'semelle', a: teteCoin, b: teteLibre },
    { sur: 'ame', a: ameBas, b: ameHaut },
  ];
}
