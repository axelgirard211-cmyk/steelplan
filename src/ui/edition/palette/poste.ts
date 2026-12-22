import { castDraft } from 'immer';
import { postesActifs, type Poste } from '../../../core/checks/postes';
import type { Member } from '../../../core/geometry/member';
import type { ProjectParams } from '../../../core/model/project';
import { tientAUneAjoutee } from '../../../core/model/retouches3d';
import { useProjectStore } from '../../../state/store';

/** Le poste du projet où ces barres se règlent d'un coup — toutes les pannes, toutes les traverses — s'il est le même pour toutes. */
export function posteDe(p: ProjectParams, l: readonly Member[]): Poste | null {
  if (l.length === 0 || l.some((b) => tientAUneAjoutee(b.id))) return null;
  return postesActifs(p).find((x) => l.every(x.concerne)) ?? null;
}

/** Change le profil du poste entier : c'est un réglage du projet, et non une retouche de chaque pièce. */
export function changerLePoste(poste: Poste, profil: string): void {
  const { project, edit } = useProjectStore.getState();
  const suivant = poste.poser(project, profil);
  edit(`Profil — ${poste.libelle}`, (d) => {
    const brouillon = d as unknown as Record<string, unknown>;
    // Les seules branches qui changent : l'historique garde ce qui a bougé, pas une copie du projet.
    for (const k of Object.keys(suivant) as (keyof ProjectParams)[]) if (suivant[k] !== project[k]) brouillon[k] = castDraft(suivant[k]);
  });
}
