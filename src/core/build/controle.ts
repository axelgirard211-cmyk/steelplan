import type { ProjectParams } from '../model/project';
import { isValid, validateProject, type Issue } from '../model/validate';
import { ouverturesRefusees } from './secondaire/ouvertures';

/**
 * CONTRÔLE DU MODÈLE — ce que la saisie a de faux, et ce que le bâtiment n'a pas pu
 * recevoir.
 *
 * ⚠ `validateProject` ne lit que les paramètres. Un portail que le poteau d'un entraxe
 * changé venait couper sortait du bâtiment : la fiche des ouvertures le disait, mais le
 * contrôle annonçait « aucune anomalie », et l'étape restait cochée.
 */
export function controler(p: ProjectParams): Issue[] {
  const issues = validateProject(p);
  // Sur une trame fausse, toutes les ouvertures seraient mal placées : une seule faute à la fois.
  if (!isValid(issues)) return issues;
  return [
    ...issues,
    ...ouverturesRefusees(p).map(
      ({ ouverture, raison }): Issue => ({
        level: 'avertissement',
        path: `ouvertures.${ouverture.id}`,
        message: `Ouverture ${ouverture.id} ni percée ni dessinée — ${raison}.`,
      }),
    ),
  ];
}
