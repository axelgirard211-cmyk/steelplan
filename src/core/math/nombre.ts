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

/**
 * Au millimètre, les demis toujours arrondis vers le haut de leur valeur absolue.
 *
 * ⚠ Une platine de 25 a son milieu à 12,5 mm de l'about : au dernier chiffre du
 * calcul près, il tombait à 12 ou à 13, et deux poteaux identiques prenaient
 * deux repères — à l'œil, rien ne les distinguait.
 */
export function auMillimetre(v: number): number {
  const a = Math.round(Math.abs(v) + 0.01);
  return v < 0 ? -a + 0 : a;
}

/** Longueur en mètres, sans zéro inutile : « 12 m », « 2,8 m ». */
export const enMetres = (mm: number): string => `${String(mm / 1000).replace('.', ',')} m`;

const aLEcran = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** Millimètres lus à l'écran, au dixième seulement quand il dit quelque chose : « 1 250 », « 12,5 ». */
export const enMm = (v: number): string => aLEcran.format(Math.abs(v - Math.round(v)) < 0.05 ? Math.round(v) + 0 : v).replace(/^-/, '−');

/** Une surface réelle (mm²) : en mètres carrés dès qu'elle en vaut le dixième d'un. */
export const enSurface = (mm2: number): string => (mm2 >= 1e5 ? `${decimal(mm2 / 1e6, 3)} m²` : `${decimal(mm2 / 100, 1)} cm²`);

/** « 36 056 », ou « 1 293,6 » : par tranches de trois chiffres, l'espace insécable que l'imprimante connaît. */
export const milliers = (v: number, decimales = 0): string => {
  const [entier, fraction] = decimales > 0 ? (decimal(v, decimales).split(',') as [string, string]) : [String(Math.round(v))];
  const groupe = entier.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
  return fraction === undefined ? groupe : `${groupe},${fraction}`;
};
