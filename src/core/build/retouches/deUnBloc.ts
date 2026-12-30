import type { Member, MemberRole } from '../../geometry/member';
import { distance } from '../../math/vec3';
import { transporter } from './barres';

/**
 * LE BÂTIMENT DÉPLACÉ D'UN BLOC, reconnu à ses pièces : presque toutes celles qui portent les
 * autres ont suivi le même mouvement.
 */

/** Ce qui porte les autres : le reste du bâtiment les suit de lui-même. */
export const PORTEUSES: ReadonlySet<MemberRole> = new Set<MemberRole>(['poteau', 'traverse', 'membrure-sup', 'membrure-inf', 'panne', 'lisse', 'potelet']);
/** Part des porteuses qui doit suivre le même mouvement : une pièce retouchée ensuite n'y change rien. */
export const PART = 0.8;
/** Écart toléré entre une pièce et le mouvement du bloc (mm). */
export const ECART = 1;
/** Pièces sur lesquelles on cherche le mouvement : l'une d'elles a pu être retouchée seule. */
export const ESSAIS = 7;

/** Une pièce avant et après, dont presque toutes les autres ont suivi le mouvement ; `null` si le bâtiment est resté chez lui. */
export function temoinDuBloc(avant: readonly Member[], apres: ReadonlyMap<string, Member>): readonly [Member, Member] | null {
  const paires = avant.flatMap((m): [Member, Member][] => {
    const x = PORTEUSES.has(m.role) ? apres.get(m.id) : undefined;
    return x ? [[m, x]] : [];
  });
  const parties = paires.filter(([m, x]) => distance(m.start, x.start) >= ECART || distance(m.end, x.end) >= ECART);
  const assez = PART * paires.length;
  if (parties.length === 0 || parties.length < assez) return null;
  for (let i = 0; i < ESSAIS; i++) {
    const [o, b] = parties[Math.floor((i * parties.length) / ESSAIS)] as [Member, Member];
    const suivie = ([m, x]: readonly [Member, Member]): boolean => distance(transporter(o, b, m.start), x.start) < ECART && distance(transporter(o, b, m.end), x.end) < ECART;
    if (parties.filter(suivie).length >= assez) return [o, b];
  }
  return null;
}
