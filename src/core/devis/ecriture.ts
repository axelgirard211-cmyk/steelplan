/**
 * Écriture des nombres, des dates et des listes d'un devis : à la française, avec
 * des espaces insécables qui empêchent un montant de se couper en fin de ligne.
 */

const NBSP = '\u00a0';

/** Arrondi au centime, sans le défaut des binaires (1,005 → 1,01). */
export const cents = (v: number): number => Math.round((v + Math.sign(v) * 1e-9) * 100) / 100;

export function nombre(v: number, decimales: number): string {
  return v
    .toLocaleString('fr-FR', { minimumFractionDigits: decimales, maximumFractionDigits: decimales })
    .replace(/\s/g, NBSP);
}

export const entier = (v: number): string => nombre(v, 0);
export const argent = (v: number): string => `${nombre(v, 2)}${NBSP}€`;
/** « 20 % », « 5,5 % ». */
export const taux = (v: number): string => `${nombre(v, Number.isInteger(v) ? 0 : Number.isInteger(cents(v * 10)) ? 1 : 2)}${NBSP}%`;
/** Longueur en mm, écrite en mètres. */
export const metres = (mm: number): string => nombre(mm / 1000, 2);

/** « a », « a et b », « a, b et c ». */
export function liste(mots: readonly string[]): string {
  if (mots.length < 2) return mots[0] ?? '';
  return `${mots.slice(0, -1).join(', ')} et ${mots[mots.length - 1]}`;
}

/** « 2026-12-21 » → « 21/12/2026 » ; une date illisible reste telle quelle. */
export function dateFr(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** Date décalée de `jours`, en calendrier et non en heures : un changement d'heure n'y touche pas. */
export function ajouterJours(iso: string, jours: number): string {
  const t = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(t) || !Number.isFinite(jours)) return iso;
  return new Date(t + Math.round(jours) * 86_400_000).toISOString().slice(0, 10);
}
