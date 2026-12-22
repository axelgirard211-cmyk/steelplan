import { estOnglet, type Onglet } from '../state/navigation';

/**
 * REPRENDRE LE TRAVAIL APRÈS UNE MISE À JOUR.
 *
 * Changer de version recharge la page. Sans rien de plus, le navigateur demandait
 * « Quitter le site ? », puis l'application « Travail non enregistré retrouvé :
 * restaurer ? » — deux questions inquiétantes pour un clic qui ne touche à rien.
 * Le travail est sauvegardé juste avant, et repris tel quel juste après.
 *
 * `sessionStorage` : propre à la fenêtre, et il survit au rechargement.
 */
const CLE = 'steelplan.reprise';

function stockage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

let demandee = false;

/** Le prochain départ de la page est celui d'une mise à jour. */
export function demanderReprise(): void {
  demandee = true;
}

/**
 * La page se ferme : laisser partir, ou faire confirmer ?
 *
 * ⚠ Une mise à jour ne se passe de confirmation que si la sauvegarde a réussi
 * et que le retour est sûr. Sinon, elle se quitte comme n'importe quelle page.
 */
export function quitter(
  { modifie, garde, onglet }: { readonly modifie: boolean; readonly garde: boolean; readonly onglet: Onglet },
  store: Storage | null = stockage(),
): 'partir' | 'confirmer' {
  const miseAJour = demandee;
  demandee = false;
  if (miseAJour && garde && store) {
    try {
      store.setItem(CLE, onglet);
      return 'partir';
    } catch {
      /* stockage plein ou refusé : on demande */
    }
  }
  return modifie ? 'confirmer' : 'partir';
}

/** L'onglet où reprendre après une mise à jour, ou `null` pour une ouverture ordinaire. Ne se lit qu'une fois. */
export function lireReprise(store: Storage | null = stockage()): Onglet | null {
  try {
    const v = store?.getItem(CLE) ?? null;
    store?.removeItem(CLE);
    if (v === null) return null;
    return estOnglet(v) ? v : 'projet';
  } catch {
    return null;
  }
}
