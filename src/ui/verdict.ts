import { direSansAppui, type ResumeDesVerifications } from '../core/checks/types';

/**
 * CE QU'ON VIENT DEMANDER À LA PAGE « VÉRIFIER », en une ligne : ça tient ?
 *
 * ⚠ Le pire l'emporte : ce qui tombe, puis ce que le calcul ne couvre pas, puis les taux.
 *
 * @param pieces y a-t-il des pièces qu'aucun calcul ne couvre ?
 */
export function titreDuVerdict(r: ResumeDesVerifications, pieces: boolean): string {
  if (r.tombent > 0) return r.tombent === 1 ? 'Un portique ne tient pas' : `${r.tombent} portiques ne tiennent pas`;
  if (r.sansAppui > 0) return direSansAppui(r.sansAppui);
  if (r.horsDomaine) return 'Ossature hors domaine — non vérifiée';
  if (r.enDefaut > 0) return r.enDefaut === 1 ? '1 élément à reprendre' : `${r.enDefaut} éléments à reprendre`;
  if (r.sansTaux) return pieces ? 'Aucune pièce n’est vérifiée' : 'Rien à vérifier : la charpente n’a pas de pièce';
  return r.horsCalcul > 0 ? 'Bâtiment vérifié en partie' : 'Bâtiment vérifié';
}
