import { forwardRef, useImperativeHandle, useRef, useSyncExternalStore } from 'react';
import type { Pt } from '../../core/drawing/scene';
import { enMm } from '../../core/math/nombre';
import type { Visee2d } from './commandes/index';
import { nommer } from './nommer';
import type { Session } from './session';

/**
 * BARRE D'ÉTAT D'UNE PLANCHE — où est le pointeur sur la feuille, ce qu'il montre, et
 * les aides au tracé.
 *
 * ⚠ Le pointeur change soixante fois par seconde : ses coordonnées s'écrivent
 * directement dans la page, sans repasser par React.
 */
export interface Etat {
  pointer(v: Visee2d | null): void;
}

/** Le chemin parcouru depuis le dernier point, en vrai. */
const ecartLisible = (a: Pt, b: Pt, echelle: number): string => `ΔX ${enMm((b.x - a.x) * echelle)} · ΔY ${enMm((b.y - a.y) * echelle)}`;

export const BarreDEtat = forwardRef<Etat, { session: Session }>(function BarreDEtat({ session }, ref) {
  const { accrochage, ortho } = useSyncExternalStore(session.ecouter, session.lire);
  const { echelle } = session.planche().sheet;
  const ou = useRef<HTMLSpanElement>(null);
  const quoi = useRef<HTMLSpanElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      pointer: (v) => {
        const k = session.planche().sheet.echelle;
        const base = session.lire().demande?.base;
        if (ou.current) ou.current.textContent = v ? [`X ${enMm(v.p.x)}   Y ${enMm(v.p.y)}`, base ? ecartLisible(base, v.p, k) : ''].filter(Boolean).join('      ') : '';
        if (quoi.current) quoi.current.textContent = v?.sous ? nommer(v.sous.source, k) : '';
      },
    }),
    [session],
  );

  return (
    <div className="dao-etat">
      <span ref={ou} className="ou" title="Sur la feuille, depuis son coin bas gauche, en mm papier. Les écarts depuis le dernier point sont en mm réels." />
      <span ref={quoi} className="quoi" />
      <button type="button" aria-pressed={accrochage} onClick={() => session.basculerAccrochage()} title="Le pointeur se prend aux bouts, aux milieux, aux centres et aux croisements (F3)">
        Accrochage
      </button>
      <button type="button" aria-pressed={ortho} onClick={() => session.basculerOrtho()} title="N’aller qu’à l’horizontale et à la verticale (F8). Maj tient la direction en cours">
        Ortho
      </button>
      <span className="echelle" title="Ce qui se tape est en millimètres réels, ramenés au papier par cette échelle">
        Échelle 1:{echelle}
      </span>
    </div>
  );
});
