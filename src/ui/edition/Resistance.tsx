import { useMemo } from 'react';
import { bilanDesTaux, type BilanDesTaux } from '../../core/checks/tauxDesPieces';
import { ratioColor } from '../../render3d/colorMaps';
import { useNavigation } from '../../state/navigation';
import { num } from '../format';
import type { Session } from './session';
import type { SuiviDesTaux } from './useTaux';

/**
 * LA RÉSISTANCE, D'UN COUP D'ŒIL : ce que la dernière modification a fait au bâtiment.
 * Un clic choisit les pièces en cause ; pour un assemblage, il ouvre sa vérification.
 */
export function Resistance({ session, suivi: { projet, aJour } }: { session: Session; suivi: SuiviDesTaux }): JSX.Element {
  const bilan = useMemo(() => bilanDesTaux(projet), [projet]);
  const setOnglet = useNavigation((s) => s.setOnglet);
  const { tombent, depassent, assemblages, pire } = bilan;
  const { texte, ids, aide } = dire(bilan, aJour);
  const couleur = tombent.length > 0 ? ratioColor(2) : pire ? ratioColor(pire.taux) : null;
  return (
    <button
      type="button"
      className={`resistance3d${aJour ? '' : ' attente'}${tombent.length + depassent.length + assemblages.length > 0 ? ' alerte' : ''}`}
      disabled={pire === null && !aJour}
      title={aide}
      onClick={() => (ids.length > 0 ? session.choisir(ids) : setOnglet('verifications'))}
    >
      {couleur !== null && <span className="pastille" style={{ background: `#${couleur.toString(16).padStart(6, '0')}` }} />}
      {texte}
    </button>
  );
}

const compter = (n: number, nom: string): string[] => (n === 0 ? [] : [`${n} ${nom}${n > 1 ? 's' : ''}`]);

/** Le mot de la barre d'état, les pièces qu'un clic choisit, et ce que dit l'infobulle. */
function dire({ tombent, depassent, assemblages, pire }: BilanDesTaux, aJour: boolean): { readonly texte: string; readonly ids: readonly string[]; readonly aide: string } {
  if (tombent.length > 0) {
    return {
      texte: tombent.length === 1 ? '1 pièce ne tient pas' : `${tombent.length} pièces ne tiennent pas`,
      ids: tombent,
      aide: 'Telles qu’elles sont dessinées, rien ne les stabilise. Cliquez pour les choisir.',
    };
  }
  if (depassent.length + assemblages.length > 0) {
    return {
      texte: `${[...compter(depassent.length, 'pièce'), ...compter(assemblages.length, 'assemblage')].join(' et ')} au-delà de 1,00`,
      ids: depassent,
      aide: depassent.length > 0 ? 'Taux de travail trop élevé. Cliquez pour choisir ces pièces.' : `${assemblages.join(', ')}. Cliquez pour ouvrir les vérifications.`,
    };
  }
  if (!pire) {
    // ⚠ Tout effacé, ou redessiné en barres que rien ne vérifie : on attendait un taux qui ne viendrait pas.
    if (aJour) return { texte: 'Aucune pièce vérifiée', ids: [], aide: 'Aucune pièce n’a de taux de travail. Cliquez pour voir pourquoi.' };
    return { texte: 'Vérification en cours…', ids: [], aide: '' };
  }
  return {
    texte: `Taux maxi ${num(pire.taux, 2)}`,
    ids: pire.ids,
    aide: pire.assemblage ? `${pire.assemblage}. Cliquez pour ouvrir les vérifications.` : 'Taux de travail de la pièce la plus chargée. Cliquez pour la choisir.',
  };
}
