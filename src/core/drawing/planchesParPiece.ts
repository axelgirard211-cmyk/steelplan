import { buildBom } from '../bom/index';
import { buildProject } from '../build/buildProject';
import { runChecks } from '../checks/index';
import type { ProjectParams } from '../model/project';
import { buildSheets } from './buildSheets';
import { reperer, type Reperage } from './planchesDeLaPiece';

/**
 * Où chaque pièce d'un projet est dessinée.
 *
 * ⚠ Il faut tirer toute la liasse pour le savoir, trois fois le temps d'une retouche :
 * c'est l'affaire du fil de fond, et l'écran n'en reçoit que la table.
 */
export function planchesParPiece(p: ProjectParams): Reperage {
  const m = buildProject(p);
  const reperes = new Set([...m.members.flatMap((b) => [b.mark, b.assemblage]), ...m.plates.map((t) => t.mark), ...m.haunches.map((j) => j.mark)]);
  return reperer(buildSheets(m, p, buildBom(p, m), runChecks(p, m)), reperes);
}
