import type { Forme } from './geometrie/forme';
import type { Solide } from './geometrie/solide';

/**
 * FORMES TAILLÉES — chaque forme l'est une fois, pour toutes les vues.
 *
 * ⚠ C'est ce qui permet de suivre la saisie à la frappe : passer de six à huit
 * travées ne change aucune forme, seulement leur nombre. Rien n'est retaillé.
 *
 * Les moins récemment employées partent les premières ; on en garde deux
 * modèles d'avance, pour que « annuler » soit aussi immédiat que la saisie.
 */
const taillees = new Map<string, Solide>();
const RESERVE = 300;

export function solideDe(f: Forme): Solide {
  const s = taillees.get(f.cle) ?? f.tailler();
  // Remise en queue : l'ordre d'une `Map` est celui des insertions.
  taillees.delete(f.cle);
  taillees.set(f.cle, s);
  return s;
}

/** Oublie les formes les plus anciennes, au-delà de ce qu'emploie le modèle courant. */
export function oublierFormes(employees: number): void {
  const garder = employees * 3 + RESERVE;
  for (const cle of taillees.keys()) {
    if (taillees.size <= garder) return;
    taillees.delete(cle);
  }
}
