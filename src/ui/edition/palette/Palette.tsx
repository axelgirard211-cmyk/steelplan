import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { StructuralModel } from '../../../core/build/types';
import { rendreAuGenerateur } from '../../../core/edition3d/effacer';
import { estUnBoulon } from '../../../core/edition3d/ensemble';
import { estAjoutee, FAMILLES_DE_FICHES } from '../../../core/model/retouches3d';
import { useProjetEffectif } from '../../../state/derived';
import { combien } from '../commandes/mouvoir';
import type { Session } from '../session';
import type { SuiviDesTaux } from '../useTaux';
import { FicheDesBarres } from './FicheDesBarres';
import { FicheDesBoulons, FicheDesJarrets, FicheDesSoudures, FicheDesToles } from './FichesDAssemblage';
import { Ensemble } from './Ensemble';
import { ReglagesDeTrace } from './ReglagesDeTrace';
import { Retouches, useInventaire } from './Retouches';
import { enNombre, groupesDe, sortesDe, trier } from './tri';

/**
 * PALETTE — les propriétés de ce qui est choisi, et la liste de ce que la main a changé.
 */
export function Palette({ session, m, suivi }: { session: Session; m: StructuralModel; suivi: SuiviDesTaux }): JSX.Element {
  const p = useProjetEffectif();
  const [onglet, setOnglet] = useState<'proprietes' | 'retouches'>('proprietes');
  const articles = useInventaire(p, m);
  const nombre = articles.reduce((s, a) => s + a.ids.length, 0);
  const aRevoir = m.constats.length > 0;
  return (
    <aside className="dao-palette" aria-label="Palette">
      <div className="segments" role="group" aria-label="Contenu de la palette">
        <button type="button" aria-pressed={onglet === 'proprietes'} onClick={() => setOnglet('proprietes')}>
          Propriétés
        </button>
        <button type="button" aria-pressed={onglet === 'retouches'} onClick={() => setOnglet('retouches')}>
          Retouches{nombre > 0 && ` (${nombre})`}
          {aRevoir && (
            <span className="dao-a-revoir" role="img" aria-label="à revoir" title="Le modèle n’a pas pu tenir toutes les retouches">
              ⚠
            </span>
          )}
        </button>
      </div>
      <div className="dao-palette-corps">{onglet === 'retouches' ? <Retouches session={session} m={m} articles={articles} /> : <Proprietes session={session} m={m} suivi={suivi} />}</div>
    </aside>
  );
}

function Proprietes({ session, m, suivi }: { session: Session; m: StructuralModel; suivi: SuiviDesTaux }): JSX.Element {
  useSyncExternalStore(session.ecouter, session.lire);
  const p = useProjetEffectif();
  const choisies = session.selection();
  const [partie, setPartie] = useState('');
  const groupes = useMemo(() => groupesDe(m, choisies), [m, choisies]);
  const groupe = groupes.length > 1 ? groupes.find((g) => g.nom === partie) : undefined;
  const ids = groupe?.ids ?? choisies;
  const tri = useMemo(() => trier(m, ids), [m, ids]);
  // Une autre sélection : la partie que l'on regardait n'y est peut-être plus.
  useEffect(() => {
    if (partie !== '' && !groupes.some((g) => g.nom === partie)) setPartie('');
  }, [groupes, partie]);

  if (choisies.length === 0) return <ReglagesDeTrace session={session} />;

  const r = p.retouches3d;
  const changees = ids.filter((id) => !estUnBoulon(id) && !estAjoutee(id) && FAMILLES_DE_FICHES.some((k) => r[k][id] !== undefined));
  const ajoutees = ids.filter(estAjoutee);
  const sortes = sortesDe(tri);
  const [seul] = ids.length === 1 ? groupes : [];
  const une = seul ? (tri.barres[0] ?? tri.toles[0] ?? tri.jarrets[0]) : undefined;

  return (
    <>
      <header className="dao-choix">
        {seul ? (
          <h3>
            {seul.nom}
            {une && ` ${('assemblage' in une && une.assemblage) || une.mark}`}
          </h3>
        ) : groupes.length === 1 ? (
          <h3>{enNombre(groupes[0]?.nom ?? '', choisies.length)}</h3>
        ) : (
          <label>
            <span className="visually-hidden">Partie de la sélection</span>
            <select value={partie} onChange={(e) => setPartie(e.target.value)}>
              <option value="">Toute la sélection ({choisies.length})</option>
              {groupes.map((g) => (
                <option key={g.nom} value={g.nom}>
                  {enNombre(g.nom, g.ids.length)}
                </option>
              ))}
            </select>
          </label>
        )}
        {une && <p>{une.position}</p>}
        {groupe && (
          <button type="button" className="dao-mot" onClick={() => session.choisir(groupe.ids)}>
            Ne garder que ces pièces
          </button>
        )}
        {ajoutees.length > 0 && <p>{ids.length === 1 ? 'Ajoutée à la main.' : ajoutees.length === ids.length ? 'Ajoutées à la main.' : `Dont ${ajoutees.length} à la main.`}</p>}
        {changees.length > 0 && (
          <p>
            {ids.length === 1 ? 'Changée à la main.' : `${changees.length} changées à la main.`}{' '}
            <button type="button" className="dao-mot" onClick={() => void session.executer(`Rendre ${combien(changees)} au générateur`, (q) => rendreAuGenerateur(q, changees))}>
              Rendre au générateur
            </button>
          </p>
        )}
      </header>
      {sortes > 1 ? (
        <Ensemble session={session} ids={ids} tri={tri} />
      ) : tri.barres.length > 0 ? (
        <FicheDesBarres session={session} m={m} l={tri.barres} suivi={suivi} />
      ) : tri.toles.length > 0 ? (
        <FicheDesToles session={session} m={m} l={tri.toles} />
      ) : tri.jarrets.length > 0 ? (
        <FicheDesJarrets session={session} m={m} l={tri.jarrets} />
      ) : tri.boulons.length > 0 ? (
        <FicheDesBoulons session={session} m={m} l={tri.boulons} />
      ) : (
        <FicheDesSoudures session={session} m={m} l={tri.cordons} />
      )}
    </>
  );
}
