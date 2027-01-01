import { useEffect, type RefObject } from 'react';
import { dansUnChamp, dansUnTexte } from '../raccourcis';
import { actionDe } from './clavier';
import type { Ligne } from './LigneDeCommande';
import type { SessionALEcran } from './session';

/** La main sur la vue, telle que le clavier la connaît. */
export interface MainSurLaVue {
  /** Une touche tenue a changé : le pointeur, lui, n'a pas bougé. */
  raviser(t: { readonly maj: boolean }): void;
  /** Tient une direction, ou la lâche ; faux si la commande n'en a que faire. */
  tenir(axe: 'x' | 'y' | 'z'): boolean;
}

/** Ce que l'écran a sous la main quand une touche tombe. */
export interface SousLaMain {
  readonly racine: RefObject<HTMLElement | null>;
  readonly ligne: RefObject<Ligne | null>;
  readonly atelier: RefObject<MainSurLaVue | null>;
  /** Lâche ce que la main tirait ; faux si elle ne tirait rien. */
  lacher(): boolean;
}

/**
 * LE CLAVIER DE L'ÉCRAN D'ÉDITION.
 *
 * ⚠ Entendu avant tout le monde, à la descente : sans cela « 3 » changeait d'onglet
 * au lieu de commencer une longueur, et les flèches tournaient la vue au lieu de
 * tenir un axe. Un champ de la palette, un menu ouvert ou une fenêtre gardent
 * pourtant leurs touches : elles ne sont prises que dans la page, hors de ses champs.
 *
 * ⚠ Dans toute la page, avec son en-tête : la planche choisie dans la liste, le clavier y est
 * resté, et Ctrl+V doit pourtant y coller ce que l'on a copié sur une autre.
 */
export function useClavier(session: SessionALEcran, actif: boolean, m: SousLaMain): void {
  useEffect(() => {
    if (!actif) return undefined;
    const surTouche = (e: KeyboardEvent): void => {
      const cible = e.target as HTMLElement | null;
      const ligne = m.ligne.current;
      if (e.isComposing || !ligne || !cible) return;
      const page = m.racine.current?.closest('.principal') ?? m.racine.current;
      if (cible !== document.body && !page?.contains(cible)) return;
      const alaLigne = cible === ligne.champ;
      // Une liste garde les lettres, qui y cherchent, mais pas Ctrl+V : rien ne s'y colle.
      if (!alaLigne && (e.ctrlKey || e.metaKey ? dansUnTexte(cible) : dansUnChamp(cible))) return;
      // Un bouton que l'on a sous le clavier garde Entrée et Espace : c'est ainsi qu'on l'appuie.
      if (!alaLigne && (e.key === 'Enter' || e.key === ' ') && cible.closest('button, a, summary, [role="menuitem"]')) return;
      if (cible.closest('[role="menu"]')) return;

      if (e.key === 'Shift') return m.atelier.current?.raviser({ maj: true });
      if ((e.key === 'Tab' || e.key === 'ArrowUp' || e.key === 'ArrowDown') && alaLigne && ligne.parcourir(e.key)) return prendre(e);
      const { demande } = session.lire();
      const a = actionDe(e, { vide: ligne.vide, repos: demande === null, libre: demande?.libre === true });
      if (!a) return;
      switch (a.type) {
        case 'ecrire':
          // La touche s'écrit d'elle-même là où est le clavier ; elle ne va pas plus loin.
          if (!alaLigne) ligne.champ?.focus({ preventScroll: true });
          return e.stopPropagation();
        case 'entree':
          ligne.valider();
          break;
        case 'echap':
          if (m.lacher()) break;
          if (ligne.intacte) session.echapper();
          else ligne.effacer();
          break;
        case 'effacer':
          session.lancer('effacer');
          break;
        case 'copier':
          session.copierAuPressePapiers();
          break;
        case 'coller':
          session.lancer('coller');
          break;
        case 'tout':
          session.lancer('tout');
          break;
        case 'annuler':
          session.revenir();
          break;
        case 'retablir':
          session.retablir();
          break;
        case 'accrochage':
          session.basculerAccrochage();
          break;
        case 'ortho':
          session.basculerOrtho();
          break;
        case 'journal':
          ligne.basculerJournal();
          break;
        case 'axe':
          m.atelier.current?.tenir(a.axe);
          break;
      }
      prendre(e);
    };
    const surLacher = (e: KeyboardEvent): void => {
      if (e.key === 'Shift') m.atelier.current?.raviser({ maj: false });
    };
    window.addEventListener('keydown', surTouche, true);
    window.addEventListener('keyup', surLacher, true);
    return () => {
      window.removeEventListener('keydown', surTouche, true);
      window.removeEventListener('keyup', surLacher, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, actif]);
}

const prendre = (e: KeyboardEvent): void => {
  e.preventDefault();
  e.stopPropagation();
};

/** Un poste avec souris : la ligne de commande y prend le clavier sans ouvrir celui de l'écran. */
export const auClavier = (): boolean => !window.matchMedia('(pointer: coarse)').matches;
