import { buildBom } from '../bom/index';
import { buildProject } from '../build/buildProject';
import { runChecks } from '../checks/index';
import { buildSheets } from '../drawing/buildSheets';
import { suivre, retouchee } from '../drawing/suiviDesRetouches';
import type { Progres } from '../fil/servir';
import type { ProjectParams } from '../model/project';
import { validateProject } from '../model/validate';
import { parametresModifies, type ParametreModifie } from './parametres';
import { comparerPieces, type ComparaisonPieces } from './pieces';
import { comparerPlanches, type ComparaisonPlanches } from './planches';

/** Tout ce qui change entre deux états : réglages, pièces, boulons, planches. */
export interface Changements {
  readonly parametres: readonly ParametreModifie[];
  readonly pieces: ComparaisonPieces;
  readonly planches: ComparaisonPlanches;
  /** Planches de l'état d'arrivée où le modèle a changé sous une retouche : à revoir avant de les envoyer. */
  readonly aRevoir: readonly string[];
}

/**
 * Deux dossiers complets sont tirés pour être comparés planche à planche : c'est
 * long, et se demande donc au fil de calcul.
 */
export function changements(avant: ProjectParams, apres: ProjectParams, progres: Progres = () => undefined): Changements {
  progres(0, 3, 'état de départ');
  // Le même cartouche des deux côtés : un client corrigé ne fait pas réémettre cent planches.
  const a = dossier({ ...avant, meta: apres.meta }, 'L’état de départ');
  progres(1, 3, 'état d’arrivée');
  const b = dossier(apres, 'L’état d’arrivée');
  progres(2, 3, 'comparaison');
  return {
    parametres: parametresModifies(avant, apres),
    pieces: comparerPieces(a, b),
    planches: comparerPlanches(a.planches, b.planches),
    aRevoir: b.aRevoir,
  };
}

function dossier(p: ProjectParams, quoi: string) {
  const erreur = validateProject(p).find((i) => i.level === 'erreur');
  if (erreur) throw new Error(`${quoi} ne se construit pas : ${erreur.message}`);
  const model = buildProject(p);
  const bom = buildBom(p, model);
  // Les retouches du dessinateur font partie du tirage : une cote ajoutée se réémet.
  const retouches = new Map(p.retouches.map((r) => [r.planche, r]));
  const generees = buildSheets(model, p, bom, runChecks(p, model));
  return {
    model,
    bom,
    planches: generees.map((s) => retouchee(s, retouches.get(s.id)).sheet),
    aRevoir: suivre(generees, retouches).planches.map((x) => x.sheet.id),
  };
}
