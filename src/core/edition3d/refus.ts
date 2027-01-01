import { lireFacultatifsDeBarre, lireRetouches3d } from '../io/lireRetouches3d';
import { validateProject } from '../model/validate';
import type { ProjectParams } from '../model/project';

/** Le geste n'écrit rien, et dit pourquoi à celui qui l'a fait. */
export class Refus extends Error {}

/**
 * POURQUOI une retouche ne peut pas être gardée ; vide si elle le peut.
 *
 * ⚠ Le lecteur de fichiers a le dernier mot. Une valeur qu'il refuse — un trou de
 * deux mètres, une coupe à quatre-vingt-cinq degrés — donnerait un modèle, qui
 * s'enregistrerait, et un fichier qui ne se rouvrirait plus.
 */
export function motifsDeRefus(p: ProjectParams): string[] {
  const erreurs = validateProject(p).filter((x) => x.level === 'erreur');
  if (erreurs.length > 0) return erreurs.map((x) => x.message);
  try {
    lireRetouches3d(p.retouches3d, 'retouches3d');
    p.freeMembers.forEach((b, i) => lireFacultatifsDeBarre(b, `freeMembers[${i}]`));
    return [];
  } catch (e) {
    return [e instanceof Error ? e.message : String(e)];
  }
}
