import type { Vec3 } from '../math/vec3';
import type { Mouvement } from './mouvement';

/**
 * APERÇU — ce que donnerait la commande si l'on validait ici.
 *
 * Une commande le décrit en pièces, en contours et en traits ; la vue le dessine.
 * Aucune des deux ne sait comment fait l'autre.
 */
export interface Apercu {
  /** Les pièces choisies, menées par chacun de ces mouvements. */
  readonly mouvements?: readonly Mouvement[];
  /** Pièces que mènent ces mouvements ; la sélection, à défaut. */
  readonly pieces?: readonly string[];
  readonly barres?: readonly BarreDApercu[];
  /** Contours fermés : une tôle, un plan de symétrie. */
  readonly contours?: readonly (readonly Vec3[])[];
  readonly traits?: readonly (readonly [Vec3, Vec3])[];
  readonly cercles?: readonly { readonly centre: Vec3; readonly axe: Vec3; readonly rayon: number }[];
  /** Pièces à montrer du doigt : la limite choisie, la barre qui sera coupée. */
  readonly surligne?: readonly string[];
  /** Points retenus : les abouts à étirer, les sommets déjà posés. */
  readonly points?: readonly Vec3[];
  /** Ce qui se lit près du pointeur, à la place de la distance. */
  readonly texte?: string;
}

export interface BarreDApercu {
  readonly profil: string;
  readonly start: Vec3;
  readonly end: Vec3;
  /** Direction de la hauteur de section ; celle par défaut si elle manque. */
  readonly up?: Vec3;
  readonly miroir?: boolean;
}
