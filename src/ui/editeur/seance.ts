import { FORMATS } from '../../core/drawing/layout';
import type { Sheet } from '../../core/drawing/sheet';
import { RegardSurLaFeuille } from '../../render2d/regard';
import { useProjectStore } from '../../state/store';
import { depotDesPlanches } from './depot';
import { Session } from './session';

/**
 * SÉANCE — la session d'édition des planches du projet ouvert, et ce que l'on en voit.
 *
 * ⚠ Elle vit hors de l'écran. On quitte un plan pour regarder la 3D, on y revient : la
 * sélection, le journal, les réglages d'outil et le cadrage sont comme on les avait
 * laissés ; et ce que l'on a copié se colle d'une planche à l'autre.
 */
export const regard = new RegardSurLaFeuille();

export const seance = new Session(depotDesPlanches, regard);

let vue: Pick<Sheet, 'id' | 'format'> | null = null;

/** Ouvre cette planche, ou la même que le modèle vient de redessiner. */
export function ouvrir(sheet: Sheet): void {
  // Une autre feuille se voit d'abord entière ; la même garde le cadrage que l'on avait.
  if (vue?.id !== sheet.id || vue.format !== sheet.format) regard.poser(FORMATS[sheet.format]);
  vue = sheet;
  seance.ouvrir(sheet);
}

/** Une pièce que la 3D demande de voir sur sa planche. */
export interface Cible {
  readonly reperes: readonly string[];
  /** Le rang de la demande : la même, revenue à l'écran, ne se joue pas deux fois. */
  readonly n: number;
}

let montree = 0;

/** Choisit et cadre les repères de cette pièce. */
export function montrerLesReperes({ reperes, n }: Cible): void {
  if (n === montree || reperes.length === 0) return;
  montree = n;
  seance.trouver(reperes);
}

// Un autre projet s'ouvre : sélection, journal et calques masqués étaient à l'ancien.
useProjectStore.subscribe((s, avant) => {
  if (s.chargement === avant.chargement) return;
  vue = null;
  seance.vider();
});
