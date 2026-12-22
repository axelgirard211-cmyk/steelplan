import { ratioColor } from '../../../render3d/colorMaps';
import { num } from '../../format';
import type { SuiviDesTaux } from '../useTaux';
import { enTete } from '../session';
import { Rubrique } from './Champs';

/**
 * TAUX DE TRAVAIL des barres choisies : celui de la plus chargée, et ce qui la gouverne.
 *
 * Il suit chaque modification avec un temps de retard : entre-temps, le chiffre reste,
 * et l'on dit qu'il est d'avant.
 */
export function Taux({ ids, suivi: { taux, aJour } }: { ids: readonly string[]; suivi: SuiviDesTaux }): JSX.Element {
  const lus = ids.flatMap((id) => taux[id] ?? []);
  const pire = lus.reduce<(typeof lus)[number] | null>((a, b) => (b.taux !== null && b.taux > (a?.taux ?? -1) ? b : a), null);
  const sans = lus.filter((x) => x.taux === null).length;
  return (
    <Rubrique titre="Vérification">
      <p className={aJour ? 'taux3d' : 'taux3d attente'}>
        {pire && pire.taux !== null ? (
          <>
            <span className="pastille" style={{ background: `#${ratioColor(pire.taux).toString(16).padStart(6, '0')}` }} />
            <strong>{num(pire.taux, 2)}</strong> {pire.note}
            {ids.length > 1 && ', pour la plus chargée'}
          </>
        ) : lus.length > 0 ? (
          `Non vérifiée. ${enTete(lus[0]?.note ?? '')}`
        ) : (
          'Calcul en cours…'
        )}
      </p>
      {pire !== null && sans > 0 && <p className="note">{sans === 1 ? 'Une pièce choisie n’est pas vérifiée.' : `${sans} pièces choisies ne sont pas vérifiées.`}</p>}
      {!aJour && lus.length > 0 && <p className="note">Avant la dernière modification ; le calcul se refait.</p>}
    </Rubrique>
  );
}
