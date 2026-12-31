import { useEffect, useState } from 'react';
import type { CoupDoeil } from '../core/comparaison/coupDoeil';
import type { Demande } from '../core/fil/calculs';
import { sansEtats } from '../core/model/etats';
import type { ProjectParams } from '../core/model/project';
import { projetEffectif } from '../state/derived';
import { useProjectStore } from '../state/store';
import { calculer, ouvrirCalculs } from './calculsEnFond';
import type { Fil } from './enFond';

/**
 * L'ÉTAT DU PROJET, d'un coup d'œil — ce que montrent les onglets.
 *
 * Ce qu'un projeteur se demande à tout moment : ma saisie est-elle valide ? Le
 * bâtiment tient-il ? Combien pèse-t-il, combien coûte-t-il ? Les réponses
 * existaient, dispersées dans trois onglets ; elles suivent maintenant la
 * saisie, sur les onglets eux-mêmes.
 *
 * ⚠ Calculé sur un AUTRE FIL. Vérifications et métré attendaient bien la fin de
 * la frappe, mais tombaient alors sur le fil de l'interface : sur un poste lent,
 * le champ suivant restait sourd le temps d'un calcul que personne n'attendait.
 */
export interface EtatDuProjet extends CoupDoeil {
  readonly erreurs: number;
  readonly avertissements: number;
}

/** Une rafale de saisies — la flèche d'un champ tenue enfoncée — ne demande qu'un calcul. */
const DELAI = 150;

/** Dernier état calculé : les étapes de l’en-tête le partagent, et rouvrir la page le retrouve. */
let dernier: { cle: ProjectParams; valeur: CoupDoeil } | null = null;

let fil: Fil<Demande> | null = null;
let enVol = false;
/** Saisie arrivée pendant un calcul. Une seule : les intermédiaires n'intéressent plus personne. */
let enAttente: (() => void) | null = null;

function demander(cle: ProjectParams, projet: ProjectParams, rendre: (v: CoupDoeil) => void): void {
  if (enVol) {
    enAttente = () => demander(cle, projet, rendre);
    return;
  }
  enVol = true;
  fil ??= ouvrirCalculs();
  calculer(fil, 'coupDoeil', { projet })
    .then((valeur) => {
      dernier = { cle, valeur };
      rendre(valeur);
    })
    // Un calcul qui échoue laisse l'état précédent : les onglets ne mentent
    // pas, ils attendent la prochaine saisie valide.
    .catch(() => undefined)
    .finally(() => {
      enVol = false;
      const suivante = enAttente;
      enAttente = null;
      suivante?.();
    });
}

export function useEtatDuProjet(): EtatDuProjet | null {
  const project = useProjectStore((s) => s.project);
  const issues = useProjectStore((s) => s.issues);
  const [valeur, setValeur] = useState<CoupDoeil | null>(dernier?.valeur ?? null);

  useEffect(() => {
    if (dernier?.cle === project) {
      setValeur(dernier.valeur);
      return undefined;
    }
    let vivant = true;
    const t = window.setTimeout(() => {
      // Le dernier ouvrage valide, aux prix de la saisie : une grille corrigée se voit tout de suite.
      const projet = { ...sansEtats(projetEffectif(project)), prix: project.prix, retouches: [] };
      demander(project, projet, (v) => {
        if (vivant) setValeur(v);
      });
    }, DELAI);
    return () => {
      vivant = false;
      window.clearTimeout(t);
    };
  }, [project]);

  if (!valeur) return null;
  return {
    ...valeur,
    erreurs: issues.filter((i) => i.level === 'erreur').length,
    avertissements: issues.filter((i) => i.level === 'avertissement').length,
  };
}
