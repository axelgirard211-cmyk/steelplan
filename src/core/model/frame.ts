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

/** Ce qu'il faut du projet pour nommer les profils de ses portiques. */
interface Ossature {
  readonly frame: FrameParams;
  readonly grid: { readonly nBays: number };
}

/** Profils des deux pièces d'un portique. */
export interface ProfilsDePortique {
  readonly poteau: string;
  readonly traverse: string;
}

/**
 * Les pignons ont-ils un portique à eux ?
 *
 * ⚠ D'une seule travée, le bâtiment n'a que ses deux pignons : aucun portique courant dont les
 * distinguer. La case restée cochée y laissait des profils courants qui ne posaient plus rien,
 * et relevait tout l'ouvrage pour aligner ses traverses sur celle d'un portique absent.
 */
export function pignonsDistincts(p: Ossature): boolean {
  return p.frame.distinctGableFrame && p.grid.nBays > 1;
}

/** Profils d'un portique : au pignon les siens, quand il en a ; partout ailleurs les courants. */
export function profilsDuPortique(p: Ossature, pignon: boolean): ProfilsDePortique {
  const f = p.frame;
  return pignon && pignonsDistincts(p)
    ? { poteau: f.gableColumnProfile, traverse: f.gableRafterProfile }
    : { poteau: f.columnProfile, traverse: f.rafterProfile };
}

/** Les portiques à nommer en décrivant le bâtiment : les courants, et les pignons s'ils en diffèrent. */
export function portiquesDuBatiment(p: Ossature): { readonly courant: ProfilsDePortique; readonly pignon: ProfilsDePortique | null } {
  const [courant, pignon] = [profilsDuPortique(p, false), profilsDuPortique(p, true)];
  // Sous une ferme, le profil de traverse ne pose rien.
  const autre = pignon.poteau !== courant.poteau || (p.frame.enabled && pignon.traverse !== courant.traverse);
  return { courant, pignon: autre ? pignon : null };
}

/** Les profils qu'une pièce prend d'un portique à l'autre, le courant d'abord, chacun une fois. */
export function profilsEmployes(p: Ossature, piece: keyof ProfilsDePortique): string[] {
  return [...new Set([profilsDuPortique(p, false)[piece], profilsDuPortique(p, true)[piece]])];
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
