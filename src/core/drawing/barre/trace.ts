import { getProfile } from '../../catalog/index';
import type { Member } from '../../geometry/member';
import { decimal } from '../../math/nombre';
import { ligneDeTrace, type LigneDeTrace } from '../../model/trusquinage';

/** Positions en travers des trous d'une barre, depuis sa ligne de trace (mm). */
export interface TraceEnTravers {
  readonly ligne: LigneDeTrace;
  /** Trous de la semelle ou de l'aile du haut, de celle du bas, de l'âme ou de l'aile dressée. */
  readonly haut: readonly number[];
  readonly bas: readonly number[];
  readonly ame: readonly number[];
}

export function traceEnTravers(m: Pick<Member, 'profileId' | 'holes'>): TraceEnTravers {
  const ligne = ligneDeTrace(getProfile(m.profileId));
  const file = (valeurs: readonly number[]): number[] => [...new Set(valeurs.map(aTracer))].sort((a, b) => a - b);
  const semelle = (haute: boolean): number[] =>
    file(m.holes.filter((h) => h.through === 'z' && h.at.z >= 0 === haute).map((h) => h.at.y - ligne.y));
  return {
    ligne,
    haut: semelle(true),
    bas: semelle(false),
    ame: file(m.holes.filter((h) => h.through === 'y').map((h) => h.at.z - ligne.z)),
  };
}

/**
 * Une distance telle qu'on la trace : au millimètre, ou au demi quand elle y tombe.
 * ⚠ Un entraxe de 75 met ses trous à 37,5 de l'axe : arrondis au millimètre, l'un se
 * lisait 37 et l'autre 38.
 */
export function aTracer(v: number): number {
  const entier = Math.round(v);
  return Math.abs(v - entier) < 0.45 ? entier : Math.sign(v) * (Math.floor(Math.abs(v)) + 0.5);
}

/** Le même, écrit sans signe : on pointe de part et d'autre de la ligne. */
export function nombreDeTrace(v: number): string {
  const d = Math.abs(aTracer(v));
  return decimal(d, Number.isInteger(d) ? 0 : 1);
}
