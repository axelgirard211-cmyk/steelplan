import { getProfile } from '../../catalog/index';
import type { Pt2 } from '../../geometry/section';
import type { Member } from '../../geometry/member';
import { decimal } from '../../math/nombre';

/**
 * D'OÙ SE TRACENT LES TROUS EN TRAVERS D'UNE BARRE.
 *
 * ⚠ D'une ligne que l'atelier peut marquer. L'axe d'un I est au milieu de sa
 * hauteur et de sa semelle ; le centre de gravité d'une cornière n'est marqué
 * nulle part : la section d'une membrure cotait « 31 depuis l'axe » un trou que le
 * trusquin prend à 65 du talon.
 */
export interface TraceEnTravers {
  /** La ligne de trace, dans le repère de la section. */
  readonly origine: Pt2;
  /** Son nom, tel qu'on l'écrit après « depuis ». */
  readonly nom: string;
  /** Positions des trous depuis elle (mm) : semelle ou aile du haut, du bas, âme ou aile dressée. */
  readonly haut: readonly number[];
  readonly bas: readonly number[];
  readonly ame: readonly number[];
}

export function traceEnTravers(m: Pick<Member, 'profileId' | 'holes'>): TraceEnTravers {
  const pr = getProfile(m.profileId);
  const [origine, nom]: [Pt2, string] =
    pr.shape === 'L'
      ? [{ y: -pr.cy, z: -pr.cz }, 'le talon']
      : pr.shape === 'U'
        ? [{ y: -pr.cy, z: 0 }, 'le dos de l’âme']
        : pr.shape === 'Z' || pr.shape === 'C'
          ? [{ y: -pr.cy, z: -pr.cz }, 'le dos de l’âme et le dessous']
          : [{ y: 0, z: 0 }, 'l’axe'];
  const file = (valeurs: readonly number[]): number[] => [...new Set(valeurs.map((v) => Math.round(v * 10) / 10))].sort((a, b) => a - b);
  const semelle = (haute: boolean): number[] =>
    file(m.holes.filter((h) => h.through === 'z' && h.at.z >= 0 === haute).map((h) => h.at.y - origine.y));
  return {
    origine,
    nom,
    haut: semelle(true),
    bas: semelle(false),
    ame: file(m.holes.filter((h) => h.through === 'y').map((h) => h.at.z - origine.z)),
  };
}

/**
 * Une distance à tracer, sans signe : on pointe de part et d'autre de la ligne. Au
 * demi-millimètre quand elle y tombe — un entraxe impair sur l'axe —, sinon au mm.
 */
export function nombreDeTrace(v: number): string {
  const d = Math.abs(v);
  return decimal(d, Math.abs(d - Math.round(d)) < 0.05 ? 0 : 1);
}
