import { ETAT, type Etat } from './gpu/table';
import type { PieceVue } from './pieces';

/**
 * AFFICHAGE — ce que l'utilisateur veut voir, et l'état qui en résulte pour chaque
 * pièce de la vue.
 */
export interface Affichage {
  /** Pièces masquées. */
  readonly masques: ReadonlySet<string>;
  /** Pièces gardées en plein ; les autres s'estompent sans disparaître : on garde ses repères. */
  readonly isole: ReadonlySet<string> | null;
  /** La couverture et le bardage laissent voir la charpente. */
  readonly transparent: boolean;
}

export const TOUT_VOIR: Affichage = { masques: new Set(), isole: null, transparent: false };

/** Pan de couverture ou de bardage : il n'est pas du modèle, son identifiant le dit. */
const PAN = 'pan:';
export const idDePan = (id: string): string => PAN + id;
export const estUnPan = (id: string): boolean => id.startsWith(PAN);

export function etatDe(id: string, a: Affichage): Etat {
  if (a.masques.has(id)) return ETAT.cache;
  // Un repère isolé se cherche dans la charpente : l'enveloppe s'efface.
  if (estUnPan(id)) return a.isole ? ETAT.cache : a.transparent ? ETAT.fantome : ETAT.opaque;
  return a.isole === null || a.isole.has(id) ? ETAT.opaque : ETAT.fantome;
}

/**
 * Ce qui tient des pièces entre elles — boulon, cordon, façonné — se montre tant
 * qu'UNE est en plein. ⚠ Il ne s'estompe pas avec elles : mille boulons fantômes
 * brouilleraient la vue. Seuls les façonnés suivent une enveloppe transparente.
 */
export function etatQuiSuit(ids: readonly string[], a: Affichage): Etat {
  const etats = ids.map((id) => etatDe(id, a));
  if (etats.includes(ETAT.opaque)) return ETAT.opaque;
  return ids.some(estUnPan) && etats.includes(ETAT.fantome) ? ETAT.fantome : ETAT.cache;
}

export const etatDePiece = (p: Pick<PieceVue, 'id' | 'suit'>, a: Affichage): Etat =>
  p.suit.length > 0 ? etatQuiSuit(p.suit, a) : etatDe(p.id, a);
