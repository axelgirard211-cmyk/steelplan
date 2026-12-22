import { useEffect, useRef, useState } from 'react';
import { scenarios, type IdScenario, type VarianteProposee } from '../../core/comparaison/scenarios';
import { sansEtats } from '../../core/model/etats';
import type { ProjectParams } from '../../core/model/project';
import { INTERROMPU, type Avancement } from '../enFond';
import { comparerEnFond } from './comparerEnFond';

/** Ce qu'il faut dire d'un essai quand son résultat ne parle pas de lui-même. */
export interface Message {
  readonly ton: 'ok' | 'erreur';
  readonly texte: string;
}

/**
 * LES VARIANTES QU'ON SE DEMANDE À CHAQUE AFFAIRE, à un clic.
 *
 * Chacune part de l'état en cours, change une chose, et sort dimensionnée :
 * profils et assemblages réglés au plus léger qui tient. Les essais tournent sur
 * un autre fil, et le tableau se remplit à mesure.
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
  const [enCours, setEnCours] = useState<IdScenario | null>(null);
  const [avancement, setAvancement] = useState<Avancement | null>(null);
  const [messages, setMessages] = useState<Readonly<Partial<Record<IdScenario, Message | null>>>>({});
  const interrompre = useRef<(() => void) | null>(null);
  // Quitter la vue interrompt l'essai en cours : personne ne le lirait.
  useEffect(() => () => interrompre.current?.(), []);

  const liste = scenarios(projet);
  const essayer = async (ids: readonly IdScenario[]): Promise<void> => {
    for (const id of ids) {
      const s = liste.find((x) => x.id === id);
      if (!s) continue;
      setEnCours(id);
      setAvancement(null);
      const tache = comparerEnFond('variante', { projet: sansEtats(projet), id }, setAvancement);
      interrompre.current = tache.interrompre;
      let message: Message | null;
      try {
        message = onVariante(s.nom, await tache.resultat);
      } catch (e) {
        const texte = e instanceof Error ? e.message : String(e);
        if (texte === INTERROMPU) break;
        message = { ton: 'erreur', texte };
      }
      setMessages((m) => ({ ...m, [id]: message }));
    }
    interrompre.current = null;
    setEnCours(null);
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
            aria-busy={enCours === s.id}
            disabled={bloque || s.empechement !== ''}
            title={empechement || s.empechement || s.description}
            onClick={() => void essayer([s.id])}
          >
            {s.nom}
          </button>
        ))}
        <button type="button" className="primaire" disabled={bloque} title={empechement || undefined} onClick={() => void essayer(possibles)}>
          Tout essayer
        </button>
      </div>
      {enCours && (
        <p className="avancement" role="status">
          <progress max={avancement?.total ?? 1} value={avancement?.fait ?? 0} aria-label="Dimensionnement de la variante" />{' '}
          {liste.find((s) => s.id === enCours)?.nom} : {avancement ? avancement.libelle : 'préparation…'}{' '}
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
