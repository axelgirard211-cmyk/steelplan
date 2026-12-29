import { castDraft } from 'immer';
import { nouvellePlanche, type FeuilleAjoutee } from '../../core/drawing/planchesAjoutees';
import type { RetouchesDePlanche } from '../../core/drawing/retouches';
import type { Sheet } from '../../core/drawing/sheet';
import { useProjectStore } from '../../state/store';
import type { Depot } from './session';

const retirer = (planche: string, libelle: string): void =>
  useProjectStore.getState().edit(libelle, (d) => {
    d.retouches = d.retouches.filter((x) => x.planche !== planche);
  });

/** Jette les retouches d'une planche que le dossier n'a plus. Ctrl+Z les rend. */
export const oublierLesRetouches = ({ planche, titre }: RetouchesDePlanche): void => retirer(planche, `Oublier les retouches de « ${titre ?? planche} »`);

/** Ajoute au dossier une planche blanche, et rend son nom. */
export function ajouterUnePlanche(feuille: Omit<FeuilleAjoutee, 'modele'>): string {
  const { project, edit } = useProjectStore.getState();
  const r = nouvellePlanche(project.retouches, feuille);
  edit(`Ajouter « ${r.titre} »`, (d) => void d.retouches.push(castDraft(r)));
  return r.planche;
}

/** Retire du dossier une planche ajoutée, et ce que l'on y a dessiné. Ctrl+Z la rend. */
export const retirerLaPlanche = ({ planche, titre }: RetouchesDePlanche): void => retirer(planche, `Retirer « ${titre ?? planche} » du dossier`);

/** LES RETOUCHES DU PROJET OUVERT, vues par la session d'édition des planches. */
export const depotDesPlanches: Depot = {
  retouches: (planche) => useProjectStore.getState().project.retouches.find((x) => x.planche === planche),

  ecrire(sheet: Sheet, libelle: string, r: RetouchesDePlanche) {
    useProjectStore.getState().edit(`Plan « ${sheet.titre} » — ${libelle}`, (d) => {
      const i = d.retouches.findIndex((x) => x.planche === sheet.id);
      // Une planche rendue telle quelle ne laisse pas de retouches vides dans le fichier ; ajoutée à la main, elle y est, même blanche.
      const reste = r.feuille ? [castDraft(r)] : r.ajouts.length + r.masques.length > 0 ? [castDraft({ ...r, titre: sheet.titre })] : [];
      if (i >= 0) d.retouches.splice(i, 1, ...reste);
      else d.retouches.push(...reste);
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
