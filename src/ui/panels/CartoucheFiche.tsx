import { formatDate } from '../../core/drawing/layout';
import type { ProjectMeta, Revision } from '../../core/model/project';
import { useNavigation } from '../../state/navigation';
import { useProjectStore } from '../../state/store';
import { ChampTexte } from '../champs';
import { useDiffusion } from '../comparaison/useDiffusion';

/**
 * CARTOUCHE ET INDICES.
 *
 * ⚠⚠ Aucun de ces champs n'était modifiable. Tout le dossier sortait avec
 * « Nouveau projet », client « — », dessiné par « — », indice A pour l'éternité,
 * et le seul moyen d'y écrire était d'ouvrir le fichier à la main. Un dossier de
 * cinquante planches dont le cartouche ne dit ni pour qui ni par qui ne part pas
 * chez un client.
 *
 * L'historique des indices suit la règle du métier : on INSCRIT une diffusion au
 * moment où l'on envoie les plans, et l'objet dit ce qu'il faut regarder sur le
 * nouveau tirage. Inscrire une diffusion porte aussi son indice et sa date au
 * cartouche : les deux ne peuvent pas diverger par cette voie.
 */
export function CartoucheFiche(): JSX.Element {
  const meta = useProjectStore((s) => s.project.meta);
  const edit = useProjectStore((s) => s.edit);

  const majMeta = <K extends keyof ProjectMeta>(champ: K, libelle: string, v: ProjectMeta[K]): void =>
    edit(`Cartouche — ${libelle}`, (d) => {
      d.meta[champ] = v as never;
    });

  const majRevision = <K extends keyof Revision>(i: number, champ: K, v: Revision[K]): void =>
    edit(`Indice ${meta.revisions[i]?.indice ?? ''} — ${champ}`, (d) => {
      const r = d.meta.revisions[i];
      if (r) r[champ] = v;
    });

  const { prochain, empechement, inscrire, retirer } = useDiffusion();
  const etats = useProjectStore((s) => s.project.etats);
  const choisirVue = useNavigation((s) => s.choisirVueFabriquer);
  const setOnglet = useNavigation((s) => s.setOnglet);
  const dernier = etats.filter((e) => e.genre === 'indice').at(-1);

  return (
    <div className="fiche">
      <h3>Cartouche et indices</h3>
      <dl className="paires">
        <dt>Projet</dt>
        <dd>
          <ChampTexte valeur={meta.nom} onChange={(v) => majMeta('nom', 'projet', v)} />
        </dd>
        <dt>Client</dt>
        <dd>
          <ChampTexte valeur={meta.client} onChange={(v) => majMeta('client', 'client', v)} />
        </dd>
        <dt>Chantier</dt>
        <dd>
          <ChampTexte
            valeur={meta.chantier}
            onChange={(v) => majMeta('chantier', 'chantier', v)}
            placeholder="adresse ou désignation"
          />
        </dd>
        <dt>Dessiné par</dt>
        <dd>
          <ChampTexte
            valeur={meta.dessinateur}
            onChange={(v) => majMeta('dessinateur', 'dessinateur', v)}
          />
        </dd>
        <dt>Indice en cours</dt>
        <dd className="derive">
          {meta.indice || 'A'} — {formatDate(meta.date)}
        </dd>
      </dl>

      {meta.revisions.length > 0 && (
        <div className="tableau-enveloppe">
          <table className="profils">
            <thead>
              <tr>
                <th className="designation">Indice</th>
                <th>Date</th>
                <th>Objet de la modification</th>
                <th>Auteur</th>
              </tr>
            </thead>
            <tbody>
              {/* La plus récente en haut, comme sur le tableau du cartouche. */}
              {[...meta.revisions.entries()].reverse().map(([i, r]) => (
                <tr key={`${r.indice}-${i}`}>
                  <td className="designation">{r.indice}</td>
                  <td>
                    <input
                      type="date"
                      value={r.date}
                      onChange={(e) => e.target.value && majRevision(i, 'date', e.target.value)}
                    />
                  </td>
                  <td>
                    <ChampTexte
                      valeur={r.objet}
                      onChange={(v) => majRevision(i, 'objet', v)}
                      largeur="100%"
                      placeholder="ce qui a changé sur ce tirage"
                    />
                  </td>
                  <td>
                    <ChampTexte valeur={r.auteur} onChange={(v) => majRevision(i, 'auteur', v)} largeur={90} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="ligne-actions">
        <button
          type="button"
          className="plat"
          disabled={empechement !== ''}
          title={empechement || 'Inscrit l’envoi au tableau des indices et garde une copie du projet tel qu’il part'}
          onClick={inscrire}
        >
          {meta.revisions.length === 0 ? `Inscrire la diffusion ${prochain}` : `Nouvel indice ${prochain}`}
        </button>
        {meta.revisions.length > 0 && (
          <button type="button" className="plat" onClick={retirer}>
            Retirer la dernière
          </button>
        )}
        {dernier && (
          <button
            type="button"
            className="plat"
            onClick={() => {
              choisirVue('changements');
              setOnglet('nomenclatures');
            }}
          >
            Ce qui a changé depuis l’indice {dernier.nom}
          </button>
        )}
      </p>
      <p className="note">
        Le cartouche de chaque planche porte ces informations, et le tableau des indices les cinq
        dernières diffusions. Inscrire une diffusion au moment de l’envoi des plans : le projet garde
        une copie de ce qui part, et saura dire ensuite quelles pièces refaire.
      </p>
    </div>
  );
}
