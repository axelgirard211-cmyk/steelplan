import { forwardRef, useImperativeHandle, useRef, useSyncExternalStore } from 'react';
import { LIBELLE_PLAN } from '../../core/edition3d/plan';
import { AXES_DU_BATIMENT, type Visee } from '../../core/edition3d/visee';
import { enMm } from '../../core/math/nombre';
import { ecartLisible } from '../../render3d/edition/dessin';
import type { ColorMode } from '../../render3d/colorMaps';
import { Resistance } from './Resistance';
import { vueDuProjet } from './seance';
import type { Session } from './session';
import type { SuiviDesTaux } from './useTaux';

/**
 * BARRE D'ÉTAT — où est le pointeur, ce qu'il montre, et les aides au tracé.
 *
 * ⚠ Le pointeur change soixante fois par seconde : ses coordonnées s'écrivent
 * directement dans la page, sans repasser par React.
 */
export interface Etat {
  pointer(v: Visee | null, sous: string | null): void;
}

const COULEURS: readonly (readonly [ColorMode, string])[] = [
  ['realiste', 'de l’acier'],
  ['role', 'par rôle'],
  ['profil', 'par profil'],
  ['taux', 'par taux de travail'],
];

export const BarreDEtat = forwardRef<Etat, { session: Session; suivi: SuiviDesTaux }>(function BarreDEtat({ session, suivi }, ref) {
  const { accrochage, ortho, planFixe } = useSyncExternalStore(session.ecouter, session.lire);
  const { couleurs } = useSyncExternalStore(vueDuProjet.ecouter, vueDuProjet.lire);
  const ou = useRef<HTMLSpanElement>(null);
  const ecart = useRef<HTMLSpanElement>(null);
  const quoi = useRef<HTMLSpanElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      pointer: (v, sous) => {
        const base = session.lire().demande?.base ?? null;
        if (ou.current) ou.current.textContent = v ? AXES_DU_BATIMENT.map(({ nom, axe }) => `${nom} ${enMm(axe ? v.p[axe] : 0)}`).join('   ') : '';
        if (ecart.current) ecart.current.textContent = v && base ? ecartLisible(base, v.p) : '';
        if (quoi.current) quoi.current.textContent = sous ?? '';
      },
    }),
    [session],
  );

  return (
    <div className="dao-etat">
      <div className="lecture">
        <span ref={ou} className="ou" />
        <span ref={ecart} className="ecart" />
        <span ref={quoi} className="quoi" />
      </div>
      <div className="aides">
        <Resistance session={session} suivi={suivi} />
        <button type="button" aria-pressed={accrochage} onClick={() => session.basculerAccrochage()} title="Le pointeur se prend aux bouts, aux milieux, aux angles et aux trous (F3)">
          Accrochage
        </button>
        <button type="button" aria-pressed={ortho} onClick={() => session.basculerOrtho()} title="N’aller que dans les axes du bâtiment (F8). Maj tient la direction en cours">
          Ortho
        </button>
        <button type="button" aria-pressed={planFixe !== null} onClick={() => session.lancer('plan')} title="Plan où tombe un point cliqué dans le vide">
          Plan {planFixe ? LIBELLE_PLAN[planFixe.sorte] : 'vu de face'}
        </button>
        <label>
          Couleurs{' '}
          <select value={couleurs} onChange={(e) => vueDuProjet.colorer(e.target.value as ColorMode)}>
            {COULEURS.map(([mode, nom]) => (
              <option key={mode} value={mode}>
                {nom}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
});
