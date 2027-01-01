import { LAYER_STYLES, type Layer } from '../../../core/drawing/scene';
import { NOM_DU_CALQUE } from '../nommer';
import type { Planche } from '../planche';
import type { Session } from '../session';

/**
 * CALQUES DE LA PLANCHE — ceux qu'elle porte, avec le trait que chacun imprime. On en
 * cache pour atteindre ce qu'ils recouvrent, et l'on prend d'un coup tout ce que l'un
 * d'eux contient.
 */
export function Calques({ session, planche }: { session: Session; planche: Planche }): JSX.Element {
  const { masques } = planche;
  const presents = (Object.keys(LAYER_STYLES) as Layer[]).filter((l) => planche.calques.has(l));
  const basculer = (l: Layer): void => {
    const s = new Set(masques);
    if (!s.delete(l)) s.add(l);
    session.masquer(s);
  };
  if (presents.length === 0) return <p className="note">Cette planche est vide.</p>;
  return (
    <>
      <ul className="calques2d">
        {presents.map((l) => (
          <li key={l}>
            <label>
              <input type="checkbox" checked={!masques.has(l)} onChange={() => basculer(l)} />
              <Trait calque={l} />
              <span className="nom">{NOM_DU_CALQUE[l]}</span>
              <span className="compte">{planche.calques.get(l)}</span>
            </label>
            <button type="button" className="dao-mot" disabled={masques.has(l)} onClick={() => session.choisir(planche.objets.filter((x) => x.source.layer === l).map((x) => x.cle))}>
              Choisir
            </button>
          </li>
        ))}
      </ul>
      {masques.size > 0 && (
        <button type="button" className="plat" onClick={() => session.masquer(new Set())}>
          Tout afficher
        </button>
      )}
      <p className="note">Un calque décoché quitte l’écran le temps de travailler. Il s’imprime quand même.</p>
    </>
  );
}

/** Le trait du calque, tel qu'il s'imprime, deux fois et demie plus grand. */
function Trait({ calque }: { calque: Layer }): JSX.Element {
  const { width, dash } = LAYER_STYLES[calque];
  return (
    <svg width="46" height="8" viewBox="0 0 18.4 3.2" aria-hidden="true">
      <line x1="0" y1="1.6" x2="18.4" y2="1.6" stroke="currentColor" strokeWidth={width} strokeDasharray={dash.join(' ')} />
    </svg>
  );
}
