import { runChecks } from '../core/checks/index';
import type { ChecksReport } from '../core/checks/types';
import type { StructuralModel } from '../core/build/types';
import type { ProjectParams } from '../core/model/project';
import { effectif, type EtatModele } from './effectif';
import { useProjectStore } from './store';

export { essayer, type EtatModele } from './effectif';

/**
 * Mémoïsation du modèle structurel.
 *
 * Le projet étant immuable, son identité suffit de clé : tant que l'utilisateur
 * ne modifie rien, `buildProject` n'est appelé qu'une fois, quel que soit le
 * nombre de vues qui consomment le modèle (3D, plans, nomenclatures…).
 */
export function structuralModel(p: ProjectParams): StructuralModel {
  return effectif(p).modele;
}

export function useStructuralModel(): StructuralModel {
  return structuralModel(useProjectStore((s) => s.project));
}

/**
 * Le projet DONT EST TIRÉ le modèle affiché.
 *
 * ⚠ À employer partout où un calcul combine le projet ET le modèle —
 * nomenclature, dossier de plans, chiffrage. Mêler la saisie fautive au dernier
 * modèle valide reviendrait à coter un bâtiment de portée nulle sur la géométrie
 * d'un bâtiment de 20 m : ni l'un ni l'autre.
 */
/** Le projet effectif, hors composant : pour un calcul différé. */
export function projetEffectif(p: ProjectParams): ProjectParams {
  return effectif(p).projet;
}

export function useProjetEffectif(): ProjectParams {
  return effectif(useProjectStore((s) => s.project)).projet;
}

/** Infobulle des exports refusés tant que la saisie est invalide. */
export const SAISIE_INVALIDE =
  'Saisie invalide : l’export ne correspondrait pas à la saisie. Corrigez-la dans Concevoir → Paramètres.';

/** Les vues montrent-elles la saisie, et sinon pourquoi ? */
export function useEtatModele(): EtatModele {
  return effectif(useProjectStore((s) => s.project)).etat;
}

/** Le même, hors composant. */
export const etatModele = (p: ProjectParams): EtatModele => effectif(p).etat;

/**
 * Mémoïsation du rapport de vérification, sur le même principe.
 *
 * Le calcul enchaîne une douzaine de résolutions de système : il ne doit pas être
 * relancé à chaque rendu de composant. Le projet étant immuable, son identité
 * suffit encore de clé.
 *
 * ⚠ Calculé sur le projet EFFECTIF, comme le modèle. Un calcul qui échouerait
 * malgré tout garde le dernier rapport obtenu plutôt que d'emporter l'écran.
 */
let cacheChecks: { cle: ProjectParams; valeur: ChecksReport } | null = null;
let dernierRapport: ChecksReport | null = null;

export function checksReport(p: ProjectParams): ChecksReport {
  const e = effectif(p);
  if (cacheChecks && cacheChecks.cle === e.projet) return cacheChecks.valeur;
  try {
    const valeur = runChecks(e.projet, e.modele);
    cacheChecks = { cle: e.projet, valeur };
    dernierRapport = valeur;
    return valeur;
  } catch (err) {
    if (dernierRapport) return dernierRapport;
    throw err;
  }
}

export function useChecksReport(): ChecksReport {
  return checksReport(useProjectStore((s) => s.project));
}
