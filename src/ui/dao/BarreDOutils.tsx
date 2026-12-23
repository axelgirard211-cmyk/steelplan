import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useProjectStore } from '../../state/store';
import { IconeCommande } from './icones';
import type { CommandeNommee } from './repertoire';
import type { SessionALEcran } from './session';

/**
 * BARRE D'OUTILS — toutes les commandes, rangées par ce que l'on veut faire.
 *
 * Le bouton n'a que son dessin ; son nom, ce qui se tape et ce qu'il fait se lisent
 * dès qu'on le survole. On apprend ainsi la touche en cherchant le bouton.
 */
export interface Rangee {
  readonly titre: string;
  readonly noms: readonly string[];
}

/** Le survol ouvre l'explication après ce temps (ms) ; de bouton en bouton, elle suit aussitôt. */
const ATTENTE = 350;

export function BarreDOutils({ session, rangees, surLancer, fin }: { session: SessionALEcran; rangees: readonly Rangee[]; surLancer(): void; /** Au bout de la barre. */ fin?: ReactNode }): JSX.Element {
  const commande = (nom: string): CommandeNommee => session.repertoire.commande(nom);
  const { commande: enCours } = useSyncExternalStore(session.ecouter, session.lire);
  const barre = useRef<HTMLDivElement>(null);
  const [bulle, setBulle] = useState<{ readonly nom: string; readonly x: number; readonly y: number } | null>(null);
  const attente = useRef(0);
  const aDefaire = useProjectStore((s) => s.past.at(-1)?.label);
  const aRefaire = useProjectStore((s) => s.future[0]?.label);
  useEffect(() => () => window.clearTimeout(attente.current), []);

  const montrer = (nom: string, b: HTMLElement, tarde: boolean): void => {
    window.clearTimeout(attente.current);
    // Au bord de la barre, l'explication se décale : elle ne sort pas de la page.
    const large = barre.current?.clientWidth ?? 0;
    const place = { nom, x: Math.max(0, Math.min(b.offsetLeft, large - LARGEUR)), y: b.offsetTop + b.offsetHeight };
    if (!tarde || bulle) setBulle(place);
    else attente.current = window.setTimeout(() => setBulle(place), ATTENTE);
  };
  const cacher = (): void => {
    window.clearTimeout(attente.current);
    setBulle(null);
  };

  /** L'annulation dit ce qu'elle va défaire. */
  const precision = (nom: string): string => {
    const quoi = nom === 'annuler' ? aDefaire : nom === 'retablir' ? aRefaire : undefined;
    return quoi === undefined ? commande(nom).aide : `${commande(nom).libelle} : ${quoi}`;
  };
  const inutile = (nom: string): boolean => (nom === 'annuler' && aDefaire === undefined) || (nom === 'retablir' && aRefaire === undefined);

  return (
    <div ref={barre} className="dao-outils" role="toolbar" aria-label="Commandes d’édition" onPointerLeave={cacher}>
      {rangees.map(({ titre, noms }) => (
        <div key={titre} className="dao-groupe" role="group" aria-label={titre}>
          {noms.map((nom) => {
            const c = commande(nom);
            return (
              <button
                key={nom}
                type="button"
                className="dao-outil"
                aria-label={c.libelle}
                aria-description={precision(nom)}
                aria-pressed={enCours === c.libelle}
                disabled={inutile(nom)}
                onClick={() => {
                  cacher();
                  session.lancer(nom);
                  surLancer();
                }}
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') montrer(nom, e.currentTarget, true);
                }}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) montrer(nom, e.currentTarget, false);
                }}
                onBlur={cacher}
              >
                <IconeCommande nom={nom} />
              </button>
            );
          })}
        </div>
      ))}
      {fin}
      {bulle && (
        <div className="dao-bulle" style={{ left: bulle.x, top: bulle.y, width: LARGEUR }} aria-hidden="true">
          <p>
            <strong>{commande(bulle.nom).libelle}</strong>
            <kbd>{commande(bulle.nom).alias[0]}</kbd>
          </p>
          <p>{precision(bulle.nom)}</p>
        </div>
      )}
    </div>
  );
}

/** Largeur de l'explication (px). */
const LARGEUR = 250;
