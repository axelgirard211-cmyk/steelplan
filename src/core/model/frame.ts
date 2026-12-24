import { findProfile } from '../catalog/index';
import type { SteelGradeId } from '../catalog/types';

/** Type de liaison en pied de poteau. */
export type BaseFixity = 'articule' | 'encastre';

/**
 * Jarret : renfort triangulaire soudé sous la traverse à sa jonction avec le
 * poteau, obtenu en découpant un tronçon du même profil dans la diagonale.
 */
export interface HaunchParams {
  readonly enabled: boolean;
  /** Longueur du jarret suivant le rampant (mm). */
  readonly length: number;
  /** Hauteur totale traverse + renfort au droit du poteau (mm). */
  readonly depth: number;
}

/** Portique à âme pleine : poteaux + traverses. */
export interface FrameParams {
  readonly enabled: boolean;
  readonly columnProfile: string;
  readonly rafterProfile: string;
  readonly grade: SteelGradeId;
  readonly baseFixity: BaseFixity;
  /** Jarret en pied de traverse (jonction poteau). */
  readonly haunch: HaunchParams;
  /** Renfort au faîtage. */
  readonly ridgeHaunch: HaunchParams;
  /**
   * Les portiques de rive (pignons) reprennent moins de charge : on peut y
   * mettre un profil plus léger.
   */
  readonly distinctGableFrame: boolean;
  readonly gableColumnProfile: string;
  readonly gableRafterProfile: string;
}

/** Profils d'un portique : au pignon les siens, quand il en a ; partout ailleurs les courants. */
export function profilsDuPortique(f: FrameParams, pignon: boolean): { readonly poteau: string; readonly traverse: string } {
  return pignon && f.distinctGableFrame
    ? { poteau: f.gableColumnProfile, traverse: f.gableRafterProfile }
    : { poteau: f.columnProfile, traverse: f.rafterProfile };
}

/**
 * Deux poteaux ont-ils la même hauteur de section ? Un profil inconnu ne dit rien.
 *
 * ⚠ Les lisses de long pan se plaquent sur la face extérieure des poteaux, sur un seul plan :
 * un poteau de pignon plus haut y entre, un plus bas laisse les lisses d'angle en l'air.
 */
export function memeHauteurDePoteau(a: string, b: string): boolean {
  const [pa, pb] = [findProfile(a), findProfile(b)];
  return !pa || !pb || Math.abs(pa.h - pb.h) <= 0.5;
}

/**
 * Le portique une fois ses pignons accordés : leurs poteaux reprennent le profil courant quand
 * le leur n'a pas sa hauteur.
 *
 * ⚠ Cocher « Portique de pignon distinct » suspendait le dessin : le profil gardé pour les
 * pignons n'allait pas avec les poteaux du bâtiment, et il fallait le deviner. Changer le
 * profil des poteaux, case cochée, faisait de même.
 */
export function accorderPignon(f: FrameParams): FrameParams {
  return f.distinctGableFrame && !memeHauteurDePoteau(f.columnProfile, f.gableColumnProfile) ? { ...f, gableColumnProfile: f.columnProfile } : f;
}
