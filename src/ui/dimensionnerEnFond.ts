import type { OptionsDimensionnement, Proposition } from '../core/checks/dimensionner';
import type { DemandeDimensionnement } from '../core/checks/dimensionner.worker';
import type { ProjectParams } from '../core/model/project';
import { lancer, ouvrirFil, type Avancement } from './enFond';

export type { Avancement } from './enFond';

/** Lance le dimensionnement à côté de l'interface, et rend de quoi l'attendre ou l'interrompre. */
export function dimensionnerEnFond(
  projet: ProjectParams,
  options: Omit<OptionsDimensionnement, 'onProgres'>,
  onProgres: (a: Avancement) => void,
): { resultat: Promise<Proposition>; interrompre: () => void } {
  const fil = ouvrirFil<DemandeDimensionnement>(
    () => new Worker(new URL('../core/checks/dimensionner.worker.ts', import.meta.url), { type: 'module' }),
    async () => {
      const { dimensionner } = await import('../core/checks/dimensionner');
      return (d, progres) => dimensionner(d.projet, { ...d.options, onProgres: progres });
    },
  );
  return lancer<DemandeDimensionnement, Proposition>(fil, { projet, options }, onProgres);
}
