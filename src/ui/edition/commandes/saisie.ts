import { add, distance, EX, EY, EZ, normalize, scale, sub, v3, type Vec3 } from '../../../core/math/vec3';
import { dansPlan, type PlanDeTravail } from '../../../core/edition3d/plan';

/**
 * SAISIE AU CLAVIER DANS L'ESPACE, en millimètres.
 *
 * Les conventions de l'éditeur de planches, avec un axe de plus. Point décimal et
 * virgule séparatrice ; ou, pour qui tape des virgules décimales, « ; » entre les
 * valeurs.
 *
 *  - `d`            distance dans la direction du pointeur, ou valeur demandée ;
 *  - `z500`         500 le long de Z ; de même `x` et `y`, et `z-500` ;
 *  - `dx,dy,dz`     déplacement depuis le dernier point ; `@` devant ne change rien ;
 *  - `a,b`          le même, dans le plan de travail ;
 *  - `d<a`          distance et angle (degrés) dans le plan de travail ;
 *  - `#x,y,z`       point du bâtiment. Sans point de départ, `x,y,z` l'est aussi.
 */
export type Saisie =
  | { readonly type: 'coordonnees'; readonly v: readonly number[]; readonly prefixe: '@' | '#' | null }
  | { readonly type: 'polaire'; readonly d: number; readonly angle: number }
  | { readonly type: 'axe'; readonly dir: Vec3; readonly d: number }
  | { readonly type: 'nombre'; readonly v: number }
  | { readonly type: 'mot'; readonly texte: string };

const NOMBRE = String.raw`[-+]?(?:\d+\.?\d*|\.\d+)`;
const COORDONNEES = new RegExp(String.raw`^([@#]?)(${NOMBRE}(?:,${NOMBRE}){1,2})$`);
const POLAIRE = new RegExp(String.raw`^@?(${NOMBRE})<(${NOMBRE})$`);
const AXE = new RegExp(String.raw`^@?([xyz])=?(${NOMBRE})$`, 'i');
const SEUL = new RegExp(String.raw`^(${NOMBRE})$`);
const DIRECTIONS = { x: EX, y: EY, z: EZ } as const;

export function lireSaisie(brut: string): Saisie {
  const texte = brut.trim();
  let s = texte.replace(/\s+/g, '').replace(/mm$/i, '');
  if (s.includes(';')) s = s.replace(/,/g, '.').replace(/;/g, ',');
  let m = COORDONNEES.exec(s);
  if (m) return { type: 'coordonnees', v: (m[2] as string).split(',').map(Number), prefixe: (m[1] || null) as '@' | '#' | null };
  m = POLAIRE.exec(s);
  if (m) return { type: 'polaire', d: Number(m[1]), angle: Number(m[2]) };
  m = AXE.exec(s);
  if (m) return { type: 'axe', dir: DIRECTIONS[(m[1] as string).toLowerCase() as 'x' | 'y' | 'z'], d: Number(m[2]) };
  m = SEUL.exec(s);
  if (m) return { type: 'nombre', v: Number(m[1]) };
  return { type: 'mot', texte };
}

/** Un nombre, là où l'on attend un nombre : la virgule y est décimale. */
export function lireNombre(brut: string): number | null {
  const s = brut.trim().replace(/\s+/g, '').replace(/mm$/i, '').replace(',', '.');
  return new RegExp(`^${NOMBRE}$`).test(s) ? Number(s) : null;
}

/** Deux ou trois nombres : « 200,300 », « 200x300 », « 200 × 300 ». */
export function lireNombres(brut: string): number[] | null {
  const s = lireSaisie(brut.replace(/\s*[x×*]\s*/gi, ','));
  return s.type === 'coordonnees' && s.prefixe === null ? [...s.v] : null;
}

/** Point désigné par une saisie, ou `null` si elle n'en désigne pas. `pointeur` donne la direction d'une distance seule. */
export function pointSaisi(s: Saisie, base: Vec3 | null, pointeur: Vec3 | null, plan: PlanDeTravail): Vec3 | null {
  if (s.type === 'coordonnees') {
    const [a, b, c] = s.v as [number, number, number | undefined];
    const absolu = s.prefixe === '#' || base === null;
    // « @ » sans point de départ n'a pas de sens : refusé plutôt que lu en absolu.
    if (absolu && s.prefixe === '@') return null;
    if (c !== undefined) return absolu ? v3(a, b, c) : add(base, v3(a, b, c));
    return add(absolu ? plan.o : base, dansPlan(plan, a, b));
  }
  if (!base) return null;
  if (s.type === 'polaire') {
    const t = (s.angle * Math.PI) / 180;
    return add(base, dansPlan(plan, s.d * Math.cos(t), s.d * Math.sin(t)));
  }
  if (s.type === 'axe') return add(base, scale(s.dir, s.d));
  if (s.type === 'nombre') {
    if (!pointeur || distance(base, pointeur) < 1e-6) return null;
    return add(base, scale(normalize(sub(pointeur, base)), s.v));
  }
  return null;
}
