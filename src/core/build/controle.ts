import { getProfile, profilesByFamily } from '../catalog/index';
import { profilsDuPortique } from '../model/frame';
import type { ProjectParams } from '../model/project';
import { isValid, validateProject, type Issue } from '../model/validate';
import { cotesDeVersant } from '../model/versants';
import { teteBoulonnable } from './connections/potelets';
import { avecPaleesPosees, passagesBarres } from './palees';
import { placeDuRaccord } from './raccord';
import { gablePostStations } from './secondaire/facades';
import { ouverturesRefusees } from './secondaire/refusDesOuvertures';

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
    ...teteDePoteletSansPlace(p),
  ];
}

/** Un potelet trop menu entre des poteaux larges : sa tête, déportée, n'est plus assez sous la traverse. */
function teteDePoteletSansPlace(p: ProjectParams): Issue[] {
  const { enabled, profile } = p.secondary.gablePosts;
  if (!enabled || gablePostStations(p).length === 0 || teteBoulonnable(p, profile)) return [];
  const plusHaut = profilesByFamily(getProfile(profile).family).find((x) => teteBoulonnable(p, x.id));
  return [
    {
      level: 'avertissement',
      path: 'secondary.gablePosts.profile',
      message:
        `Potelets ${profile} trop étroits entre des poteaux ${profilsDuPortique(p, true).poteau} : leur tête n’a pas la place de se boulonner sous la traverse.` +
        (plusHaut ? ` Prendre au moins un ${plusHaut.id}.` : ''),
    },
  ];
}

const JOINT_SERRE =
  'Aucune place entre les pannes, les potelets et les attaches pour serrer les boulons du joint de traverse : ' +
  'écarter les pannes, ou livrer la traverse d’une pièce.';

function raccordSerre(p: ProjectParams): boolean {
  return p.frame.enabled && p.connections.splice.enabled && cotesDeVersant(p).some((cote) => !placeDuRaccord(p, cote).libre);
}
