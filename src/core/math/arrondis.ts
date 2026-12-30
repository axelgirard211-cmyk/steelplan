/**
 * ARRONDIR UNE COTE LUE SUR LE MODÈLE, sans hésiter : au millimètre, ou au pas voulu.
 *
 * ⚠ Une même cote sort du calcul à un millionième près, d'un côté ou de l'autre selon la place de
 * la pièce, et selon l'angle dont la main a tourné le bâtiment : 167 mm devenaient 168, et deux
 * tôles pareilles prenaient deux repères. Un dix-millième de millimètre ne compte donc pas.
 */
const POUSSIERE = 1e-4;

export const auDessus = (v: number, pas = 1): number => Math.ceil((v - POUSSIERE) / pas) * pas;
export const enDessous = (v: number, pas = 1): number => Math.floor((v + POUSSIERE) / pas) * pas;
export const auPlusPres = (v: number, pas = 1): number => Math.round((v + POUSSIERE) / pas) * pas;
