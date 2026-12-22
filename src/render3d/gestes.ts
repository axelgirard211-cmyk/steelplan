/**
 * GESTES — ce que la vue et la souris de l'outil ont à se dire.
 *
 * ⚠ À part de la vue 3D : l'éditeur de planches a la même souris, et n'a pas à
 * charger la bibliothèque 3D pour elle.
 */

/** Un glissé de moins de quatre pixels est un clic. */
export const GLISSE = 4;

/** Ce qu'un glissé fait à la vue. */
export type Geste = 'tourner' | 'glisser';
