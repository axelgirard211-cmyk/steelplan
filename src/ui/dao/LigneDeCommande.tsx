import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { IconeCommande } from './icones';
import { lireInvite } from './invite';
import type { SessionALEcran } from './session';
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
  /** On n'y a touché à rien : vide, ou telle que la commande l'a remplie. */
  readonly intacte: boolean;
  effacer(): void;
  /** Entrée : la suggestion choisie, la réponse, ou la dernière commande. */
  valider(): void;
  /** Une touche qui parcourt les suggestions ; faux si elle n'y a rien à faire. */
  parcourir(touche: string): boolean;
  basculerJournal(): void;
}

/** Ce que la ligne propose quand rien n'est commencé : à qui a un clavier, à qui n'a que ses doigts. */
export interface Amorces {
  readonly champ: string;
  readonly journal: string;
  readonly auDoigt: string;
}

interface Props {
  readonly session: SessionALEcran;
  readonly amorces: Amorces;
  /** Ce qui se tape, à chaque frappe. */
  surEcrit?(texte: string): void;
}

export const LigneDeCommande = forwardRef<Ligne, Props>(function LigneDeCommande({ session, amorces, surEcrit }, ref) {
  const { demande, journal } = useSyncExternalStore(session.ecouter, session.lire);
  const champ = useRef<HTMLInputElement>(null);
  const [texte, setTexte] = useState('');
  const [rang, setRang] = useState(0);
  const [ouvert, setOuvert] = useState(false);
  const suggestions = useMemo(() => (demande ? [] : session.repertoire.suggerer(texte)), [session, demande, texte]);

  const ecrire = (t: string): void => {
    setTexte(t);
    setRang(0);
    surEcrit?.(t);
  };
  // Une autre question : ce qui était tapé pour la précédente n'y répond pas. Un texte à
  // corriger, lui, s'y trouve déjà, tout choisi : taper le remplace, une flèche y place le trait.
  const depart = demande?.depart ?? '';
  const aChoisir = useRef(false);
  useEffect(() => {
    ecrire(depart);
    aChoisir.current = depart !== '';
  }, [demande]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!aChoisir.current || texte !== depart) return;
    aChoisir.current = false;
    champ.current?.focus({ preventScroll: true });
    champ.current?.select();
  });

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
    intacte: texte === depart,
    effacer: () => ecrire(depart),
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
    <div className={demande ? 'dao-commande occupee' : 'dao-commande'}>
      <Journal lignes={journal} amorces={amorces} ouvert={ouvert} fermer={() => setOuvert(false)} />
      {suggestions.length > 0 && (
        <ul className="dao-suggestions" role="listbox" id="dao-suggestions" aria-label="Commandes">
          {suggestions.map((c, k) => (
            <li
              key={c.nom}
              id={`dao-suggestion-${c.nom}`}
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
      <div className="dao-dialogue">
        {demande && (
          <p className="dao-invite" aria-live="polite">
            <strong>{nom}</strong>
            {question !== '' && ` ${question}`}
          </p>
        )}
        {demande?.options && (
          <div className="dao-options">
            {demande.options.map((o) => (
              <button key={o.mot} type="button" className="dao-mot" onClick={() => session.taper(o.mot)}>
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
          placeholder={demande ? (demande.defaut === undefined ? '' : `Entrée : ${demande.defaut}`) : auClavier() ? amorces.champ : 'Tapez une commande'}
          role="combobox"
          aria-label="Ligne de commande"
          aria-expanded={suggestions.length > 0}
          aria-controls="dao-suggestions"
          aria-autocomplete="list"
          {...(suggestions[rang] ? { 'aria-activedescendant': `dao-suggestion-${suggestions[rang]?.nom}` } : {})}
          spellCheck={false}
          autoComplete="off"
          autoCapitalize="off"
        />
        {demande && (
          <>
            <button type="button" className="dao-mot" onClick={() => valider()}>
              <b>Entrée</b> {texte !== '' || demande.defaut !== undefined || entree === null ? 'valider' : entree}
            </button>
            <button type="button" className="dao-mot" onClick={() => session.echapper()}>
              <b>Échap</b> arrêter
            </button>
          </>
        )}
      </div>
    </div>
  );
});

/** Les derniers échanges, au-dessus de l'invite ; F2 les déplie tous. */
function Journal({ lignes, amorces, ouvert, fermer }: { lignes: readonly string[]; amorces: Amorces; ouvert: boolean; fermer(): void }): JSX.Element {
  const bas = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (bas.current) bas.current.scrollTop = bas.current.scrollHeight;
  }, [lignes, ouvert]);
  return (
    <div ref={bas} className={ouvert ? 'dao-journal ouvert' : 'dao-journal'} role="log" aria-label="Journal des commandes">
      {lignes.length === 0 && <p>{ouvert ? 'Rien ne s’est encore dit.' : auClavier() ? amorces.journal : amorces.auDoigt}</p>}
      {(ouvert ? lignes : lignes.slice(-3)).map((l, k) => (
        <p key={k} className={/^⚠|impossible|refusé|inconnu|interrompu/i.test(l) ? 'attention' : undefined}>
          {l}
        </p>
      ))}
      {ouvert && (
        <button type="button" className="dao-mot" onClick={fermer}>
          <b>F2</b> replier
        </button>
      )}
    </div>
  );
}
