import type { ProjectParams } from '../model/project';
import { isValid, validateProject, type Issue } from '../model/validate';
import { cotesDeVersant } from '../model/versants';
import { avecPaleesPosees, passagesBarres } from './palees';
import { placeDuRaccord } from './raccord';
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
  const surOuverture = (id: string, message: string): Issue => ({ level: 'avertissement', path: `ouvertures.${id}`, message });
  const pose = avecPaleesPosees(p);
  return [
    ...(pose === p ? issues : validateProject(pose)),
    ...ouverturesRefusees(p).map(({ ouverture: { id }, raison }) => surOuverture(id, `Ouverture ${id} ni percée ni dessinée — ${raison}.`)),
    ...passagesBarres(p).map(({ ouverture: { id }, raison }) => surOuverture(id, `Ouverture ${id} : ${raison}`)),
    ...(raccordSerre(p)
      ? [{ level: 'avertissement', path: 'connections.splice.position', message: JOINT_SERRE } satisfies Issue]
      : []),
  ];
}

const JOINT_SERRE =
  'Aucune place entre les pannes, les potelets et les attaches pour serrer les boulons du joint de traverse : ' +
  'écarter les pannes, ou livrer la traverse d’une pièce.';

function raccordSerre(p: ProjectParams): boolean {
  return p.frame.enabled && p.connections.splice.enabled && cotesDeVersant(p).some((cote) => !placeDuRaccord(p, cote).libre);
}
