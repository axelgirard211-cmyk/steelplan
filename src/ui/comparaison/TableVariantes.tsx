import type { Bilan } from '../../core/comparaison/bilan';
import { resumerParametres, type ParametreModifie } from '../../core/comparaison/parametres';
import { formatDate } from '../../core/drawing/layout';
import { ChampTexte } from '../champs';
import { ecart, groupes, verdict, type LigneDuBilan } from './lignesDuBilan';
import type { EtatDuBilan } from './useBilans';

export interface Colonne {
  readonly id: string;
  readonly nom: string;
  /** Jour où elle a été mise de côté ; vide pour l'état en cours. */
  readonly date: string;
  readonly etat: EtatDuBilan;
  /** Ce qui la distingue de l'état en cours. */
  readonly differences: readonly ParametreModifie[];
}

export interface ActionsDeVariante {
  readonly renommer: (id: string, nom: string) => void;
  readonly passerA: (id: string) => void;
  readonly supprimer: (id: string) => void;
  /** Reprend profils et assemblages d'une variante qui ne tient plus. */
  readonly redimensionner: (id: string) => void;
  readonly mettreDeCote: () => void;
}

export const EN_COURS = 'en-cours';

/**
 * Les solutions CÔTE À CÔTE : une colonne chacune, l'état en cours d'abord.
 *
 * L'écart se lit toujours par rapport à lui. La moins chère et la plus légère
 * sont dites en tête — mais seulement parmi celles qui tiennent : un ouvrage en
 * défaut est souvent le moins cher, et ce n'est pas un prix.
 */
