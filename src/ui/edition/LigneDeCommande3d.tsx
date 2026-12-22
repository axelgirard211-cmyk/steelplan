import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { suggerer } from './commandes/index';
import { IconeCommande } from './icones';
import { lireInvite } from './invite';
import type { Session } from './session';
import { auClavier } from './useClavier';

/**
 * LIGNE DE COMMANDE — ce que la commande demande, ce que l'on peut y répondre, et
 * ce qui s'est dit.
 *
 * Tout ce qui se tape se clique aussi : les options, Entrée, Échap. On peut donc
 * travailler sans jamais rien taper, et prendre les raccourcis en les voyant.
 */
export interface Ligne {
  readonly champ: HTMLInputElement | null;
  /** Rien n'y est écrit. */
  readonly vide: boolean;
  effacer(): void;
  /** Entrée : la suggestion choisie, la réponse, ou la dernière commande. */
  valider(): void;
  /** Une touche qui parcourt les suggestions ; faux si elle n'y a rien à faire. */
  parcourir(touche: string): boolean;
  basculerJournal(): void;
}

interface Props {
  readonly session: Session;
  /** Ce qui se tape, à chaque frappe. */
  surEcrit(texte: string): void;
}

export const LigneDeCommande3d = forwardRef<Ligne, Props>(function LigneDeCommande3d({ session, surEcrit }, ref) {
  const { demande, journal } = useSyncExternalStore(session.ecouter, session.lire);
  const champ = useRef<HTMLInputElement>(null);
  const [texte, setTexte] = useState('');
  const [rang, setRang] = useState(0);
  const [ouvert, setOuvert] = useState(false);
  const suggestions = useMemo(() => (demande ? [] : suggerer(texte)), [demande, texte]);

  const ecrire = (t: string): void => {
    setTexte(t);
    setRang(0);
    surEcrit(t);
  };
  // Une autre question : ce qui était tapé pour la précédente n'y répond pas.
  useEffect(() => ecrire(''), [demande]); // eslint-disable-line react-hooks/exhaustive-deps

  const valider = (t = texte): void => {
    const choisie = suggestions[rang];
    ecrire('');
    if (choisie) session.lancer(choisie.nom);
    else session.taper(t);
  };

  useImperativeHandle(ref, () => ({
    get champ() {
      return champ.current;
    },
    vide: texte === '',
    effacer: () => ecrire(''),
    valider: () => valider(),
    parcourir: (touche) => {
      if (suggestions.length === 0) return false;
      if (touche === 'Tab') ecrire(suggestions[rang]?.libelle ?? texte);
      else setRang((rang + (touche === 'ArrowUp' ? suggestions.length - 1 : 1)) % suggestions.length);
      return true;
    },
    basculerJournal: () => setOuvert((x) => !x),
  }));

  const { nom, question, entree } = lireInvite(demande?.invite ?? '');
  return (
    <div className={demande ? 'commande3d occupee' : 'commande3d'}>
      <Journal lignes={journal} ouvert={ouvert} fermer={() => setOuvert(false)} />
      {suggestions.length > 0 && (
        <ul className="suggestions3d" role="listbox" id="suggestions3d" aria-label="Commandes">
          {suggestions.map((c, k) => (
            <li
              key={c.nom}
              id={`suggestion3d-${c.nom}`}
              role="option"
              aria-selected={k === rang}
              onPointerEnter={() => setRang(k)}
              // ⚠ À l'appui, et non au clic : le champ perdrait d'abord le clavier.
              onPointerDown={(e) => {
                e.preventDefault();
                ecrire('');
                session.lancer(c.nom);
              }}
            >
              <IconeCommande nom={c.nom} taille={18} />
              <span className="nom">{c.libelle}</span>
              <kbd>{c.alias[0]}</kbd>
              <span className="aide">{c.aide}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="dialogue3d">
        {demande && (
          <p className="invite3d" aria-live="polite">
            <strong>{nom}</strong>
            {question !== '' && ` ${question}`}
          </p>
        )}
        {demande?.options && (
          <div className="options3d">
            {demande.options.map((o) => (
              <button key={o.mot} type="button" className="mot3d" onClick={() => session.taper(o.mot)}>
                <b>{o.mot}</b> {o.libelle}
              </button>
            ))}
          </div>
        )}
        <input
          ref={champ}
          type="text"
          value={texte}
          onChange={(e) => ecrire(e.target.value)}
          placeholder={demande ? (demande.defaut === undefined ? '' : `Entrée : ${demande.defaut}`) : auClavier() ? 'Tapez une commande, ou cliquez une pièce' : 'Tapez une commande'}
          role="combobox"
          aria-label="Ligne de commande"
          aria-expanded={suggestions.length > 0}
          aria-controls="suggestions3d"
          aria-autocomplete="list"
          {...(suggestions[rang] ? { 'aria-activedescendant': `suggestion3d-${suggestions[rang]?.nom}` } : {})}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
        />
        {demande && (
          <>
            <button type="button" className="mot3d" onClick={() => valider()}>
              <b>Entrée</b> {texte !== '' || demande.defaut !== undefined || entree === null ? 'valider' : entree}
            </button>
            <button type="button" className="mot3d" onClick={() => session.echapper()}>
              <b>Échap</b> arrêter
            </button>
          </>
        )}
      </div>
    </div>
  );
});

/** Les derniers échanges, au-dessus de l'invite ; F2 les déplie tous. */
function Journal({ lignes, ouvert, fermer }: { lignes: readonly string[]; ouvert: boolean; fermer(): void }): JSX.Element {
  const bas = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (bas.current) bas.current.scrollTop = bas.current.scrollHeight;
  }, [lignes, ouvert]);
  return (
    <div ref={bas} className={ouvert ? 'journal3d ouvert' : 'journal3d'} role="log" aria-label="Journal des commandes">
      {lignes.length === 0 && <p>{ouvert ? 'Rien ne s’est encore dit.' : auClavier() ? 'D déplace, CO copie, B trace une barre, U annule. Tapez ? pour toutes les commandes ; le clic droit ouvre le menu.' : 'Touchez une pièce, puis un outil.'}</p>}
      {(ouvert ? lignes : lignes.slice(-3)).map((l, k) => (
        <p key={k} className={/^⚠|impossible|refusé|inconnu|interrompu/i.test(l) ? 'attention' : undefined}>
          {l}
        </p>
      ))}
      {ouvert && (
        <button type="button" className="mot3d" onClick={fermer}>
          <b>F2</b> replier
        </button>
      )}
    </div>
  );
}
