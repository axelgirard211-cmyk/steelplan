import { decimal } from '../../math/nombre';
import { foisLePas } from '../dimension';

/**
 * UNE FILE DE COTES OÙ LES NOMBRES SE GÊNENT.
 *
 * ⚠ Cent trous percés en réseau sur une lisse demandaient cent nombres de front : trente
 * centimètres d'écriture, en éventail, qui sortaient de la feuille des deux côtés. Des trous au
 * même pas se disent comme sur une platine : le premier, « 99 × 50 », le dernier.
 */

/** Ce qui s'écrit le long de la file : la valeur d'un point, ou ce qui se dit de plusieurs. */
export interface Inscription<T> {
  /** Le point coté ; absent quand elle parle pour plusieurs. */
  readonly point?: T;
  /** Où l'écrire, de préférence (mm papier). */
  readonly u: number;
  readonly texte: string;
}

/** Moins de points que cela au même pas ne font pas une suite : leurs nombres se lisent mieux. */
const SUITE = 5;
/** Deux pas égaux, à l'arrondi du traceur près (mm). */
const MEME_PAS = 0.5;

/**
 * @param file   les points, dans l'ordre de leurs valeurs
 * @param valeur ce qu'on lit en face d'un point (mm)
 * @param papier où il tombe le long de la file (mm papier)
 * @param ecart  ce qu'il faut d'un nombre au suivant (mm papier)
 * @param long   la place de la file entière (mm papier)
 */
export function inscrire<T>(file: readonly T[], valeur: (t: T) => number, papier: (t: T) => number, ecart: number, long = Infinity): Inscription<T>[] {
  const places = Math.floor(long / ecart) + 1;
  const ecrire = (t: T): Inscription<T> => ({ point: t, u: papier(t), texte: decimal(valeur(t), 0) });
  // Des nombres qui tiennent chacun en face de son trou n'ont pas besoin d'être abrégés.
  const serree = (q: { readonly de: number; readonly a: number }): boolean =>
    file.length > places || papier(file[q.a] as T) - papier(file[q.de] as T) < (q.a - q.de) * ecart;
  const suites = suitesDe(file, valeur).filter(serree);
  const ecrites = file.map(ecrire);
  const out = ecrites.flatMap((x, i): Inscription<T>[] => {
    const q = suites.find((y) => i >= y.de && i < y.a);
    if (!q) return [x];
    if (i > q.de) return [];
    const [de, a] = [file[q.de] as T, file[q.a] as T];
    return [x, { u: (papier(de) + papier(a)) / 2, texte: foisLePas(q.a - q.de, (valeur(a) - valeur(de)) / (q.a - q.de)) }];
  });
  if (out.length <= places) return out;

  /*
   * Trop de points sans régularité : ceux qui tiennent, d'un bout à l'autre, et le compte des
   * autres. Une suite garde ses deux bouts — sans eux, « 99 × 50 » ne dirait plus d'où.
   */
  const bornes = new Set(suites.flatMap((q) => [ecrites[q.de], ecrites[q.a]]));
  const seuls = out.filter((x) => x.point !== undefined && !bornes.has(x));
  const reste = places - 1 - (out.length - seuls.length);
  const gardes = reste >= 2 ? new Set(repartis(seuls, reste)) : new Set(repartis(ecrites, places - 1));
  const choisies = reste >= 2 ? out.filter((x) => gardes.has(x) || !seuls.includes(x)) : ecrites.filter((x) => gardes.has(x));
  const tus = (reste >= 2 ? seuls : ecrites).length - gardes.size;
  return [...choisies, { u: papier(file[file.length - 1] as T), texte: `+ ${tus} autres` }];
}

/** `n` éléments d'une liste, du premier au dernier, à intervalles réguliers. */
const repartis = <U>(l: readonly U[], n: number): U[] => Array.from({ length: n }, (_, k) => l[Math.round((k * (l.length - 1)) / Math.max(1, n - 1))] as U);

/** Les suites de points au même pas, du premier rang au dernier ; la fin de l'une peut commencer l'autre. */
function suitesDe<T>(file: readonly T[], valeur: (t: T) => number): { readonly de: number; readonly a: number }[] {
  const pas = file.slice(1).map((t, i) => valeur(t) - valeur(file[i] as T));
  const out: { de: number; a: number }[] = [];
  for (let i = 0; i < pas.length; ) {
    let j = i;
    while (j < pas.length && Math.abs((pas[j] as number) - (pas[i] as number)) < MEME_PAS) j++;
    if (j - i + 1 >= SUITE) out.push({ de: i, a: j });
    i = j - i + 1 >= SUITE ? j : i + 1;
  }
  return out;
}
