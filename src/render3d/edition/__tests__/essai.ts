import { filesDe } from '../../files';
import { buildProject } from '../../../core/build/buildProject';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import type { ProjectParams } from '../../../core/model/project';
import type { StructuralModel } from '../../../core/build/types';
import { distance, type Vec3 } from '../../../core/math/vec3';
import { Champ } from '../../champ';
import { DIRECTIONS, vueDEnsemble, type Direction } from '../../ensemble';
import { emprise } from '../../gpu/moteur';
import { piecesDuModele } from '../../pieces';
import { Regard } from '../../regard';
import * as THREE from 'three';
import { enVecteur, reperesDe, type Repere } from '../accrochage';

/** Une vue du bâtiment, sans écran : ce que verrait l'utilisateur qui l'ouvre. */
export interface Vue {
  readonly champ: Champ;
  readonly m: StructuralModel;
  readonly reperes: readonly Repere[];
  /** Pixel où se voit un point. */
  ou(p: Vec3): { x: number; y: number };
}

export function vueDEssai(direction: Direction = DIRECTIONS.iso, projet: ProjectParams = DEFAULT_PROJECT, taille = { l: 1200, h: 800 }): Vue {
  const m = buildProject(projet);
  const pieces = piecesDuModele(m);
  const boite = pieces.reduce((b, p) => b.union(emprise(p)), new THREE.Box3());
  const champ = new Champ(vueDEnsemble(new Regard(), direction, false, { boite, files: null, taille, coin: undefined }), true);
  Object.assign(champ.taille, taille);
  champ.poser(pieces);
  return {
    champ,
    m,
    reperes: reperesDe(m, filesDe(projet.grid)),
    ou: (p) => {
      const e = champ.projeter()(enVecteur(p));
      if (!e) throw new Error('Point derrière l’œil.');
      return e;
    },
  };
}

/** Rapproche l'œil d'un point, qui se retrouve au milieu de la vue. */
export function approcher(v: Vue, p: Vec3, distanceMm: number): void {
  v.champ.regard.cible.copy(enVecteur(p));
  v.champ.regard.distance = distanceMm;
}

export const pres = (a: Vec3, b: Vec3, tol = 0.5): boolean => distance(a, b) <= tol;
