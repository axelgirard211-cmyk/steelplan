import { FormatError } from './migrate';

/**
 * LECTURE CONTRÔLÉE d'une donnée venue d'un fichier : chaque champ a son type et
 * ses bornes, et un fichier corrompu est refusé en nommant l'endroit fautif.
 */

export type Brut = Record<string, unknown>;

export const echec = (path: string, attendu: string, recu: unknown): FormatError =>
  new FormatError(`Format incorrect pour le champ « ${path} » : ${attendu} était attendu, reçu ${JSON.stringify(recu)}.`);

export function objet(v: unknown, path: string): Brut {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) throw echec(path, 'un objet', v);
  return v as Brut;
}

export function liste(v: unknown, path: string): unknown[] {
  if (!Array.isArray(v)) throw echec(path, 'une liste', v);
  return v;
}

export function nombre(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw echec(path, 'un nombre', v);
  return v;
}

/**
 * Nombre BORNÉ : un pas de hachure de 10⁻⁹ mm ou un cercle d'un million de
 * kilomètres sont des nombres finis, et chacun figeait le rendu de la planche.
 */
export function borne(v: unknown, path: string, min: number, max: number): number {
  const x = nombre(v, path);
  if (x < min || x > max) throw echec(path, `un nombre entre ${min} et ${max}`, v);
  return x;
}

export function texte(v: unknown, path: string): string {
  if (typeof v !== 'string') throw echec(path, 'un texte', v);
  return v;
}

export function booleen(v: unknown, path: string): boolean {
  if (typeof v !== 'boolean') throw echec(path, 'un booléen', v);
  return v;
}

export function parmi<T extends string>(v: unknown, permis: readonly T[], path: string): T {
  if (typeof v !== 'string' || !permis.includes(v as T)) throw echec(path, permis.join(' | '), v);
  return v as T;
}

/** Champ facultatif : absent, il ne laisse rien derrière lui. */
export function facultatif<K extends string, T>(o: Brut, cle: K, path: string, lire: (v: unknown, path: string) => T): { [P in K]?: T } {
  return (o[cle] === undefined ? {} : { [cle]: lire(o[cle], `${path}.${cle}`) }) as { [P in K]?: T };
}
