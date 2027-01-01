import { PROFILES } from './index';
import type { Profile } from './types';

/**
 * UN PROFIL, TEL QU'ON LE TAPE : « ipe200 », « HE 200 B », « L50x5 », « tube 60,3x3,2 ».
 *
 * Le catalogue n'a qu'une orthographe par profil ; un clavier en a dix.
 */

/** Sans espace ni accent, « x » pour « × », point décimal, et sans zéros de queue. */
function cle(texte: string): string {
  const s = texte
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/,/g, '.')
    .replace(/[×*]/g, 'X')
    .replace(/[\sØ⌀_-]/g, '')
    .replace(/(\.\d*?)0+(?=X|$)/g, '$1')
    .replace(/\.(?=X|$)/g, '');
  return s
    .replace(/^HE(\d+)([ABM])$/, 'HE$2$1')
    .replace(/^(?:TUBEROND|TUBE|TR)(?=\d+(?:\.\d+)?X\d+(?:\.\d+)?$)/, 'CHS')
    .replace(/^(?:TUBECARRE|CARRE|TC)(?=\d)/, 'SHS')
    .replace(/^(?:TUBERECTANGULAIRE|RECTANGLE|TUBE)(?=\d+X\d+X)/, 'RHS')
    .replace(/^(?:PLATE|PL|FL)(?=\d)/, 'PLAT')
    .replace(/^(?:RD|FERROND)(?=\d)/, 'ROND')
    .replace(/^CORNIERE(?=\d)/, 'L');
}

const PAR_CLE: ReadonlyMap<string, Profile> = new Map(PROFILES.map((p) => [cle(p.id), p]));

/** « L 50x5 » : les deux ailes, ou les deux côtés, égaux et dits une seule fois. */
const doubler = (s: string): string => s.replace(/^(L|SHS|RHS)(\d+(?:\.\d+)?)X(\d+(?:\.\d+)?)$/, '$1$2X$2X$3');

export function chercherProfil(texte: string): Profile | undefined {
  const s = cle(texte);
  return PAR_CLE.get(s) ?? PAR_CLE.get(doubler(s)) ?? PAR_CLE.get(doubler(s).replace(/^RHS/, 'SHS'));
}

/** Les profils dont le nom ressemble le plus à ce qui a été tapé. */
export function profilsProches(texte: string, combien = 4): readonly string[] {
  const s = cle(texte);
  const famille = /^[A-Z]*/.exec(s)?.[0] ?? '';
  const taille = Number(/\d+(?:\.\d+)?/.exec(s)?.[0] ?? NaN);
  const candidats = [...PAR_CLE].filter(([k]) => famille !== '' && k.startsWith(famille) && /^\d/.test(k.slice(famille.length)));
  const ecart = (k: string): number => (Number.isNaN(taille) ? 0 : Math.abs(Number(/\d+(?:\.\d+)?/.exec(k)?.[0] ?? 0) - taille));
  return candidats
    .map(([k, p]) => ({ id: p.id, e: ecart(k) }))
    .sort((a, b) => a.e - b.e)
    .slice(0, combien)
    .map((x) => x.id);
}
