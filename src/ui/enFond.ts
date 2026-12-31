import type { Progres, Reponse, Requete } from '../core/fil/servir';

/**
 * CALCUL SUR UN AUTRE FIL — le côté qui demande.
 *
 * ⚠ Dimensionner ou comparer reconstruit le modèle des dizaines de fois. Sur le
 * fil de l'interface, l'écran se figeait tout ce temps, sans pouvoir ni suivre
 * ni interrompre. Sans fil d'exécution disponible, le calcul se fait sur place,
 * après un tour de boucle, pour que l'écran affiche d'abord « en cours ».
 */
export interface Avancement {
  readonly fait: number;
  readonly total: number;
  readonly libelle: string;
}

export interface Fil<D> {
  /** Les demandes sont servies dans l'ordre où elles arrivent. */
  demander<R>(demande: D, onProgres?: (a: Avancement) => void): Promise<R>;
  /** Arrête le fil : tout ce qui est en attente échoue avec `INTERROMPU`. */
  fermer(): void;
}

export const INTERROMPU = 'interrompu';

interface Attente {
  readonly demande: unknown;
  readonly ok: (r: never) => void;
  readonly ko: (e: Error) => void;
  readonly progres: ((a: Avancement) => void) | undefined;
}

type Calcul<D> = (demande: D, progres: Progres) => unknown;

/**
 * @param creer `() => new Worker(new URL('….worker.ts', import.meta.url), { type: 'module' })`,
 *   écrit en toutes lettres chez l'appelant : c'est là que l'empaqueteur le lit.
 * @param surPlace charge le même calcul, pour les pages qui n'obtiennent pas de
 *   fil ; les autres n'ont pas à le télécharger deux fois.
 */
export function ouvrirFil<D>(creer: () => Worker, surPlace: () => Promise<Calcul<D>>): Fil<D> {
  if (typeof Worker === 'undefined') return filSurPlace(surPlace);
  try {
    return filDedie(creer(), surPlace);
  } catch {
    // Page ouverte depuis le disque : le navigateur refuse d'y créer un fil.
    return filSurPlace(surPlace);
  }
}

/** Un seul calcul, qu'on peut interrompre ; le fil se ferme avec lui. */
export function lancer<D, R>(
  fil: Fil<D>,
  demande: D,
  onProgres?: (a: Avancement) => void,
): { resultat: Promise<R>; interrompre: () => void } {
  return { resultat: fil.demander<R>(demande, onProgres).finally(() => fil.fermer()), interrompre: () => fil.fermer() };
}

function filDedie<D>(tache: Worker, surPlace: () => Promise<Calcul<D>>): Fil<D> {
  const attentes = new Map<number, Attente>();
  let rang = 0;
  let ouvert = true;
  let aRepondu = false;
  /** Prend la suite d'un fil qui n'a jamais démarré. */
  let releve: Fil<D> | null = null;
  const toutRejeter = (message: string): void => {
    for (const a of attentes.values()) a.ko(new Error(message));
    attentes.clear();
  };
  tache.onmessage = (e: MessageEvent<Reponse>): void => {
    aRepondu = true;
    const m = e.data;
    const a = attentes.get(m.rang);
    if (!a) return;
    if (m.type === 'progres') {
      a.progres?.({ fait: m.fait, total: m.total, libelle: m.libelle });
      return;
    }
    attentes.delete(m.rang);
    if (m.type === 'fin') a.ok(m.resultat as never);
    else a.ko(new Error(m.message));
  };
  tache.onerror = (e): void => {
    tache.terminate();
    if (!aRepondu) {
      // Le module n'a pas pu se charger : le même calcul se fait sur place.
      releve = filSurPlace(surPlace);
      for (const a of attentes.values()) void releve.demander<never>(a.demande as D, a.progres).then(a.ok, a.ko);
      attentes.clear();
      return;
    }
    // Il a levé hors d'un calcul : rien ne répondra plus.
    ouvert = false;
    toutRejeter(e.message || 'Le calcul en tâche de fond a échoué.');
  };
  return {
    demander: <R>(demande: D, progres?: (a: Avancement) => void) => {
      if (releve) return releve.demander<R>(demande, progres);
      return new Promise<R>((ok, ko) => {
        if (!ouvert) return ko(new Error(INTERROMPU));
        rang += 1;
        attentes.set(rang, { demande, ok, ko, progres });
        const requete: Requete<D> = { rang, demande };
        tache.postMessage(requete);
      });
    },
    fermer: () => {
      ouvert = false;
      releve?.fermer();
      tache.terminate();
      toutRejeter(INTERROMPU);
    },
  };
}

function filSurPlace<D>(charger: () => Promise<Calcul<D>>): Fil<D> {
  let ouvert = true;
  let suite: Promise<unknown> = Promise.resolve();
  const unTour = (): Promise<void> => new Promise((ok) => setTimeout(ok, 30));
  return {
    demander: <R>(demande: D, progres?: (a: Avancement) => void) => {
      const tour = suite.then(async () => {
        const calculer = await charger();
        await unTour();
        if (!ouvert) throw new Error(INTERROMPU);
        return calculer(demande, (fait, total, libelle) => progres?.({ fait, total, libelle })) as R;
      });
      // Un calcul en échec ne bloque pas les suivants.
      suite = tour.catch(() => undefined);
      return tour;
    },
    fermer: () => void (ouvert = false),
  };
}
