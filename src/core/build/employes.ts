import type { Member, MemberRole } from '../geometry/member';

/**
 * CE QU'UNE CHARPENTE EMPLOIE, lu sur ses pièces.
 *
 * ⚠ La coupe, le devis et le tableau des variantes citaient les réglages : un poteau passé en
 * HEA 300 à la main s'y appelait encore IPE 400, jusque dans le descriptif remis au client.
 */

/** L'ossature principale, ligne par ligne : ce qui s'y nomme, et les rôles qu'on y met face à face. */
export const PORTEUSES: readonly (readonly [nom: string, roles: readonly (readonly MemberRole[])[]])[] = [
  ['Poteaux', [['poteau']]],
  ['Traverses', [['traverse']]],
  ['Membrures', [['membrure-sup'], ['membrure-inf']]],
  ['Treillis', [['diagonale'], ['montant']]],
];

/** Ce qui se dit des pièces de ces rôles, sans répétition : le plus répandu d'abord. */
export function employes(membres: readonly Member[], roles: readonly MemberRole[], dire: (m: Member) => string = (m) => m.profileId): string[] {
  const nombres = new Map<string, number>();
  for (const m of membres) if (roles.includes(m.role)) nombres.set(dire(m), (nombres.get(dire(m)) ?? 0) + 1);
  return [...nombres].sort(([a, i], [b, j]) => j - i || a.localeCompare(b, 'fr', { numeric: true })).map(([x]) => x);
}

/** Les premiers d'une liste, et le compte des autres : une phrase n'en porte pas douze. */
export function abreger(l: readonly string[], maxi = 4): string[] {
  const reste = l.length - maxi + 1;
  return reste <= 1 ? [...l] : [...l.slice(0, maxi - 1), `${reste} autres`];
}
