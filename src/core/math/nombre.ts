/**
 * Nombre écrit à la française : virgule décimale, vrai signe moins.
 *
 * ⚠ Les hypothèses et les sollicitations partent sur la note de calcul, à côté de
 * taux écrits « 0,54 ». La même feuille disait « αcr = 14.6 » et « cpi -0.3 ».
 */
export const decimal = (v: number, decimales: number): string => {
  const texte = v.toFixed(decimales);
  // Un pied articulé rend un moment de −10⁻¹⁴ : la planche des massifs disait « -0,0 ».
  const signe = Number(texte) === 0 ? '' : '−';
  return texte.replace('.', ',').replace(/^-/, signe);
};

/** Longueur en mètres, sans zéro inutile : « 12 m », « 2,8 m ». */
export const enMetres = (mm: number): string => `${String(mm / 1000).replace('.', ',')} m`;

/** « 36 056 », ou « 1 293,6 » : par tranches de trois chiffres, l'espace insécable que l'imprimante connaît. */
export const milliers = (v: number, decimales = 0): string => {
  const [entier, fraction] = decimales > 0 ? (decimal(v, decimales).split(',') as [string, string]) : [String(Math.round(v))];
  const groupe = entier.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return fraction === undefined ? groupe : `${groupe},${fraction}`;
};