export function TableVariantes({ colonnes, actions, figeable }: { colonnes: readonly Colonne[]; actions: ActionsDeVariante; figeable: string }): JSX.Element {
  const bilans = colonnes.map((c) => c.etat.bilan).filter((b): b is Bilan => b !== null);
  const reference = colonnes.find((c) => c.id === EN_COURS)?.etat.bilan ?? null;
  const [moinsCher, plusLeger] = [gagnant(colonnes, (b) => b.prix), gagnant(colonnes, (b) => b.masseKg)];

  return (
    <div className="comparatif-enveloppe">
      <table className="comparatif">
        <thead>
          <tr>
            <th scope="col" className="critere">
              <span className="visually-hidden">Critère</span>
            </th>
            {colonnes.map((c) => (
              <th key={c.id} scope="col" className={c.id === EN_COURS ? 'en-cours' : undefined}>
                <EnTete c={c} actions={actions} figeable={figeable} moinsCher={c.id === moinsCher} plusLeger={c.id === plusLeger} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Vérification</th>
            {colonnes.map((c) => (
              <td key={c.id}>
                <Verdict etat={c.etat} />
                {c.id !== EN_COURS && c.etat.bilan && c.etat.bilan.erreurs.length === 0 && verdict(c.etat.bilan).ton === 'erreur' && (
                  <button type="button" className="lien" onClick={() => actions.redimensionner(c.id)} title="Règle profils et assemblages au plus léger qui tient">
                    Redimensionner
                  </button>
                )}
              </td>
            ))}
          </tr>
        </tbody>
        {groupes(bilans).map((g) => (
          <tbody key={g.titre}>
            <tr className="titre">
              <th scope="colgroup" colSpan={colonnes.length + 1}>
                <span>{g.titre}</span>
              </th>
            </tr>
            {g.lignes.map((l) => (
              <tr key={l.nom} className={l.barre ? 'cle' : undefined}>
                <th scope="row">{l.nom}</th>
                {colonnes.map((c) => (
                  <Cellule key={c.id} l={l} bilan={c.etat.bilan} reference={c.id === EN_COURS ? null : reference} bilans={bilans} />
                ))}
              </tr>
            ))}
          </tbody>
        ))}
        {colonnes.length > 1 && (
          <tbody>
            <tr className="titre">
              <th scope="colgroup" colSpan={colonnes.length + 1}>
                <span>Ce qui la distingue de l’état en cours</span>
              </th>
            </tr>
            <tr className="differences">
              <th scope="row">Réglages</th>
              {colonnes.map((c) => (
                <td key={c.id}>{c.id === EN_COURS ? '—' : <Differences l={c.differences} />}</td>
              ))}
            </tr>
          </tbody>
        )}
      </table>
    </div>
  );
}

function EnTete({ c, actions, figeable, moinsCher, plusLeger }: { c: Colonne; actions: ActionsDeVariante; figeable: string; moinsCher: boolean; plusLeger: boolean }): JSX.Element {
  const enCours = c.id === EN_COURS;
  return (
    <div className="entete-variante">
      <span className="statut">{enCours ? 'État en cours' : `Mise de côté le ${formatDate(c.date)}`}</span>
      <ChampTexte valeur={c.nom} onChange={(v) => actions.renommer(c.id, v)} largeur="100%" placeholder="Nommer cette solution" precision={enCours ? 'Nom de l’état en cours' : 'Nom de la variante'} />
      <span className="marques">
        {moinsCher && <span className="marque-gagnant">la moins chère</span>}
        {plusLeger && <span className="marque-gagnant">la plus légère</span>}
      </span>
      <span className="actions">
        {enCours ? (
          <button type="button" className="plat" onClick={actions.mettreDeCote} disabled={figeable !== ''} title={figeable || 'Garde une copie de l’état présent, pour essayer autre chose à côté'}>
            Garder une copie
          </button>
        ) : (
          <>
            <button type="button" className="plat" onClick={() => actions.passerA(c.id)} disabled={figeable !== ''} title={figeable || 'Cette variante devient l’état en cours ; celui-ci prend sa place'}>
              Passer à celle-ci
            </button>
            <button type="button" className="plat" onClick={() => actions.supprimer(c.id)} title="Retire la variante du projet (Ctrl + Z la rend)">
              Retirer
            </button>
          </>
        )}
      </span>
    </div>
  );
}

function Verdict({ etat }: { etat: EtatDuBilan }): JSX.Element {
  if (etat.erreur) return <span className="pastille-onglet erreur" title={etat.erreur}>Calcul impossible</span>;
  if (!etat.bilan) return <span className="note">Calcul en cours…</span>;
  const v = verdict(etat.bilan);
  return (
    <>
      <span className={`pastille-onglet ${v.ton}`} title={etat.bilan.erreurs.join(' ')}>
        {v.texte}
      </span>
      {etat.enCours && <span className="note"> mise à jour…</span>}
      {etat.bilan.erreurs.length > 0 && <p className="note">{etat.bilan.erreurs[0]}</p>}
    </>
  );
}

function Cellule({ l, bilan, reference, bilans }: { l: LigneDuBilan; bilan: Bilan | null; reference: Bilan | null; bilans: readonly Bilan[] }): JSX.Element {
  if (!bilan || (bilan.erreurs.length > 0 && bilan.profils.length === 0 && l.mesure)) return <td className="vide">—</td>;
  const e = reference && reference.erreurs.length === 0 && bilan.erreurs.length === 0 ? ecart(l, bilan, reference) : null;
  const maxi = l.barre && l.mesure ? Math.max(...bilans.map(l.mesure)) : 0;
  return (
    <td>
      {l.valeur(bilan)}
      {e && <span className={`ecart ${e.ton}`}>{e.texte}</span>}
      {l.mesure && maxi > 0 && (
        <span className="jauge" aria-hidden="true">
          <span style={{ width: `${(l.mesure(bilan) / maxi) * 100}%` }} />
        </span>
      )}
    </td>
  );
}

function Differences({ l }: { l: readonly ParametreModifie[] }): JSX.Element {
  if (l.length === 0) return <>Aucun réglage</>;
  const courts = 3;
  if (l.length <= courts) return <>{resumerParametres(l, courts)}</>;
  return (
    <details>
      <summary>{resumerParametres(l, courts)}</summary>
      <ul>
        {l.slice(courts).map((x) => (
          <li key={x.chemin}>{resumerParametres([x], 1)}</li>
        ))}
      </ul>
    </details>
  );
}

/** La colonne qui a la plus petite valeur, parmi celles qui tiennent ; vide s'il n'y a rien à départager. */
function gagnant(colonnes: readonly Colonne[], mesure: (b: Bilan) => number): string {
  const tiennent = colonnes.filter((c) => c.etat.bilan !== null && verdict(c.etat.bilan).ton === 'ok');
  if (tiennent.length < 2) return '';
  return tiennent.reduce((a, c) => (mesure(c.etat.bilan!) < mesure(a.etat.bilan!) ? c : a)).id;
}
