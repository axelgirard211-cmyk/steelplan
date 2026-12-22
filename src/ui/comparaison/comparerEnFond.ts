import type { Demande, Tache, Taches } from '../../core/comparaison/taches';
import { lancer, ouvrirFil, type Avancement, type Fil } from '../enFond';

/** Le fil des bilans, des variantes proposées et des changements entre indices. */
export function ouvrirComparaison(): Fil<Demande> {
  return ouvrirFil<Demande>(
    () => new Worker(new URL('../../core/comparaison/comparaison.worker.ts', import.meta.url), { type: 'module' }),
    async () => (await import('../../core/comparaison/taches')).executer,
  );
}

/** Un seul calcul, qu'on peut interrompre. */
export function comparerEnFond<T extends Tache>(
  tache: T,
  entree: Taches[T]['entree'],
  onProgres?: (a: Avancement) => void,
): { resultat: Promise<Taches[T]['sortie']>; interrompre: () => void } {
  return lancer<Demande, Taches[T]['sortie']>(ouvrirComparaison(), { tache, ...entree } as unknown as Demande, onProgres);
}
