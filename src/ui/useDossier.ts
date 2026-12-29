import { useMemo } from 'react';
import type { StructuralModel } from '../core/build/types';
import { buildBom } from '../core/bom/index';
import type { ChecksReport } from '../core/checks/types';
import { buildSheets } from '../core/drawing/buildSheets';
import type { RetouchesDePlanche } from '../core/drawing/retouches';
import type { Sheet } from '../core/drawing/sheet';
import { retouchee } from '../core/drawing/suiviDesRetouches';
import type { ProjectParams } from '../core/model/project';
import { checksReport, projetEffectif, structuralModel, useChecksReport, useProjetEffectif, useStructuralModel } from '../state/derived';
import { useProjectStore } from '../state/store';

/**
 * LE DOSSIER DE PLANS GÉNÉRÉ, et les retouches du dessinateur.
 *
 * Un seul calcul pour l'onglet Plans et l'éditeur de planches : deux dossiers
 * construits chacun de leur côté finiraient par différer d'une planche — et la
 * centaine de planches coûte assez cher pour n'être tirée qu'une fois par état du
 * modèle.
 *
 * ⚠ À n'appeler que là où des planches se montrent. L'écran d'édition 3D le demandait
 * pour la seule liste « Voir en 2D » : chaque retouche tirait toute la liasse avant de
 * rendre la main (0,3 s à vingt travées).
 *
 * ⚠ Les retouches sont lues dans la SAISIE, pas dans le projet effectif : une
 * retouche ne régénère rien, elle se pose par-dessus. Sauf une planche que la main
 * ajoute, retitre ou retire : le dossier se renumérote.
 */

interface Cache {
  readonly model: StructuralModel;
  readonly project: ProjectParams;
  readonly checks: ChecksReport;
  /** Les planches ajoutées à la main, sans ce que l'on y a dessiné. */
  readonly ajoutees: string;
  readonly dossier: readonly Sheet[];
}
let cache: Cache | null = null;

const ajouteesDe = (l: readonly RetouchesDePlanche[]): string => JSON.stringify(l.flatMap(({ planche, titre, feuille: f }) => (f ? [[planche, titre, f.format, f.echelle, f.postes]] : [])));

function dossierDe(model: StructuralModel, project: ProjectParams, checks: ChecksReport, retouches: readonly RetouchesDePlanche[]): readonly Sheet[] {
  const ajoutees = ajouteesDe(retouches);
  if (cache && cache.model === model && cache.project === project && cache.checks === checks && cache.ajoutees === ajoutees) return cache.dossier;
  const dossier = buildSheets(model, { ...project, retouches }, buildBom(project, model), checks);
  cache = { model, project, checks, ajoutees, dossier };
  return dossier;
}

export function useDossier(): { dossier: readonly Sheet[]; retouches: ReadonlyMap<string, RetouchesDePlanche> } {
  const model = useStructuralModel();
  const project = useProjetEffectif();
  const checks = useChecksReport();
  const liste = useProjectStore((s) => s.project.retouches);
  const dossier = dossierDe(model, project, checks, liste);
  const retouches = useMemo(() => new Map(liste.map((x) => [x.planche, x])), [liste]);
  return { dossier, retouches };
}

/** Les planches telles qu'elles s'impriment, retouches posées : pour un export, hors composant. */
export function dossierImprimable(p: ProjectParams): Sheet[] {
  const retouches = new Map(p.retouches.map((r) => [r.planche, r]));
  return dossierDe(structuralModel(p), projetEffectif(p), checksReport(p), p.retouches).map((s) => retouchee(s, retouches.get(s.id)).sheet);
}
