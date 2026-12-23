import { useEffect, useState } from 'react';
import type { TauxDesPieces, TauxDuProjet } from '../../core/checks/tauxDesPieces';
import type { Demande } from '../../core/fil/calculs';
import { sansEtats } from '../../core/model/etats';
import type { ProjectParams } from '../../core/model/project';
import { useProjetEffectif } from '../../state/derived';
import { calculer, ouvrirCalculs } from '../calculsEnFond';
import type { Fil } from '../enFond';

/** Un tracé enchaîne les barres : on calcule quand la main s'arrête (ms). */
const DELAI = 250;

let fil: Fil<Demande> | null = null;
let dernier: { readonly cle: ProjectParams; readonly valeur: TauxDuProjet } | null = null;

/**
 * LE TAUX DE TRAVAIL DES BARRES, qui suit les modifications.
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

export function useTaux(actif: boolean): SuiviDesTaux {
  const projet = useProjetEffectif();
  const [rendu, setRendu] = useState(dernier);
  useEffect(() => {
    if (!actif || dernier?.cle === projet) {
      setRendu(dernier);
      return undefined;
    }
    let vivant = true;
    const t = window.setTimeout(() => {
      fil ??= ouvrirCalculs();
      calculer(fil, 'taux', { projet: { ...sansEtats(projet), retouches: [] } })
        .then((valeur) => {
          dernier = { cle: projet, valeur };
          if (vivant) setRendu(dernier);
        })
        // Un calcul qui échoue laisse les taux d'avant, marqués comme tels.
        .catch(() => undefined);
    }, DELAI);
    return () => {
      vivant = false;
      window.clearTimeout(t);
    };
  }, [projet, actif]);
  const valeur = rendu?.valeur ?? AUCUN;
  return { taux: valeur.pieces, projet: valeur, aJour: rendu?.cle === projet };
}

/** ⚠ Toujours le même objet : la vue se recolore quand les taux changent d'identité. */
const AUCUN: TauxDuProjet = { pieces: {}, assemblages: [] };
