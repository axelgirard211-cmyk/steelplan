import { dimensionner, type OptionsDimensionnement, type Proposition } from '../checks/dimensionner';
import { tauxDesPieces, type TauxDesPieces } from '../checks/tauxDesPieces';
import { bilan, type Bilan } from '../comparaison/bilan';
import { changements, type Changements } from '../comparaison/changements';
import { coupDoeil, type CoupDoeil } from '../comparaison/coupDoeil';
import { proposer, type IdScenario, type VarianteProposee } from '../comparaison/scenarios';
import type { ProjectParams } from '../model/project';
import type { Progres } from './servir';

/**
 * LES CALCULS QUI PRENNENT DU TEMPS, tels que le fil de fond les sert.
 *
 * Un seul module pour tous : ils partagent le générateur, les vérifications et le
 * métré, et deux fils distincts les faisaient télécharger deux fois.
 */
export interface Taches {
  /** Taux, masse et prix : à chaque saisie, pour l'en-tête. */
  readonly coupDoeil: { readonly entree: { readonly projet: ProjectParams }; readonly sortie: CoupDoeil };
  /** Taux de chaque barre : à chaque modification, dans l'écran d'édition 3D. */
  readonly taux: { readonly entree: { readonly projet: ProjectParams }; readonly sortie: TauxDesPieces };
  readonly dimensionnement: {
    readonly entree: { readonly projet: ProjectParams; readonly options: Omit<OptionsDimensionnement, 'onProgres'> };
    readonly sortie: Proposition;
  };
  readonly bilan: { readonly entree: { readonly projet: ProjectParams }; readonly sortie: Bilan };
  readonly variante: {
    readonly entree: { readonly projet: ProjectParams; readonly id: IdScenario };
    readonly sortie: VarianteProposee;
  };
  readonly changements: {
    readonly entree: { readonly avant: ProjectParams; readonly apres: ProjectParams };
    readonly sortie: Changements;
  };
}

export type Tache = keyof Taches;
export type Demande = { readonly [T in Tache]: { readonly tache: T } & Taches[T]['entree'] }[Tache];

export function executer(d: Demande, onProgres: Progres): Taches[Tache]['sortie'] {
  switch (d.tache) {
    case 'coupDoeil':
      return coupDoeil(d.projet);
    case 'taux':
      return tauxDesPieces(d.projet);
    case 'dimensionnement':
      return dimensionner(d.projet, { ...d.options, onProgres });
    case 'bilan':
      return bilan(d.projet);
    case 'variante':
      return proposer(d.projet, d.id, onProgres);
    case 'changements':
      return changements(d.avant, d.apres, onProgres);
  }
}
