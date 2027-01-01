import { plateMassKg } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import { surSesFiles } from '../edition3d/bloc';
import type { ProjectParams } from '../model/project';
import { boltList, type BoltLine } from './boulonnerie';
import { debitList, toleList, type DebitLine, type ToleLine } from './debit';
import { enveloppeBom, type EnveloppeBom } from './enveloppe';
import { projectTotals, weldList, type ProjectTotals, type WeldLine } from './totals';

/**
 * NOMENCLATURES du projet, en un seul objet.
 *
 * Comme le modèle et le dossier de plans, c'est une fonction pure : rien n'est
 * stocké, tout est reconstruit. Une nomenclature qu'on « régénère » à la main
 * finit toujours par ne plus correspondre aux plans qu'elle accompagne.
 */
export interface Bom {
  readonly debit: readonly DebitLine[];
  readonly toles: readonly ToleLine[];
  readonly bolts: readonly BoltLine[];
  readonly welds: readonly WeldLine[];
  /** Couverture, bardage et fermetures — hors du tonnage d'acier. */
  readonly enveloppe: EnveloppeBom;
  readonly totals: ProjectTotals;
}

export function buildBom(p: ProjectParams, model: StructuralModel): Bom {
  const debit = debitList(model);
  const toles = toleList(model, plateMassKg);
  const bolts = boltList(p, model);
  const welds = weldList(model);
  const pose = surSesFiles(p, model);
  return {
    debit,
    toles,
    bolts,
    welds,
    enveloppe: enveloppeBom(pose.projet, pose.modele),
    totals: projectTotals(p, model, debit, toles, bolts),
  };
}

export type { BoltLine, DebitLine, EnveloppeBom, ProjectTotals, ToleLine, WeldLine };
export { boltLength, boltMass } from './boulonnerie';
export {
  boulonnerieToCsv,
  chiffrageToCsv,
  colisageToCsv,
  debitToCsv,
  enveloppeToCsv,
  souduresToCsv,
  tolesToCsv,
  totauxToCsv,
} from './csv';
