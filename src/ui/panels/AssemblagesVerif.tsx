import { useId, useState } from 'react';
import type { AssemblageCheck } from '../../core/checks/assemblages/index';
import { useChecksReport } from '../../state/derived';
import { num } from '../format';
import { Taux } from './Taux';

/**
 * VÉRIFICATION DES ASSEMBLAGES, à l'écran.
 *
 * ⚠ Chaque assemblage affiche TOUS ses taux, pas seulement le plus grand, et la
 * liste de ce que le calcul ne couvre pas. Le maximum seul dirait « 0,93 » sans
 * dire s'il faut épaissir la platine, grossir les boulons ou allonger les
 * cordons — c'est-à-dire sans rien dire d'utile.
 */
export function AssemblagesVerif(): JSX.Element | null {
  const rapport = useChecksReport();
  const [ouvert, setOuvert] = useState<string | null>(null);

  if (rapport.assemblages.length === 0) return null;

  return (
    <>
      <h3>Vérification des assemblages</h3>
      <p className="note sous-titre">
        Boulons, tôles, tronçons en T et cordons, selon l’EN 1993-1-8. Les efforts sont lus aux nœuds d’assemblage, et
        non au point le plus sollicité des barres qu’ils tiennent.
      </p>

      <div className="tableau-defilant">
        <table className="nomenclature">
          <thead>
            <tr>
              <th>Assemblage</th>
              <th>Boulonnerie</th>
              <th>Sollicitations</th>
              <th>Combinaison</th>
              <th className="nombre">Taux</th>
              <th>Gouverné par</th>
            </tr>
          </thead>
          <tbody>
            {rapport.assemblages.map((a) => (
              <Ligne
                key={a.id}
                a={a}
                ouvert={ouvert === a.id}
                onToggle={() => setOuvert(ouvert === a.id ? null : a.id)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Ligne({
  a,
  ouvert,
  onToggle,
}: {
  a: AssemblageCheck;
  ouvert: boolean;
  onToggle: () => void;
}): JSX.Element {
  const idDetail = useId();
  // « ELU-5 — 1,35 G + 1,50 W… » : le numéro suffit dans la ligne, le détail donne le reste.
  const [numero] = a.combinaison.split(' — ');
  return (
    <>
      {/* Même schéma que les barres : clic de ligne pour la souris, bouton pour le clavier. */}
      <tr onClick={onToggle} className={a.ratio > 1 ? 'depliable depasse' : 'depliable'}>
        <td>
          <button
            type="button"
            className="depli"
            aria-expanded={ouvert}
            aria-controls={ouvert ? idDetail : undefined}
            onClick={(e) => {
              e.stopPropagation();
              onToggle();
            }}
          >
            <span aria-hidden="true">{ouvert ? '▾' : '▸'}</span> {a.libelle}
          </button>
        </td>
        <td>{a.boulon}</td>
        <td>{a.sollicitations}</td>
        <td title={a.combinaison}>{numero}</td>
        <td className="nombre">
          <Taux v={a.ratio} />
        </td>
        <td>{a.gouverne}</td>
      </tr>
      {ouvert && (
        <tr id={idDetail} className="detail">
          <td colSpan={6}>
            <div className="detail-verif">Combinaison : {a.combinaison}</div>
            <table className="nomenclature">
              <tbody>
                {a.verifs.map((v) => (
                  <Controle key={v.nom} v={v} />
                ))}
              </tbody>
            </table>
            {/*
              ⚠ Affiché AVEC le résultat, jamais renvoyé à une documentation. Un
              assemblage annoncé vérifié alors qu'un mode entier n'a pas été
              regardé est plus dangereux qu'un assemblage non vérifié : dans le
              second cas, on sait qu'il reste à faire.
            */}
            <ul className="anomalies">
              {a.nonCouvert.map((n) => (
                <li key={n} className="avertissement">
                  Non couvert : {n}
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

/** Une vérification de l'assemblage déplié : ce qui sollicite, ce qui résiste, le taux. */
function Controle({ v }: { v: AssemblageCheck['verifs'][number] }): JSX.Element {
  // Sans unité, ce sont des rapports : « 0,43 / 1,00 », comme sur la note de calcul.
  const sansUnite = v.unite === '—';
  const d = sansUnite ? 2 : 1;
  return (
    <tr>
      <td>{v.nom}</td>
      <td className="nombre">
        {num(v.ed, d)} / {num(v.rd, d)}
        {sansUnite ? '' : ` ${v.unite}`}
      </td>
      <td className="nombre">
        <Taux v={v.ratio} />
      </td>
    </tr>
  );
}
