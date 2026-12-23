import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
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

/** Où est le pointeur ; et, depuis le dernier point, le chemin parcouru en vrai. */
function ouEstCe(session: Session, v: Visee2d): string {
  const { demande } = session.lire();
  const place = `X ${enMm(v.p.x)}   Y ${enMm(v.p.y)}`;
  if (!demande?.base) return place;
  const { x, y } = session.planche().regle.chemin(demande.base, v.p, demande.lieu);
  return `${place}      ΔX ${enMm(x)} · ΔY ${enMm(y)}`;
}

/** L'échelle à laquelle on y lit les mesures ; sans pointeur, celle du cartouche. */
function aQuelleEchelle(session: Session, v: Visee2d | null): string {
  const { sheet, regle } = session.planche();
  const { demande } = session.lire();
  const { echelle, sansEchelle } = v ? regle.annonce(demande?.lieu ?? demande?.base ?? v.p) : sheet;
  return sansEchelle ? 'Vue sans échelle' : `Échelle 1:${enMm(echelle)}`;
}

export const BarreDEtat = forwardRef<Etat, { session: Session }>(function BarreDEtat({ session }, ref) {
  const { accrochage, ortho } = useSyncExternalStore(session.ecouter, session.lire);
  const { sheet } = session.planche();
  const ou = useRef<HTMLSpanElement>(null);
  const quoi = useRef<HTMLSpanElement>(null);
  const laquelle = useRef<HTMLSpanElement>(null);

  useImperativeHandle(
    ref,
    () => ({
      pointer: (v) => {
        if (ou.current) ou.current.textContent = v ? ouEstCe(session, v) : '';
        if (quoi.current) quoi.current.textContent = v?.sous ? nommer(v.sous.source) : '';
        if (laquelle.current) laquelle.current.textContent = aQuelleEchelle(session, v);
      },
    }),
    [session],
  );
  useLayoutEffect(() => {
    if (laquelle.current) laquelle.current.textContent = aQuelleEchelle(session, null);
  }, [session, sheet]);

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
      <span ref={laquelle} className="echelle" title="Celle de la vue où est le pointeur. Ce qui se tape est en millimètres réels, et s’y ramène au papier." />
    </div>
  );
});
