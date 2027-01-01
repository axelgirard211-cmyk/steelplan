import { applyPatches, castDraft, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import { create } from 'zustand';
import { controler } from '../core/build/controle';
import { suivreLeBloc } from '../core/edition3d/bloc';
import { DEFAULT_PROJECT } from '../core/model/defaults';
import type { ProjectParams } from '../core/model/project';
import { isValid, validateProject, type Issue } from '../core/model/validate';
import { effectif, memeOuvrage, oublier } from './effectif';

enablePatches();

/**
 * Une entrée d'historique ne stocke PAS un instantané du projet mais la liste
 * des modifications élémentaires (patches) et leur inverse : quelques centaines
 * d'octets par édition au lieu de plusieurs dizaines de kilo-octets. C'est ce
 * qui rend l'annulation illimitée sans coût mémoire.
 */
interface HistoryEntry {
  readonly label: string;
  readonly redo: readonly Patch[];
  readonly undo: readonly Patch[];
}

interface AppState {
  project: ProjectParams;
  issues: readonly Issue[];
  past: readonly HistoryEntry[];
  future: readonly HistoryEntry[];
  /**
   * Incrémenté à chaque projet chargé (ouverture, gabarit, restauration). Ce qui
   * se souvient d'un état antérieur — le dernier modèle valide — doit l'oublier
   * quand ce numéro change : il appartiendrait à un AUTRE projet.
   */
  chargement: number;

  /** Applique une modification au projet et l'inscrit dans l'historique, avec ce qu'elle entraîne : voir `emmenerLeBloc`. */
  edit(label: string, recipe: (draft: Draft<ProjectParams>) => void): void;
  /** Remplace tout le projet (ouverture de fichier, gabarit) : vide l'historique. */
  loadProject(p: ProjectParams): void;
  undo(): void;
  redo(): void;
}

export const useProjectStore = create<AppState>((set, get) => ({
  project: DEFAULT_PROJECT,
  issues: controler(DEFAULT_PROJECT),
  past: [],
  future: [],
  chargement: 0,

  edit(label, recipe) {
    const { project } = get();
    const [saisi, redo, undo] = produceWithPatches(project, recipe);
    if (redo.length === 0) return; // édition sans effet : on n'encombre pas l'historique
    const [next, puis, avant] = produceWithPatches(saisi, emmenerLeBloc(project, saisi));
    set((s) => ({
      project: next,
      issues: controler(next),
      past: [...s.past, { label, redo: [...redo, ...puis], undo: [...avant, ...undo] }],
      future: [],
    }));
  },

  loadProject(p) {
    oublier();
    set((s) => ({ project: p, issues: controler(p), past: [], future: [], chargement: s.chargement + 1 }));
  },

  undo() {
    const { past, project } = get();
    const last = past[past.length - 1];
    if (!last) return;
    const next = applyPatches(project, last.undo as Patch[]);
    set((s) => ({
      project: next,
      issues: controler(next),
      past: past.slice(0, -1),
      future: [last, ...s.future],
    }));
  },

  redo() {
    const { future, project } = get();
    const first = future[0];
    if (!first) return;
    const next = applyPatches(project, first.redo as Patch[]);
    set((s) => ({
      project: next,
      issues: controler(next),
      past: [...s.past, first],
      future: future.slice(1),
    }));
  },
}));

/**
 * Ce que la saisie `apres` change aussi aux retouches : un bâtiment mené ailleurs à la main y reste,
 * avec ce que ses nouveaux paramètres lui ajoutent.
 *
 * ⚠ Compté depuis le dernier projet VALIDE. « 22 000 » se tape sur un champ que l'on vide d'abord : la
 * portée nulle qui passe entre les deux n'a pas de bâtiment, et n'en déplace aucun.
 */
function emmenerLeBloc(avant: ProjectParams, apres: ProjectParams): (d: Draft<ProjectParams>) => void {
  const rien = (): void => undefined;
  const aLaMain = (p: ProjectParams): boolean => p.retouches3d === apres.retouches3d && p.freeMembers === apres.freeMembers;
  // Une retouche dit elle-même où elle mène les pièces.
  if (!aLaMain(avant) || Object.keys(apres.retouches3d.barres).length === 0) return rien;
  const { projet, modele } = effectif(avant);
  if (!aLaMain(projet) || memeOuvrage(projet, apres) || !isValid(validateProject(apres))) return rien;
  let r: ReturnType<typeof suivreLeBloc>;
  try {
    r = suivreLeBloc(projet, modele, apres);
  } catch {
    return rien; // Ce que le générateur ne sait pas construire se dit ailleurs : voir `effectif`.
  }
  return r === null
    ? rien
    : (d) => {
        d.freeMembers = castDraft(r.freeMembers);
        d.retouches3d = castDraft(r.retouches3d);
      };
}

/** Sélecteurs utilitaires. */
export const selectCanUndo = (s: AppState): boolean => s.past.length > 0;
export const selectCanRedo = (s: AppState): boolean => s.future.length > 0;
export const selectErrors = (s: AppState): readonly Issue[] =>
  s.issues.filter((i) => i.level === 'erreur');
export const selectWarnings = (s: AppState): readonly Issue[] =>
  s.issues.filter((i) => i.level === 'avertissement');
