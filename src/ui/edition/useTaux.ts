import type { TauxDesPieces, TauxDuProjet } from '../../core/checks/tauxDesPieces';
import { suivre } from '../suivi';

/**
 * LE TAUX DE TRAVAIL DES PIÈCES, qui suit les modifications.
 *
 * ⚠ Sur un autre fil : vérifier le bâtiment prend dix fois le temps de le retoucher, et
 * la main attendrait. Le temps du calcul, `aJour` est faux et l'écran garde les taux
 * d'avant, en le disant.
 */
export interface SuiviDesTaux {
  readonly taux: TauxDesPieces;
  readonly projet: TauxDuProjet;
  readonly aJour: boolean;
}

const useCalcul = suivre('taux', 250);

export function useTaux(actif: boolean): SuiviDesTaux {
  const { valeur, aJour } = useCalcul(actif);
  const projet = valeur ?? AUCUN;
  return { taux: projet.pieces, projet, aJour };
}

/** ⚠ Toujours le même objet : la vue se recolore quand les taux changent d'identité. */
const AUCUN: TauxDuProjet = { pieces: {}, assemblages: [] };
