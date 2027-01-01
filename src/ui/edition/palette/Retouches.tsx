import { useMemo } from 'react';
import type { Constat, StructuralModel } from '../../../core/build/types';
import type { Retouche } from '../../../core/edition3d/carnet';
import { effacerTout } from '../../../core/edition3d/ensemble';
import { remettreSurSesFiles, rendreAuGenerateur, toutRendre } from '../../../core/edition3d/effacer';
import { inventaire, nettoyer, sansObjet, type Article, type Changement } from '../../../core/edition3d/inventaire';
import { lexique } from '../../../core/edition3d/lexique';
import type { ProjectParams } from '../../../core/model/project';
import { nomDuGenre } from '../nommer';
import { vueDuProjet } from '../seance';
import { enPhrase } from '../../format';
import type { Session } from '../session';
import { Rubrique } from '../../dao/Champs';
import { enNombre } from '../../dao/valeurs';

/**
 * CE QUE LA MAIN A CHANGÉ, et ce que le modèle n'a pas pu tenir.
 *
 * Le projet se règle toujours par ses paramètres : cette liste dit ce qui s'en écarte,
 * et permet d'y revenir pièce par pièce.
 */
const NOM: Readonly<Record<Changement, string>> = {
  place: 'place',
  profil: 'profil',
  nuance: 'nuance',
  coupe: 'coupe',
  grugeage: 'grugeage',
  percage: 'trous',
  contour: 'contour',
  epaisseur: 'épaisseur',
  dimensions: 'dimensions',
  soudure: 'soudure',
};

const PARTIES: readonly { readonly etat: Article['etat']; readonly titre: string }[] = [
  { etat: 'ajoutee', titre: 'Ajouté' },
  { etat: 'changee', titre: 'Changé' },
  { etat: 'effacee', titre: 'Effacé' },
];

export function Retouches({ session, m, articles }: { session: Session; m: StructuralModel; articles: readonly Article[] }): JSX.Element {
  const remarques = useMemo(() => regrouper(m.constats), [m]);
  const faire = (libelle: string, f: (q: ProjectParams, n: StructuralModel) => Retouche): void => void session.executer(libelle, f);
  if (articles.length === 0 && remarques.length === 0)
    return <p className="note">Aucune retouche : le modèle est celui que donnent les paramètres du projet. Ce que vous ajouterez, changerez ou effacerez ici s’y inscrira, et pourra être défait pièce par pièce.</p>;

  const montrer = (ids: readonly string[]): void => {
    vueDuProjet.toutAfficher();
    session.choisir(ids);
    vueDuProjet.cadrer(ids);
  };

  return (
    <>
      {remarques.length > 0 && (
        <Rubrique titre="À revoir">
          <ul className="dao-articles">
            {remarques.map(({ message, pieces }) => {
              const la = pieces.filter((id) => existe(m, id));
              return (
                <li key={message}>
                  <p>
                    {enPhrase(message)}
                    {pieces.length > 1 && ` (${pieces.length} pièces)`}
                  </p>
                  {la.length > 0 && (
                    <button type="button" className="dao-mot" onClick={() => montrer(la)}>
                      Montrer
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {m.constats.some(sansObjet) && (
            <button type="button" className="plat" onClick={() => faire('Retirer les retouches sans objet', nettoyer)}>
              Retirer les retouches sans objet
            </button>
          )}
        </Rubrique>
      )}
      {PARTIES.map(({ etat, titre }) => {
        const l = articles.filter((a) => a.etat === etat);
        if (l.length === 0) return null;
        return (
          <Rubrique key={etat} titre={titre}>
            <ul className="dao-articles">
              {l.map((a) => (
                <Ligne key={`${a.ids[0]}|${a.ids.length}`} a={a} montrer={() => montrer(a.ids)} faire={faire} />
              ))}
            </ul>
          </Rubrique>
        );
      })}
      {articles.some((a) => a.etat !== 'ajoutee') && (
        <button type="button" className="plat" onClick={() => faire('Tout rendre au générateur', toutRendre)} title="Les pièces changées ou effacées redeviennent celles du projet. Les pièces ajoutées restent.">
          Tout rendre au générateur
        </button>
      )}
    </>
  );
}

function Ligne({ a, montrer, faire }: { a: Article; montrer(): void; faire(libelle: string, f: (q: ProjectParams, n: StructuralModel) => Retouche): void }): JSX.Element {
  const entier = a.genre.sorte === 'batiment';
  const nom = entier ? nomDuGenre(a.genre) : enNombre(nomDuGenre(a.genre), a.ids.length);
  return (
    <li>
      <p>
        <strong>{nom}</strong>
        {a.changements.length > 0 && <span> {a.changements.map((c) => NOM[c]).join(', ')}</span>}
      </p>
      {a.etat !== 'effacee' && a.genre.sorte !== 'perdue' && (
        <button type="button" className="dao-mot" onClick={montrer}>
          Montrer
        </button>
      )}
      {entier ? (
        <button type="button" className="dao-mot" onClick={() => faire('Remettre le bâtiment sur ses files', remettreSurSesFiles)}>
          Remettre sur ses files
        </button>
      ) : a.etat === 'ajoutee' ? (
        <button type="button" className="dao-mot" onClick={() => faire(`Effacer : ${nom}`, (q, n) => effacerTout(q, n, a.ids))}>
          Effacer
        </button>
      ) : (
        <button type="button" className="dao-mot" onClick={() => faire(`${a.etat === 'effacee' ? 'Remettre' : 'Rendre au générateur'} : ${nom}`, (q, n) => rendreAuGenerateur(q, n, a.ids))}>
          {a.etat === 'effacee' ? 'Remettre' : 'Rendre'}
        </button>
      )}
    </li>
  );
}

const existe = (m: StructuralModel, id: string): boolean => {
  const lx = lexique(m);
  return lx.barres.has(id) || lx.toles.has(id) || lx.jarrets.has(id) || lx.cordons.has(id);
};

/** La même remarque sur vingt pièces ne se lit qu'une fois. */
function regrouper(l: readonly Constat[]): { readonly message: string; readonly pieces: readonly string[] }[] {
  const out = new Map<string, Set<string>>();
  for (const { message, piece } of l) out.set(message, (out.get(message) ?? new Set()).add(piece));
  return [...out].map(([message, s]) => ({ message, pieces: [...s] }));
}

/** L'inventaire et les remarques de ce projet : pour l'onglet, qui les compte. */
export function useInventaire(p: ProjectParams, m: StructuralModel): readonly Article[] {
  return useMemo(() => inventaire(p, m), [p, m]);
}
