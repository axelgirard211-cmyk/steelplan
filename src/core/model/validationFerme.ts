import { findProfile } from '../catalog/index';
import { ridgeHeight } from './grid';
import type { ProjectParams } from './project';

/**
 * Contrôles de la FERME : ses membrures, ses panneaux, et la place qu'elle laisse au
 * poteau et au passage.
 */
export function verifierFerme(
  p: ProjectParams,
  trameValide: boolean,
  err: (path: string, message: string) => void,
  warn: (path: string, message: string) => void,
): void {
  const { grid: g, truss: t } = p;
  if (!Number.isInteger(t.nPanels) || t.nPanels < 2) err('truss.nPanels', 'Une ferme treillis compte au moins 2 panneaux.');
  if (t.type === 'warren' && t.nPanels % 2 !== 0) {
    warn('truss.nPanels', 'Un treillis Warren se répartit mieux sur un nombre pair de panneaux.');
  }

  const enHaut = g.roofType === 'monopente' ? 'du côté haut' : 'au faîtage';
  const contact = [t.topChordProfile, t.bottomChordProfile].reduce((h, id) => h + (findProfile(id)?.h ?? 0) / 2, 0);
  for (const [path, ou, h] of [
    ['truss.heightAtSupport', 'à l’appui', t.heightAtSupport],
    ['truss.heightAtRidge', enHaut, t.heightAtRidge],
  ] as const) {
    if (!(h > 0)) err(path, `La hauteur de ferme ${ou} : une valeur strictement positive est attendue.`);
    else if (h <= contact) err(path, `À ${h} mm ${ou}, les deux membrures se touchent : il faut plus de ${Math.ceil(contact)} mm entre leurs axes.`);
  }

  // La hauteur à l'égout fausse est déjà signalée : rien à lui comparer.
  if (!trameValide) return;
  // L'entrait repose sur la tête du poteau : la ferme se loge SOUS la hauteur
  // à l'égout, elle ne peut donc pas être plus haute que le bâtiment.
  if (t.heightAtSupport >= g.eaveHeight) {
    err(
      'truss.heightAtSupport',
      `Hauteur de ferme à l'appui (${t.heightAtSupport} mm) supérieure ou égale à la hauteur à l'égout (${g.eaveHeight} mm) : il ne resterait pas de poteau.`,
    );
  } else if (t.heightAtSupport > g.eaveHeight / 2) {
    warn('truss.heightAtSupport', 'La ferme occupe plus de la moitié de la hauteur du bâtiment.');
  }

  /*
   * Entrait retroussé : sa hauteur en haut de pente est libre. ⚠ Plus grande que celle d'un
   * entrait droit, elle le fait DESCENDRE sous ses appuis, et rien ne le disait.
   */
  if (t.straightTie) return;
  const droite = Math.round(t.heightAtSupport + ridgeHeight(g) - g.eaveHeight);
  if (t.heightAtRidge >= ridgeHeight(g)) {
    err('truss.heightAtRidge', `À ${t.heightAtRidge} mm ${enHaut}, la ferme descendrait jusqu’au sol : le toit y est à ${Math.round(ridgeHeight(g))} mm.`);
  } else if (t.heightAtRidge > droite + 1) {
    warn(
      'truss.heightAtRidge',
      `À ${t.heightAtRidge} mm ${enHaut}, l’entrait descend de ${t.heightAtRidge - droite} mm sous ses appuis et réduit le passage : droit, la ferme y ferait ${droite} mm.`,
    );
  }
}
