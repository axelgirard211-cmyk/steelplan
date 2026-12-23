import { buildBom } from '../bom/index';
import { valoriser } from '../bom/valorisation';
import { buildProject } from '../build/buildProject';
import { runChecks } from '../checks/index';
import { resumerVerifications } from '../checks/types';
import type { ProjectParams } from '../model/project';

/**
 * L'OUVRAGE D'UN COUP D'ŒIL — ce que l'en-tête garde sous les yeux.
 *
 * Tient-il ? Combien pèse-t-il, combien coûte-t-il ? Trois questions qu'on se
 * pose à chaque réglage, et dont les réponses étaient dans trois onglets.
 */
export interface CoupDoeil {
  /** Taux maximal des barres et des assemblages. */
  readonly tauxMax: number;
  /** Repères et assemblages au-delà de 1,00. */
  readonly enDefaut: number;
  /**
   * Ossature sous αcr = 3 : aucun de ses taux n'est une vérification.
   *
   * ⚠ Distinct de `enDefaut`, et prioritaire sur lui à l'affichage : sans ce
   * drapeau, une ossature hors domaine dont les taux au premier ordre restent
   * sous 1,00 passait au vert sur les onglets.
   */
  readonly horsDomaine: boolean;
  /** Portiques retouchés qui ne tiennent pas, puis ceux que le calcul ne sait pas lire. */
  readonly tombent: number;
  readonly horsCalcul: number;
  /** Masse à livrer, boulons compris. */
  readonly masseKg: number;
  readonly prixHT: number;
}

export function coupDoeil(p: ProjectParams): CoupDoeil {
  const model = buildProject(p);
  const bom = buildBom(p, model);
  return {
    ...resumerVerifications(runChecks(p, model)),
    masseKg: bom.totals.massTotal,
    prixHT: valoriser(bom, p.finition, p.prix).total,
  };
}
