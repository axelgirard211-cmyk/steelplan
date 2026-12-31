import type { Haunch, StructuralModel } from '../build/types';
import { getProfile } from '../catalog/index';
import { jarretCouche, seDecoupeDansSonProfil, type FormeDeJarret } from '../geometry/jarret';

/**
 * LES JARRETS DANS LEUR PROFIL.
 *
 * Un jarret se découpe dans une longueur du profil de sa traverse, couché sur l'une
 * de ses semelles. Son âme descend d'un bout à l'autre : un second se loge dans ce
 * qu'elle laisse, tête-bêche, sur l'autre semelle.
 *
 * ⚠ Le profil des jarrets n'était commandé nulle part : la liste de débit les
 * donnait, le calepinage et la commande ne connaissaient que les barres.
 */

/** Les jarrets d'un même repère : l'un d'eux, et leur nombre. */
export interface LotDeJarrets {
  readonly jarret: Haunch;
  readonly nombre: number;
}

export function jarretsParRepere(model: StructuralModel): LotDeJarrets[] {
  const lots = new Map<string, { jarret: Haunch; nombre: number }>();
  for (const jarret of model.haunches) {
    const lot = lots.get(jarret.mark);
    if (lot) lot.nombre += 1;
    else lots.set(jarret.mark, { jarret, nombre: 1 });
  }
  return [...lots.values()];
}

/**
 * Longueur de profil d'où sortent deux jarrets tête-bêche (mm).
 *
 * Leurs deux rives d'âme se font face, parallèles : on rapproche les pièces jusqu'à
 * ce qu'il ne reste entre elles que le passage de la coupe, sans descendre sous la
 * longueur d'une seule.
 */
export function longueurTeteBeche(h: FormeDeJarret, trait: number): number {
  const { semelle, avance, hauteur, longueur } = jarretCouche(h);
  const profil = getProfile(h.profileId).h;
  const rive = Math.hypot(semelle - avance, hauteur);
  const serrees = 2 * semelle - ((semelle - avance) * profil - trait * rive) / hauteur;
  return Math.max(longueur, serrees - 2 * Math.min(0, avance));
}

/** Jarrets plus hauts que l'âme de leur profil : aucune longueur n'en donne un, ils sont à reconstituer en tôle. */
export function jarretsHorsProfil(model: StructuralModel): { mark: string; nombre: number; profil: string }[] {
  return jarretsParRepere(model)
    .filter(({ jarret }) => !seDecoupeDansSonProfil(jarret))
    .map(({ jarret, nombre }) => ({ mark: jarret.mark, nombre, profil: getProfile(jarret.profileId).id }));
}
