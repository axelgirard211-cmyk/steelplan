import { useMemo, useState, useSyncExternalStore } from 'react';
import type { StructuralModel } from '../../../core/build/types';
import { blocDeplace, surSesFiles } from '../../../core/edition3d/bloc';
import { remettreSurSesFiles, rendreAuGenerateur } from '../../../core/edition3d/effacer';
import { estUnBoulon } from '../../../core/edition3d/ensemble';
import { estLeBatiment } from '../../../core/edition3d/lexique';
import { ouverturePrise } from '../../../core/edition3d/ouvertures';
import { estAjoutee, FAMILLES_DE_FICHES } from '../../../core/model/retouches3d';
import { useProjetEffectif } from '../../../state/derived';
import { Rubrique } from '../../dao/Champs';
import { Choix, usePartie } from '../../dao/Choix';
import { combien } from '../commandes/mouvoir';
import type { Session } from '../session';
import type { SuiviDesTaux } from '../useTaux';
import { FicheDesBarres } from './FicheDesBarres';
import { FicheDesBoulons, FicheDesJarrets, FicheDesSoudures, FicheDesToles } from './FichesDAssemblage';
import { FicheDOuverture } from './FicheDOuverture';
import { Ensemble } from './Ensemble';
import { ReglagesDeTrace } from './ReglagesDeTrace';
import { Retouches, useInventaire } from './Retouches';
import { groupesDe, sortesDe, trier } from './tri';

/**
 * PALETTE — les propriétés de ce qui est choisi, et la liste de ce que la main a changé.
 */
export function Palette({ session, m, suivi }: { session: Session; m: StructuralModel; suivi: SuiviDesTaux }): JSX.Element {
  const p = useProjetEffectif();
  const [onglet, setOnglet] = useState<'proprietes' | 'retouches'>('proprietes');
  const articles = useInventaire(p, m);
  const nombre = articles.reduce((s, a) => s + (a.genre.sorte === 'batiment' ? 1 : a.ids.length), 0);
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
  const groupes = useMemo(() => groupesDe(m, choisies), [m, choisies]);
  const [partie, regarder] = usePartie(groupes);
  const ids = partie?.ids ?? choisies;
  const tri = useMemo(() => trier(m, ids), [m, ids]);
  const ouverture = useMemo(() => ouverturePrise(p, m, { pieces: ids }), [p, m, ids]);

  if (choisies.length === 0) return <ReglagesDeTrace session={session} />;

  // Le bâtiment déplacé d'un bloc n'a pas changé ses pièces : on ne dit que ce qui l'a été chez elles.
  const r = surSesFiles(p, m).projet.retouches3d;
  const mene = blocDeplace(p, m) !== null && estLeBatiment(m, ids);
  const changees = ids.filter((id) => !estUnBoulon(id) && !estAjoutee(id) && FAMILLES_DE_FICHES.some((k) => r[k][id] !== undefined));
  const ajoutees = ids.filter(estAjoutee);
  const sortes = sortesDe(tri);
  const une = ids.length === 1 ? (tri.barres[0] ?? tri.toles[0] ?? tri.jarrets[0]) : undefined;
  const ou = une?.position ?? (ids.length === 1 ? tri.cordons[0]?.note : undefined);

  const fiche =
    sortes > 1 ? (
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
    );

  return (
    <>
      <header className="dao-choix">
        <Choix groupes={groupes} partie={partie} regarder={regarder} precision={une && (('assemblage' in une && une.assemblage) || une.mark) || ''} quoi="ces pièces" garder={(l) => session.choisir(l)} />
        {ou && <p>{ou}</p>}
        {ajoutees.length > 0 && <p>{ids.length === 1 ? 'Ajoutée à la main.' : ajoutees.length === ids.length ? 'Ajoutées à la main.' : `Dont ${ajoutees.length} à la main.`}</p>}
        {mene && (
          <p>
            Le bâtiment entier a été déplacé.{' '}
            <button type="button" className="dao-mot" onClick={() => void session.executer('Remettre le bâtiment sur ses files', remettreSurSesFiles)}>
              Remettre sur ses files
            </button>
          </p>
        )}
        {changees.length > 0 && (
          <p>
            {ids.length === 1 ? 'Changée à la main.' : `${changees.length} changée${changees.length > 1 ? 's' : ''} à la main.`}{' '}
            <button type="button" className="dao-mot" onClick={() => void session.executer(`Rendre ${combien(changees)} au générateur`, (q, n) => rendreAuGenerateur(q, n, changees))}>
              Rendre au générateur
            </button>
          </p>
        )}
      </header>
      {ouverture ? (
        <>
          <FicheDOuverture key={ouverture.id} session={session} o={ouverture} />
          <Rubrique titre={ids.length === 1 ? 'Pièce choisie' : 'Pièces choisies'}>{fiche}</Rubrique>
        </>
      ) : (
        fiche
      )}
    </>
  );
}
