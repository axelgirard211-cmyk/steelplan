import type { Poste } from '../../core/drawing/postes';
import { ECHELLES } from '../../core/drawing/scale';
import type { Sheet } from '../../core/drawing/sheet';
import { useNavigation } from '../../state/navigation';
import { ajouterUnePlanche } from './depot';
import { seance } from './seance';

/**
 * Ajoute une planche blanche au dossier, et l'ouvre. À l'échelle et au format de ce que l'on vient
 * de copier : collé, il y gardera sa taille, et sa place ; sinon, à l'échelle de la planche que l'on
 * regardait.
 */
export function ajouterEtOuvrir(poste: Poste, regardee: Pick<Sheet, 'echelle' | 'sansEchelle'> | undefined): void {
  const papiers = seance.pressePapiers();
  const echelle = [papiers?.echelle, regardee?.sansEchelle ? null : regardee?.echelle].find((k) => typeof k === 'number' && ECHELLES.includes(k)) ?? 20;
  useNavigation.getState().voirEn2d(ajouterUnePlanche({ format: papiers?.de.format ?? 'A3', echelle, postes: [poste] }), []);
}
