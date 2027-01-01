import { castDraft } from 'immer';
import type { Retouche } from '../../core/edition3d/carnet';
import { motifsDeRefus } from '../../core/edition3d/refus';
import type { ProjectParams } from '../../core/model/project';
import { essayer, etatModele, projetEffectif, structuralModel } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import type { Depot } from './session';

/**
 * LE PROJET OUVERT, vu par la session d'édition.
 *
 * ⚠ Le modèle d'une retouche est bâti AVANT de l'accepter, par le même cache que les
 * vues : elles n'ont plus rien à construire quand la retouche est écrite, et une
 * géométrie impossible est refusée sans que l'écran l'ait jamais montrée.
 */
const saisi = (): ProjectParams => useProjectStore.getState().project;

export const depotDuProjet: Depot = {
  projet: () => projetEffectif(saisi()),
  modele: () => structuralModel(saisi()),

  refus(r: Retouche) {
    // Un paramètre fautif ailleurs : les vues montrent le dernier état valide, pas celui que l'on retoucherait.
    const actuel = etatModele(saisi());
    if (!actuel.aJour) return [`Corrigez d’abord le projet : ${actuel.raisons[0] ?? 'un paramètre est en erreur'}`];
    const { freeMembers, retouches3d, ouvertures = saisi().ouvertures } = r;
    const candidat: ProjectParams = { ...saisi(), freeMembers, retouches3d, ouvertures };
    const motifs = motifsDeRefus(candidat);
    return motifs.length > 0 ? motifs : essayer(candidat);
  },

  ecrire(libelle: string, r: Retouche) {
    useProjectStore.getState().edit(libelle, (d) => {
      d.freeMembers = castDraft(r.freeMembers);
      d.retouches3d = castDraft(r.retouches3d);
      if (r.ouvertures) d.ouvertures = castDraft(r.ouvertures);
    });
  },

  annuler() {
    const { past, undo } = useProjectStore.getState();
    const libelle = past[past.length - 1]?.label ?? null;
    undo();
    return libelle;
  },

  retablir() {
    const { future, redo } = useProjectStore.getState();
    const libelle = future[0]?.label ?? null;
    redo();
    return libelle;
  },
};
