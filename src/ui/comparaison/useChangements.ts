import { useEffect, useState } from 'react';
import type { Changements } from '../../core/comparaison/taches';
import type { ProjectParams } from '../../core/model/project';
import { INTERROMPU, type Avancement } from '../enFond';
import { comparerEnFond } from './comparerEnFond';

export interface EtatDesChangements {
  readonly changements: Changements | null;
  readonly avancement: Avancement | null;
  readonly erreur: string;
}

/** Dernière comparaison, gardée : revenir à la vue ne tire pas deux dossiers de plus. */
let derniere: { cle: readonly unknown[]; changements: Changements } | null = null;

/**
 * Ce qui change entre deux états, calculé sur un autre fil.
 *
 * @param cle ce dont le résultat dépend, comparé par identité.
 */
export function useChangements(avant: ProjectParams | null, apres: ProjectParams, cle: readonly unknown[]): EtatDesChangements {
  const connue = derniere !== null && derniere.cle.length === cle.length && derniere.cle.every((x, i) => x === cle[i]);
  const [etat, setEtat] = useState<Omit<EtatDesChangements, 'changements'>>({ avancement: null, erreur: '' });

  useEffect(() => {
    if (!avant || connue) return undefined;
    setEtat({ avancement: null, erreur: '' });
    const tache = comparerEnFond('changements', { avant, apres }, (avancement) => setEtat({ avancement, erreur: '' }));
    tache.resultat.then(
      (changements) => {
        derniere = { cle, changements };
        setEtat({ avancement: null, erreur: '' });
      },
      (e: Error) => {
        if (e.message !== INTERROMPU) setEtat({ avancement: null, erreur: e.message });
      },
    );
    return tache.interrompre;
    // Les deux projets se déduisent de la clé : elle seule dit s'il faut recalculer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, cle);

  return { changements: avant && connue ? derniere!.changements : null, ...etat };
}
