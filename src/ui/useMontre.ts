import { sansObjet } from '../core/model/sansObjet';
import { useProjectStore } from '../state/store';

/**
 * Ce réglage se montre-t-il ? Pas s'il ne change rien au bâtiment décrit : les platines
 * d'about sous une ferme, le jarret de faîtage d'un toit à une pente…
 */
export function useMontre(): (chemin: string) => boolean {
  const project = useProjectStore((s) => s.project);
  return (chemin) => !sansObjet(chemin, project);
}
