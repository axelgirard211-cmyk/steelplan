/**
 * SAISIE AU CLAVIER, comme dans un logiciel de DAO, en millimètres.
 *
 * Point décimal et virgule séparatrice ; ou, pour qui tape des virgules décimales,
 * « ; » entre les valeurs. Ce que désigne une saisie dépend de l'endroit : un plan de
 * travail dans l'espace, une échelle sur une planche.
 *
 *  - `d`            distance dans la direction du pointeur, ou valeur demandée ;
 *  - `x500`         500 le long de X ; de même `y` et `z`, et `x-500` ;
 *  - `dx,dy,dz`     déplacement depuis le dernier point ; `@` devant ne change rien ;
 *  - `d<a`          distance et angle (degrés) ;
 *  - `#x,y,z`       point donné depuis l'origine.
 */
export type Saisie =
  | { readonly type: 'coordonnees'; readonly v: readonly number[]; readonly prefixe: '@' | '#' | null }
  | { readonly type: 'polaire'; readonly d: number; readonly angle: number }
  | { readonly type: 'axe'; readonly axe: 'x' | 'y' | 'z'; readonly d: number }
  | { readonly type: 'nombre'; readonly v: number }
  | { readonly type: 'mot'; readonly texte: string };

const NOMBRE = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)`;
const COORDONNEES = new RegExp(String.raw`^([@#]?)(${NOMBRE}(?:,${NOMBRE}){1,2})$`);
const POLAIRE = new RegExp(String.raw`^@?(${NOMBRE})<(${NOMBRE})$`);
const AXE = new RegExp(String.raw`^@?([xyz])=?(${NOMBRE})$`, 'i');
const SEUL = new RegExp(String.raw`^${NOMBRE}$`);

const tasser = (s: string): string => s.replace(/\s+/g, '').replace(/mm$/i, '');

export function lireSaisie(brut: string): Saisie {
  const texte = brut.trim();
  let s = tasser(texte);
  if (s.includes(';')) s = s.replace(/,/g, '.').replace(/;/g, ',');
  let m = COORDONNEES.exec(s);
  if (m) return { type: 'coordonnees', v: (m[2] as string).split(',').map(Number), prefixe: (m[1] || null) as '@' | '#' | null };
  m = POLAIRE.exec(s);
  if (m) return { type: 'polaire', d: Number(m[1]), angle: Number(m[2]) };
  m = AXE.exec(s);
  if (m) return { type: 'axe', axe: (m[1] as string).toLowerCase() as 'x' | 'y' | 'z', d: Number(m[2]) };
  return SEUL.test(s) ? { type: 'nombre', v: Number(s) } : { type: 'mot', texte };
}

/** Un nombre, là où l'on attend un nombre : la virgule y est décimale. */
export function lireNombre(brut: string): number | null {
  const s = tasser(brut).replace(',', '.');
  return SEUL.test(s) ? Number(s) : null;
}

/** Deux ou trois nombres : « 200,300 », « 200x300 », « 200 × 300 ». */
export function lireNombres(brut: string): number[] | null {
  const s = lireSaisie(brut.replace(/\s*[x×*]\s*/gi, ','));
  return s.type === 'coordonnees' && s.prefixe === null ? [...s.v] : null;
}
