import { create } from 'zustand';
import type { MessageAuServiceWorker } from '../horsLigne/serviceWorker';

/**
 * SANS RÉSEAU, CÔTÉ PAGE — où en est la copie gardée sur le poste, et ce qu'on
 * peut en proposer : installer l'application, passer à une nouvelle version.
 *
 * ⚠ N'importer que des TYPES du service worker : un module commun aux deux le
 * couperait en deux fichiers (voir `vite.horsLigne.ts`).
 */

/**
 *  - `indisponible` : navigateur trop ancien, ou page servie sans https ;
 *  - `preparation`  : première visite, l'application se copie sur le poste ;
 *  - `pret`         : elle s'ouvrira sans réseau ;
 *  - `echec`        : la copie n'a pas abouti — nouvel essai à la prochaine visite.
 */
export type EtatHorsLigne = 'indisponible' | 'preparation' | 'pret' | 'echec';

interface HorsLigne {
  readonly etat: EtatHorsLigne;
  /** Une version plus récente est sur le poste, prête à prendre la place. */
  readonly nouvelleVersion: boolean;
  /** Le navigateur accepte d'installer l'application comme un logiciel. */
  readonly installable: boolean;
}

export const useHorsLigne = create<HorsLigne>(() => ({
  etat: 'indisponible',
  nouvelleVersion: false,
  installable: false,
}));

let conteneur: ServiceWorkerContainer | null = null;
let enregistrement: ServiceWorkerRegistration | null = null;
let derniereVerification = 0;

/** Copie l'application sur le poste, et suit les versions qui arrivent. */
export async function brancher(c: ServiceWorkerContainer): Promise<void> {
  conteneur = c;
  useHorsLigne.setState({ etat: 'preparation' });
  let r: ServiceWorkerRegistration;
  try {
    r = await c.register('./sw.js', { updateViaCache: 'none' });
  } catch {
    useHorsLigne.setState({ etat: 'echec' });
    return;
  }
  enregistrement = r;
  derniereVerification = Date.now();
  if (r.active) useHorsLigne.setState({ etat: 'pret' });
  const suivre = (t: ServiceWorker | null): void => {
    if (!t) return;
    const lire = (): void => {
      if (t.state === 'installed') useHorsLigne.setState({ etat: 'pret', nouvelleVersion: r.active !== null });
      else if (t.state === 'redundant' && !r.active) useHorsLigne.setState({ etat: 'echec' });
    };
    lire();
    t.addEventListener('statechange', lire);
  };
  suivre(r.waiting);
  suivre(r.installing);
  r.addEventListener('updatefound', () => suivre(r.installing));
}

const HEURE = 3_600_000;

/** Le navigateur cherche une nouvelle version à l'ouverture. Une fenêtre laissée ouverte des jours la cherche au retour. */
export function reverifier(maintenant = Date.now()): void {
  if (!enregistrement || maintenant - derniereVerification < HEURE) return;
  derniereVerification = maintenant;
  // Sans réseau, la recherche échoue : on la refera.
  enregistrement.update().catch(() => undefined);
}

/**
 * Passe à la nouvelle version et recharge la page.
 *
 * ⚠ Dans la fenêtre qui l'a demandé, et elle seule. Les autres passent aussi sous
 * la nouvelle version, mais les recharger effacerait un travail à l'écran.
 */
export function mettreAJour(): void {
  const recharger = (): void => window.location.reload();
  const attente = enregistrement?.waiting;
  if (!attente || !conteneur) {
    recharger();
    return;
  }
  conteneur.addEventListener('controllerchange', recharger, { once: true });
  attente.postMessage({ type: 'prendre-la-main' } satisfies MessageAuServiceWorker);
}

type Invitation = Event & { prompt(): Promise<unknown> };
let invitation: Invitation | null = null;

/** Chrome et Edge disent quand l'application peut s'installer ; ailleurs, le menu n'en parle pas. */
export function ecouterInstallation(fenetre: Window): void {
  const retenir = (i: Invitation | null): void => {
    invitation = i;
    useHorsLigne.setState({ installable: i !== null });
  };
  fenetre.addEventListener('beforeinstallprompt', (e) => {
    // Le menu ☰ la propose : la barre du navigateur, elle, couvrirait l'écran.
    e.preventDefault();
    retenir(e as Invitation);
  });
  fenetre.addEventListener('appinstalled', () => retenir(null));
}

export function installer(): void {
  // Une invitation ne sert qu'une fois ; le navigateur en refera une plus tard.
  void invitation?.prompt();
  invitation = null;
  useHorsLigne.setState({ installable: false });
}

/** Branche tout, une fois la page servie : la copie ne retarde pas le premier affichage. */
export function demarrerHorsLigne(): void {
  // Ni en développement, ni dans la version en un seul fichier (voir `vite.unFichier.ts`).
  if (import.meta.env.MODE !== 'production' || !('serviceWorker' in navigator)) return;
  ecouterInstallation(window);
  const lancer = (): void => void brancher(navigator.serviceWorker);
  if (document.readyState === 'complete') lancer();
  else window.addEventListener('load', lancer, { once: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reverifier();
  });
  // Installée, elle garde le travail en cours même quand le disque se remplit.
  if (matchMedia('(display-mode: standalone)').matches) void navigator.storage?.persist?.();
}
