import { servir } from '../fil/servir';
import type { ProjectParams } from '../model/project';
import { dimensionner, type OptionsDimensionnement } from './dimensionner';

/** DIMENSIONNEMENT EN TÂCHE DE FOND : l'interface suit l'avancement poste par poste. */
export interface DemandeDimensionnement {
  readonly projet: ProjectParams;
  readonly options: Omit<OptionsDimensionnement, 'onProgres'>;
}

servir<DemandeDimensionnement>(({ projet, options }, onProgres) => dimensionner(projet, { ...options, onProgres }));
