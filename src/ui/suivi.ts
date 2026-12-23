import { useEffect, useState } from 'react';
import type { Demande, Taches } from '../core/fil/calculs';
import { sansEtats } from '../core/model/etats';
import type { ProjectParams } from '../core/model/project';
import { useProjetEffectif } from '../state/derived';
import { calculer, ouvrirCalculs } from './calculsEnFond';
import type { Fil } from './enFond';

/**
 * UN CALCUL QUI SUIT LES MODIFICATIONS, sur le fil de fond.
 *
 * ⚠ Un tracé enchaîne les pièces : il n'est demandé que quand la main s'arrête. D'ici là
 * l'écran garde le résultat d'avant, et `aJour` le dit. Le dernier reste en mémoire :
 * choisir une autre pièce, ou revenir sur la page, ne le refait pas.
 */
export interface Suivi<S> {
  readonly valeur: S | null;
  readonly aJour: boolean;
}

/** Ceux qui se demandent d'un projet, et de lui seul. */
type TacheSuivie = 'taux' | 'planches';

interface Rendu<S> {
  readonly cle: ProjectParams;
  readonly valeur: S;
}

let fil: Fil<Demande> | null = null;

/** @param delai temps sans modification avant de demander (ms). */
export function suivre<T extends TacheSuivie>(tache: T, delai: number): (actif: boolean) => Suivi<Taches[T]['sortie']> {
  type Sortie = Taches[T]['sortie'];
  let dernier: Rendu<Sortie> | null = null;
  let enCours: { readonly cle: ProjectParams; readonly rendu: Promise<Rendu<Sortie>> } | null = null;

  const demander = (cle: ProjectParams): Promise<Rendu<Sortie>> => {
    if (enCours?.cle === cle) return enCours.rendu;
    fil ??= ouvrirCalculs();
    const rendu = calculer(fil, tache, { projet: { ...sansEtats(cle), retouches: [] } }).then((valeur) => (dernier = { cle, valeur }));
    const demande = { cle, rendu };
    const oublier = (): void => {
      if (enCours === demande) enCours = null;
    };
    rendu.then(oublier, oublier);
    enCours = demande;
    return rendu;
  };

  return function useSuivi(actif) {
    const projet = useProjetEffectif();
    const [rendu, setRendu] = useState(dernier);
    useEffect(() => {
      if (!actif || dernier?.cle === projet) {
        setRendu(dernier);
        return undefined;
      }
      let vivant = true;
      const t = window.setTimeout(
        () => {
          // Un calcul qui échoue laisse le résultat d'avant, marqué comme tel.
          demander(projet).then((r) => vivant && setRendu(r), () => undefined);
        },
        enCours?.cle === projet ? 0 : delai,
      );
      return () => {
        vivant = false;
        window.clearTimeout(t);
      };
    }, [projet, actif]);
    return { valeur: rendu?.valeur ?? null, aJour: rendu?.cle === projet };
  };
}
