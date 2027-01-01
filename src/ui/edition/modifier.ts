import { useNavigation } from '../../state/navigation';

/**
 * Ouvre des pièces dans l'écran d'édition, choisies et cadrées.
 *
 * ⚠ Chargé à la demande : la page du modèle n'a pas à emporter les commandes d'édition.
 */
export async function modifierEn3d(ids: readonly string[]): Promise<void> {
  const { seance, vueDuProjet } = await import('./seance');
  // Une pièce masquée là-bas s'y ouvrirait invisible.
  vueDuProjet.toutAfficher();
  seance.choisir(ids);
  vueDuProjet.cadrer(ids);
  useNavigation.getState().modifierEn3d();
}
