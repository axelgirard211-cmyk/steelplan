/**
 * CLAVIER DE L'ÉDITION 3D — ce que fait une touche, où que soit le regard.
 *
 * Tout ce qui s'écrit va à la ligne de commande, comme en DAO : « d » lance Déplacer,
 * « 3 » commence une longueur et ne change pas d'onglet.
 */
export type Action =
  | { readonly type: 'entree' | 'echap' | 'effacer' | 'copier' | 'coller' | 'tout' | 'annuler' | 'retablir' | 'accrochage' | 'ortho' | 'journal' }
  /** Tenir une direction : X, Y, Z. */
  | { readonly type: 'axe'; readonly axe: 'x' | 'y' | 'z' }
  /** La touche s'écrit : elle va à la ligne de commande. */
  | { readonly type: 'ecrire' };

export interface OuEnEstOn {
  /** Rien n'est encore tapé. */
  readonly vide: boolean;
  /** Aucune commande en cours. */
  readonly repos: boolean;
  /** La réponse attendue est un texte : l'espace s'y écrit. */
  readonly libre: boolean;
}

type Touche = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'>;

export function actionDe(e: Touche, { vide, repos, libre }: OuEnEstOn): Action | null {
  if (e.altKey) return null;
  if (e.ctrlKey || e.metaKey) {
    // Dans du texte tapé, copier et coller restent ceux du texte.
    switch (e.key.toLowerCase()) {
      case 'z':
        return { type: e.shiftKey ? 'retablir' : 'annuler' };
      case 'y':
        return { type: 'retablir' };
      case 'c':
        return vide ? { type: 'copier' } : null;
      case 'v':
        return vide && repos ? { type: 'coller' } : null;
      case 'a':
        return vide ? { type: 'tout' } : null;
      default:
        return null;
    }
  }
  switch (e.key) {
    case 'Enter':
      return { type: 'entree' };
    case ' ':
      return libre ? { type: 'ecrire' } : { type: 'entree' };
    case 'Escape':
      return { type: 'echap' };
    case 'Delete':
    case 'Backspace':
      return vide && repos ? { type: 'effacer' } : null;
    case 'F2':
      return { type: 'journal' };
    case 'F3':
      return { type: 'accrochage' };
    case 'F8':
      return { type: 'ortho' };
    case 'ArrowRight':
      return vide && !repos ? { type: 'axe', axe: 'x' } : null;
    case 'ArrowLeft':
      return vide && !repos ? { type: 'axe', axe: 'y' } : null;
    case 'ArrowUp':
      return vide && !repos ? { type: 'axe', axe: 'z' } : null;
    default:
      return e.key.length === 1 ? { type: 'ecrire' } : null;
  }
}
