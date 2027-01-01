import * as THREE from 'three';
import { cadrer, type Marges } from './cadrage';
import { boutsDesFiles, type FilesPosees } from './files';
import { coinsDe } from './gpu/ombres';
import { Regard } from './regard';

/** Vues normalisées du dessinateur. */
export type StandardView = 'iso' | 'face' | 'cote' | 'dessus' | 'arriere';

/** Direction de l'œil, vue du bâtiment. */
export type Direction = readonly [number, number, number];

export const DIRECTIONS: Readonly<Record<StandardView, Direction>> = {
  iso: [0.8, -0.8, 0.6],
  face: [0, -1, 0],
  arriere: [0, 1, 0],
  cote: [-1, 0, 0],
  dessus: [0, 0, 1],
};

/** Ce qu'il faut montrer, et la place qu'on a pour cela. */
export interface Lieu {
  readonly boite: THREE.Box3;
  /** Files tracées au sol, à cadrer avec le bâtiment. */
  readonly files: FilesPosees | null;
  /** La vue (px). */
  readonly taille: { readonly l: number; readonly h: number };
  /** Coin supérieur droit que prennent les commandes (px). */
  readonly coin: { readonly l: number; readonly h: number } | undefined;
}

/**
 * VUE D'ENSEMBLE — tout le bâtiment, et ses files, vu depuis une direction.
 *
 * ⚠ De face, de côté ou de dessus, la vue est une ÉLÉVATION, sans perspective :
 * c'est ainsi que ces vues se lisent sur un plan, et les hauteurs s'y comparent.
 */
export function vueDEnsemble(depuis: Regard, direction: Direction, sansFuite: boolean, lieu: Lieu): Regard {
  const r = new Regard().copier(depuis);
  r.orienter(new THREE.Vector3(...direction));
  r.fuite = sansFuite || direction.filter((c) => c !== 0).length === 1 ? 0 : 1;
  const { boite, files, taille, coin } = lieu;
  if (boite.isEmpty()) return r;

  const points = coinsDe(boite);
  let marges: Marges = { gauche: 20, droite: 20, haut: 20, bas: 20 };
  cadrer(r, points, taille, marges);
  if (files) {
    // La place des files dépend d'où l'on est : on les pose, puis on recadre avec elles.
    points.push(...boutsDesFiles(files, { oeil: r.oeil(), vers: r.axes().vers, parallele: r.parallele }));
    marges = { gauche: 30, droite: 30, haut: 24, bas: 44 };
    cadrer(r, points, taille, marges);
  }
  // Dans une vue étroite, éviter le coin réduirait le bâtiment à une vignette.
  if (!coin || coin.l > taille.l / 3) return r;
  const dessous = [0, 0.5, 1].some((u) =>
    [0, 0.5, 1].some((v) => r.tirer(taille.l - u * coin.l, v * coin.h, taille).intersectsBox(boite)),
  );
  if (dessous) cadrer(r, points, taille, { ...marges, droite: coin.l });
  return r;
}
