import { useMemo } from 'react';
import { suivre } from '../../core/drawing/suiviDesRetouches';
import { useNavigation } from '../../state/navigation';
import { oublierLesRetouches } from '../editeur/depot';
import { useDossier } from '../useDossier';

/**
 * À REVOIR AVANT D'IMPRIMER — les planches retouchées à la main que le modèle a changées depuis,
 * et celles qu'il n'a plus. Rien, tant que tout est à sa place.
 */
export function ARevoirAvantDImprimer(): JSX.Element | null {
  const { dossier, retouches } = useDossier();
  const { planches, orphelines } = useMemo(() => suivre(dossier, retouches), [dossier, retouches]);
  const revoir = useNavigation((s) => s.revoirEn2d);
  if (planches.length + orphelines.length === 0) return null;
  return (
    <section className="revoir-avant" aria-label="À revoir avant d’imprimer">
      {planches.length > 0 && (
        <>
          <h3>À revoir avant d’imprimer</h3>
          <p className="note">Le modèle a changé depuis que vous avez retouché {planches.length === 1 ? 'cette planche' : 'ces planches'} : une cote peut ne plus dire vrai, un texte ne plus être à sa place.</p>
          <ul>
            {planches.map(({ sheet, nombre }) => (
              <li key={sheet.id}>
                <span>{sheet.titre}</span>
                <span className="compte">{sheet.kind === 'ajoutee' ? 'dessinée à la main' : nombre === 1 ? '1 retouche' : `${nombre} retouches`}</span>
                <button type="button" className="plat" onClick={() => revoir(sheet.id)}>
                  Revoir
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {orphelines.length > 0 && (
        <>
          <h3>{orphelines.length === 1 ? 'Retouchée, mais plus au dossier' : 'Retouchées, mais plus au dossier'}</h3>
          <p className="note">Le modèle ne donne plus {orphelines.length === 1 ? 'cette planche. Vos retouches sont gardées : elles reviendront avec elle.' : 'ces planches. Vos retouches sont gardées : elles reviendront avec elles.'}</p>
          <ul>
            {orphelines.map((r) => (
              <li key={r.planche}>
                <span>{r.titre ?? r.planche}</span>
                <span className="compte" />
                <button type="button" className="plat" onClick={() => oublierLesRetouches(r)} title="Ctrl+Z les rend">
                  Oublier
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
