import type { StructuralModel } from '../build/types';
import type { ProjectParams } from '../model/project';
import { aLaMain } from '../model/retouches3d';
import type { Node2 } from './frame2d';
import { modeleDuPlan, type FrameAnalysisModel } from './frameModel';
import { plansDePortique } from './plans';
import { barresAssemblees } from './retouches';

/**
 * LE NOM DES PIEDS — « B3 » : une LETTRE pour la place dans le portique, un
 * NUMÉRO pour la file.
 *
 * ⚠ Un seul endroit les nomme. La descente de charges et le plan de scellement
 * les comptaient chacun de leur côté : il suffisait d'écarter un poteau de dix
 * centimètres pour que le « B3 » de l'un soit le « C3 » de l'autre.
 */

/** Lettre de chaque poteau appuyé d'un portique, par identifiant de barre. */
export function lettresDesPieds(p: ProjectParams, fm: FrameAnalysisModel): Map<string, string> {
  const appuis = [...fm.supports.keys()]
    .map((i) => ({ y: (fm.nodes[i] as Node2).y, poteaux: fm.segments.filter((s) => s.role === 'poteau' && (s.a === i || s.b === i)) }))
    .sort((a, b) => a.y - b.y);
  const lettres = nommer(p, appuis.map((a) => a.y));
  return new Map(appuis.flatMap((a, k) => a.poteaux.map((s) => [s.memberId, lettres[k] as string] as const)));
}

/**
 * A et B sont les deux files de façade, où que la main ait mené leurs poteaux ; un
 * poteau ajouté entre les deux prend la lettre suivante, sans décaler les autres.
 */
function nommer(p: ProjectParams, ys: readonly number[]): string[] {
  const proche = (de: number): number => {
    const l = ys.map((y, k) => ({ k, d: Math.abs(y - de) })).sort((a, b) => a.d - b.d)[0];
    return l && l.d < p.grid.span / 4 ? l.k : -1;
  };
  const [a, b] = [proche(0), proche(p.grid.span)];
  let suivante = 67; // « C »
  return ys.map((_, k) => (k === a ? 'A' : k === b ? 'B' : String.fromCharCode(suivante++)));
}

/** Repère de chaque pied de poteau du bâtiment, « B3 », par identifiant de barre. */
export function reperesDesPieds(p: ProjectParams, model: StructuralModel): Map<string, string> {
  const assemblees = aLaMain(p) ? barresAssemblees(model) : null;
  return new Map(
    plansDePortique(p, model).plans.flatMap((plan) => [...lettresDesPieds(p, modeleDuPlan(p, plan, assemblees))].map(([id, lettre]) => [id, `${lettre}${plan.nom}`] as const)),
  );
}
