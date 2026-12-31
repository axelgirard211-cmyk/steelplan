import { useEffect, useRef, useState } from 'react';
import { scenarios, type IdScenario, type VarianteProposee } from '../../core/comparaison/scenarios';
import { sansEtats } from '../../core/model/etats';
import type { ProjectParams } from '../../core/model/project';
import { calculerDeFront } from '../calculsEnFond';
import type { Avancement } from '../enFond';

/** Ce qu'il faut dire d'un essai quand son résultat ne parle pas de lui-même. */
export interface Message {
  readonly ton: 'ok' | 'erreur';
  readonly texte: string;
}

/** Les essais lancés : ceux qui tournent, et combien sont rendus. */
interface EnCours {
  readonly total: number;
  readonly rendus: number;
  readonly menes: Readonly<Partial<Record<IdScenario, Avancement | null>>>;
}

/**
 * LES VARIANTES QU'ON SE DEMANDE À CHAQUE AFFAIRE, à un clic.
 *
 * Chacune part de l'état en cours, change une chose, et sort dimensionnée :
 * profils et assemblages réglés au plus léger qui tient. Les essais tournent à
 * plusieurs de front, sur d'autres fils, et le tableau se remplit à mesure.
 */
export function PropositionsFiche({
  projet,
  empechement,
  onVariante,
}: {
  projet: ProjectParams;
  /** Pourquoi l'on ne peut rien essayer ; vide quand on le peut. */
  empechement: string;
  /** Range la variante obtenue ; rend ce qu'il faut en dire, ou `null`. */
  onVariante: (nom: string, v: VarianteProposee) => Message | null;
}): JSX.Element {
  const [enCours, setEnCours] = useState<EnCours | null>(null);
  const [messages, setMessages] = useState<Readonly<Partial<Record<IdScenario, Message | null>>>>({});
  const interrompre = useRef<(() => void) | null>(null);
  // Quitter la vue interrompt les essais en cours : personne ne les lirait.
  useEffect(() => () => interrompre.current?.(), []);

  const liste = scenarios(projet);
  const nom = (id: IdScenario): string => liste.find((s) => s.id === id)?.nom ?? '';
  const essayer = (ids: readonly IdScenario[]): void => {
    setEnCours({ total: ids.length, rendus: 0, menes: {} });
    const essais = calculerDeFront(
      'variante',
      ids.map((id) => ({ projet: sansEtats(projet), id })),
      {
        progres: (rang, a) => setEnCours((e) => e && { ...e, menes: { ...e.menes, [ids[rang] as IdScenario]: a } }),
        fini: (rang, issue) => {
          const id = ids[rang] as IdScenario;
          const message = 'erreur' in issue ? ({ ton: 'erreur', texte: issue.erreur } as const) : onVariante(nom(id), issue.resultat);
          setMessages((m) => ({ ...m, [id]: message }));
          setEnCours((e) => {
            if (!e) return e;
            const { [id]: _rendu, ...menes } = e.menes;
            return { ...e, rendus: e.rendus + 1, menes };
          });
        },
      },
    );
    interrompre.current = () => {
      essais.interrompre();
      interrompre.current = null;
      setEnCours(null);
    };
    void essais.fini.then(() => {
      interrompre.current = null;
      setEnCours(null);
    });
  };

  const possibles = liste.filter((s) => s.empechement === '').map((s) => s.id);
  const bloque = empechement !== '' || enCours !== null;
  const essayes = liste.filter((s) => messages[s.id]);

  return (
    <section className="propositions" aria-label="Variantes proposées">
      <div className="essais">
        <span className="invite">Essayer à côté</span>
        {liste.map((s) => (
          <button
            key={s.id}
            type="button"
            className="plat"
            aria-busy={enCours !== null && s.id in enCours.menes}
            disabled={bloque || s.empechement !== ''}
            title={empechement || s.empechement || s.description}
            onClick={() => essayer([s.id])}
          >
            {s.nom}
          </button>
        ))}
        <button type="button" className="primaire" disabled={bloque} title={empechement || undefined} onClick={() => essayer(possibles)}>
          Tout essayer
        </button>
      </div>
      {enCours && (
        <p className="avancement" role="status">
          <progress max={enCours.total} value={enCours.rendus + partFaite(enCours)} aria-label="Dimensionnement des variantes" />{' '}
          {enCours.total > 1 && `${enCours.rendus} prête${enCours.rendus > 1 ? 's' : ''} sur ${enCours.total}. `}
          {liste
            .filter((s) => s.id in enCours.menes)
            .map((s) => `${s.nom} : ${enCours.menes[s.id]?.libelle ?? 'préparation'}`)
            .join(' · ')}{' '}
          <button type="button" className="plat" onClick={() => interrompre.current?.()}>
            Interrompre
          </button>
        </p>
      )}
      {essayes.length > 0 && (
        <ul className="resultats">
          {essayes.map((s) => (
            <li key={s.id} className={messages[s.id]!.ton}>
              <strong>{s.nom}</strong> : {messages[s.id]!.texte}
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary>Ce que change chaque essai</summary>
        <p className="note">
          Chaque essai part de l’état en cours et ressort dimensionné, profils et assemblages. Rien ne change dans le
          projet : la variante se range à côté.
        </p>
        <dl>
          {liste.map((s) => (
            <div key={s.id}>
              <dt>{s.nom}</dt>
              <dd>
                {s.description}
                {s.empechement && <span className="empechement"> Ne se propose pas ici. {s.empechement}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  );
}

/** Ce qui est déjà fait des essais encore en route, en nombre d'essais. */
function partFaite(e: EnCours): number {
  return Object.values(e.menes).reduce((s, a) => s + (a ? a.fait / Math.max(1, a.total) : 0), 0);
}
