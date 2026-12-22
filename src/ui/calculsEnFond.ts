import type { Demande, Tache, Taches } from '../core/fil/calculs';
import { INTERROMPU, lancer, ouvrirFil, type Avancement, type Fil } from './enFond';

/**
 * LES CALCULS DE L'APPLICATION, demandés au fil de fond.
 *
 * Tous passent par le même module (`core/fil/calculs.ts`) ; ce fichier dit
 * seulement comment les demander : un seul qu'on attend, plusieurs de front, ou
 * un fil qu'on garde ouvert.
 */
export function ouvrirCalculs(): Fil<Demande> {
  return ouvrirFil<Demande>(
    () => new Worker(new URL('../core/fil/calculs.worker.ts', import.meta.url), { type: 'module' }),
    async () => (await import('../core/fil/calculs')).executer,
  );
}

export function calculer<T extends Tache>(
  fil: Fil<Demande>,
  tache: T,
  entree: Taches[T]['entree'],
  onProgres?: (a: Avancement) => void,
): Promise<Taches[T]['sortie']> {
  return fil.demander<Taches[T]['sortie']>({ tache, ...entree } as unknown as Demande, onProgres);
}

/** Un seul calcul, qu'on peut interrompre. */
export function calculerEnFond<T extends Tache>(
  tache: T,
  entree: Taches[T]['entree'],
  onProgres?: (a: Avancement) => void,
): { resultat: Promise<Taches[T]['sortie']>; interrompre: () => void } {
  return lancer<Demande, Taches[T]['sortie']>(ouvrirCalculs(), { tache, ...entree } as unknown as Demande, onProgres);
}

/** Ce qu'un calcul a donné : son résultat, ou pourquoi il n'en a pas. */
export type Issue<S> = { readonly resultat: S } | { readonly erreur: string };

/** Fils menés de front : un cœur reste à l'interface. */
const DE_FRONT = typeof Worker === 'undefined' ? 1 : Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));

/**
 * Plusieurs calculs de front, rendus dans l'ORDRE où ils sont demandés.
 *
 * Sept variantes se dimensionnent sept fois : l'une après l'autre, on attendait
 * la somme ; à plusieurs, à peine plus que la plus longue.
 */
export function calculerDeFront<T extends Tache>(
  tache: T,
  entrees: readonly Taches[T]['entree'][],
  suivre: { readonly progres: (rang: number, a: Avancement | null) => void; readonly fini: (rang: number, issue: Issue<Taches[T]['sortie']>) => void },
  nFils = DE_FRONT,
): { fini: Promise<void>; interrompre: () => void } {
  const fils = Array.from({ length: Math.min(nFils, entrees.length) }, ouvrirCalculs);
  const recues = new Map<number, Issue<Taches[T]['sortie']>>();
  let prochain = 0;
  let rendus = 0;
  let arrete = false;

  const travailler = async (fil: Fil<Demande>): Promise<void> => {
    while (!arrete && prochain < entrees.length) {
      const rang = prochain++;
      suivre.progres(rang, null);
      try {
        const resultat = await calculer(fil, tache, entrees[rang] as Taches[T]['entree'], (a) => suivre.progres(rang, a));
        recues.set(rang, { resultat });
      } catch (e) {
        const erreur = e instanceof Error ? e.message : String(e);
        if (erreur === INTERROMPU) return;
        recues.set(rang, { erreur });
      }
      for (let r = recues.get(rendus); r; r = recues.get(rendus)) suivre.fini(rendus++, r);
    }
  };
  const fermer = (): void => fils.forEach((f) => f.fermer());
  return {
    fini: Promise.all(fils.map(travailler)).then(fermer),
    interrompre: () => {
      arrete = true;
      fermer();
    },
  };
}
