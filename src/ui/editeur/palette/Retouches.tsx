import { combien } from '../commandes/mouvoir';
import { Rubrique } from '../../dao/Champs';
import { enNombre } from '../../dao/valeurs';
import type { Article, Changement, Etat, Inventaire } from '../inventaire';
import { natureDe, nommer } from '../nommer';
import type { Planche } from '../planche';
import type { Session } from '../session';

/**
 * CE QUE LA MAIN A CHANGÉ SUR LA PLANCHE. Le plan suit toujours le modèle : cette liste
 * dit ce qui s'en écarte, et permet d'y revenir objet par objet.
 */
const NOM: Readonly<Record<Changement, string>> = {
  place: 'déplacé',
  forme: 'forme',
  texte: 'texte',
  hauteur: 'hauteur du texte',
  calque: 'calque',
  morceaux: 'en morceaux',
};

const PARTIES: readonly { readonly etat: Exclude<Etat, 'a-revoir'>; readonly titre: string }[] = [
  { etat: 'trace', titre: 'Tracé' },
  { etat: 'change', titre: 'Changé' },
  { etat: 'efface', titre: 'Effacé' },
];

interface Props {
  readonly session: Session;
  /** La planche retouchée, tous calques affichés. */
  readonly planche: Planche;
  readonly inventaire: Inventaire;
}

export function Retouches({ session, planche, inventaire: { articles, sansObjet } }: Props): JSX.Element {
  const ajoutee = planche.sheet.kind === 'ajoutee';
  if (articles.length === 0 && sansObjet === 0)
    return ajoutee ? <p className="note">Cette planche est encore blanche. Ce que vous y tracerez ou y collerez s’inscrira ici.</p> : <p className="note">Aucune retouche : cette planche est celle que le modèle dessine. Ce que vous y tracerez, changerez ou effacerez s’inscrira ici, et pourra être défait objet par objet.</p>;

  const montrer = (cles: readonly string[]): void => {
    const { masques } = session.lire();
    const portent = new Set(cles.flatMap((cle) => planche.element(cle)?.source.layer ?? []));
    if ([...masques].some((l) => portent.has(l))) session.masquer(new Set([...masques].filter((l) => !portent.has(l))));
    session.choisir(cles);
    session.vue.cadrer(cles);
  };
  const effacer = (cles: readonly string[]): void => void session.ecrire(`Effacer ${combien(cles)}`, planche.avecLeurFond(cles).map((x) => ({ cle: x.cle, par: [] })));

  const liste = (l: readonly Article[]): JSX.Element => (
    <ul className="dao-articles">
      {l.map((a) => (
        <li key={`${a.etat}${a.exemple.kind}${a.changements.join()}`}>
          <p>
            <strong>{a.nombre === 1 ? nommer(a.exemple) : enNombre(natureDe(a.exemple), a.nombre)}</strong>
            {a.changements.length > 0 && <span> {a.changements.map((c) => NOM[c]).join(', ')}</span>}
          </p>
          {a.cles.length > 0 && (
            <button type="button" className="dao-mot" onClick={() => montrer(a.cles)}>
              Montrer
            </button>
          )}
          {a.origines.length > 0 ? (
            <button type="button" className="dao-mot" onClick={() => session.remettre(a.origines)}>
              Remettre
            </button>
          ) : (
            <button type="button" className="dao-mot" onClick={() => effacer(a.cles)}>
              Effacer
            </button>
          )}
        </li>
      ))}
    </ul>
  );

  const aRevoir = articles.filter((a) => a.etat === 'a-revoir');
  return (
    <>
      {(aRevoir.length > 0 || sansObjet > 0 || planche.depassee) && (
        <Rubrique titre="À revoir">
          {planche.depassee && <p className="note">Le modèle a changé depuis que vous avez dessiné cette planche, et ce qu’elle porte ne le suit pas. Comparez-la aux autres avant de l’envoyer.</p>}
          {aRevoir.length > 0 && (
            <>
              <p className="note a-revoir">Le modèle a changé sous ces retouches. Elles sont en violet sur la planche : vérifiez qu’elles y ont encore leur place, et que les cotes disent encore vrai.</p>
              {liste(aRevoir)}
            </>
          )}
          {sansObjet > 0 && <p className="note">{sansObjet === 1 ? 'Un effacement n’a plus d’objet' : `${sansObjet} effacements n’ont plus d’objet`} : ce qui était effacé n’est plus sur la planche.</p>}
          <button type="button" className="plat" onClick={() => session.verifier()}>
            Marquer comme vérifié
          </button>
        </Rubrique>
      )}
      {PARTIES.map(({ etat, titre }) => {
        const l = articles.filter((a) => a.etat === etat);
        return l.length === 0 ? null : (
          <Rubrique key={etat} titre={titre}>
            {liste(l)}
          </Rubrique>
        );
      })}
      <button type="button" className="plat" onClick={() => session.repartirDeZero()} title="Tout ce que la main a fait sur cette planche s’en va. Ctrl+Z le rend.">
        {ajoutee ? 'Vider la planche' : 'Revenir à la planche générée'}
      </button>
    </>
  );
}
