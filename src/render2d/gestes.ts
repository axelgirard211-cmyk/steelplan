/** GESTES — ce que la vue et la souris de l'outil ont à se dire, sur le modèle comme sur les plans. */

/** Un glissé de moins de quatre pixels est un clic. */
export const GLISSE = 4;

/** Ce qu'un glissé fait à la vue. */
export type Geste = 'tourner' | 'glisser';
