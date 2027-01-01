import * as THREE from 'three';
import type { StructuralModel } from '../core/build/types';
import type { TauxDUnePiece } from '../core/checks/types';
import {
  ACIER_BOULON,
  ACIER_GALVANISE,
  ACIER_PEINT,
  ACIER_TOLE,
  COULEUR_TOLE,
  ROLE_COLORS,
  couleurDeBarre,
  matiereDeRole,
  type ColorMode,
  type Matiere,
} from './colorMaps';
import { oublierFormes, solideDe } from './formes';
import { fentesDesTubes, formeDeBarre } from './geometrie/barre';
import type { Forme, Pose } from './geometrie/forme';
import { formeDeJarret } from './geometrie/jarret';
import type { Solide } from './geometrie/solide';
import { cordonsDe } from './geometrie/soudures';
import { formeDeTole } from './geometrie/tole';
import { MOTIF, type Surface } from './gpu/table';

/**
 * PIÈCES À L'ÉCRAN — ce que la vue montre du modèle : une forme, une place, un
 * aspect.
 *
 * L'aspect est une FONCTION du mode de lecture, et non une couleur figée : changer
 * de mode de couleur ne fait que la réévaluer, sans refaire une seule géométrie.
 */

export type Famille = 'barre' | 'jarret' | 'tole' | 'cordon' | 'enveloppe';

export type Aspect = (mode: ColorMode, taux: TauxDUnePiece | null) => Surface;

export interface PieceVue {
  readonly id: string;
  readonly famille: Famille;
  readonly solide: Solide;
  readonly pose: Pose;
  readonly aspect: Aspect;
  /** Largeur apparente (mm), en travers de l'axe : règle la force des arêtes. */
  readonly finesse: number;
  /**
   * Pièces que celle-ci suit : un cordon reste tant qu'UNE des deux pièces qu'il
   * soude est affichée. Vide pour une pièce du modèle, qui ne suit qu'elle-même.
   */
  readonly suit: readonly string[];
  /** Ce que l'on désigne en la cliquant : elle-même ; ou, sous un cordon, toutes les soudures qu'il montre. */
  readonly vaut: readonly string[];
}

/** Hors du mode réaliste, une teinte mate : la couleur lue est celle de la légende. */
export const mate = (couleur: number): Surface => ({ couleur, metal: 0, rugosite: 0.75, motif: MOTIF.peint });

const surfaceDe = (m: Matiere): Surface => ({
  couleur: m.couleur,
  metal: m.metalness,
  rugosite: m.roughness,
  motif: m === ACIER_GALVANISE ? MOTIF.zinc : MOTIF.peint,
});

/**
 * Métal déposé, brut de soudage. Plus mat et plus sombre que l'acier alentour :
 * c'est ce qui le distingue à l'œil, avant même sa forme.
 */
const CORDON: Surface = { couleur: 0x8a8f94, metal: 0.35, rugosite: 0.45, motif: MOTIF.cordon };
const CORDON_MAT: Surface = { ...mate(0x7a7f85), motif: MOTIF.cordon };

/** Boulonnerie zinguée. */
export const SURFACE_BOULON: Surface = surfaceDe(ACIER_BOULON);

export function piece(id: string, famille: Famille, f: Forme, aspect: Aspect, suit: readonly string[] = [], vaut: readonly string[] = [id]): PieceVue {
  const solide = solideDe(f);
  // x est l'axe d'une barre et l'épaisseur d'une tôle : la largeur est en travers.
  const finesse = Math.min(solide.max[1] - solide.min[1], solide.max[2] - solide.min[2]);
  return { id, famille, solide, pose: f.pose, aspect, finesse, suit, vaut };
}

/** Boîte d'une pièce dans l'espace, à partir de celle de sa forme. */
export function emprise({ solide: s, pose: { x, y, z, o } }: Pick<PieceVue, 'solide' | 'pose'>): THREE.Box3 {
  const milieu = new THREE.Vector3(o.x, o.y, o.z);
  const demi = new THREE.Vector3();
  [x, y, z].forEach((axe, c) => {
    const [a, b] = [s.min[c] as number, s.max[c] as number];
    milieu.addScaledVector(axe as THREE.Vector3, (a + b) / 2);
    demi.x += (Math.abs(axe.x) * (b - a)) / 2;
    demi.y += (Math.abs(axe.y) * (b - a)) / 2;
    demi.z += (Math.abs(axe.z) * (b - a)) / 2;
  });
  return new THREE.Box3(milieu.clone().sub(demi), milieu.clone().add(demi));
}

/** Barres, jarrets, tôles et cordons du modèle, prêts à dessiner. */
export function piecesDuModele(model: StructuralModel): PieceVue[] {
  const out: PieceVue[] = [];
  const fentes = fentesDesTubes(model.members, model.plates);
  for (const m of model.members) {
    out.push(
      piece(m.id, 'barre', formeDeBarre(m, fentes.get(m.id)), (mode, taux) =>
        mode === 'realiste'
          ? surfaceDe(matiereDeRole(m.role))
          : mate(couleurDeBarre(mode, m.role, m.profileId, taux?.(m.id, m.mark))),
      ),
    );
  }
  for (const h of model.haunches) {
    const f = formeDeJarret(h);
    if (!f) continue;
    out.push(piece(h.id, 'jarret', f, (mode) => (mode === 'realiste' ? surfaceDe(ACIER_PEINT) : mate(ROLE_COLORS.jarret))));
  }
  for (const pl of model.plates) {
    out.push(
      piece(pl.id, 'tole', formeDeTole(pl), (mode) => (mode === 'realiste' ? surfaceDe(ACIER_TOLE) : mate(COULEUR_TOLE))),
    );
  }
  for (const c of cordonsDe(model)) {
    out.push(
      piece(c.soudures[0] ?? '', 'cordon', c, (mode) => (mode === 'realiste' ? CORDON : CORDON_MAT), c.entre, c.soudures),
    );
  }
  oublierFormes(new Set(out.map((p) => p.solide)).size);
  return out;
}
