import { useMemo } from 'react';
import { bilanDesTaux } from '../../core/checks/tauxDesPieces';
import { ratioColor } from '../../render3d/colorMaps';
import { num } from '../format';
import type { Session } from './session';
import type { SuiviDesTaux } from './useTaux';

/**
 * LA RÉSISTANCE, D'UN COUP D'ŒIL : ce que la dernière modification a fait au bâtiment.
 * Un clic choisit les pièces en cause.
 */
export function Resistance({ session, suivi: { taux, aJour } }: { session: Session; suivi: SuiviDesTaux }): JSX.Element {
  const { tombent, depassent, pire } = useMemo(() => bilanDesTaux(taux), [taux]);
  const [texte, ids, aide] =
    tombent.length > 0
      ? [tombent.length === 1 ? '1 pièce ne tient pas' : `${tombent.length} pièces ne tiennent pas`, tombent, 'Telles qu’elles sont dessinées, rien ne les stabilise. Cliquez pour les choisir.']
      : depassent.length > 0
        ? [depassent.length === 1 ? '1 pièce au-delà de 1,00' : `${depassent.length} pièces au-delà de 1,00`, depassent, 'Taux de travail trop élevé. Cliquez pour choisir ces pièces.']
        : pire
          ? [`Taux maxi ${num(pire.taux, 2)}`, pire.ids, 'Taux de travail de la pièce la plus chargée. Cliquez pour la choisir.']
          : ['Vérification en cours…', [], ''];
  const couleur = tombent.length > 0 ? ratioColor(2) : pire ? ratioColor(pire.taux) : null;
  return (
    <button type="button" className={`resistance3d${aJour ? '' : ' attente'}${tombent.length + depassent.length > 0 ? ' alerte' : ''}`} disabled={ids.length === 0} title={aide} onClick={() => session.choisir(ids)}>
      {couleur !== null && <span className="pastille" style={{ background: `#${couleur.toString(16).padStart(6, '0')}` }} />}
      {texte}
    </button>
  );
}
