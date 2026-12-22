/**
 * Nombre écrit à la française : virgule décimale, vrai signe moins.
 *
 * ⚠ Les hypothèses et les sollicitations partent sur la note de calcul, à côté de
 * taux écrits « 0,54 ». La même feuille disait « αcr = 14.6 » et « cpi -0.3 ».
 */
export const decimal = (v: number, decimales: number): string => v.toFixed(decimales).replace('.', ',').replace(/^-/, '−');
