import type { Direction } from '../../render3d/ensemble';
import type { Axes } from '../../render3d/regard';

/**
 * GÉOMÉTRIE DU CUBE DE VUES — ses faces, ses vingt-six directions, et la matrice
 * qui le tourne comme le bâtiment.
 *
 * ⚠ Les faces portent les noms du DOSSIER — façade avant, pignon ouest —, non
 * « face » et « côté » : « le long pan avant » désigne alors la même chose dans la
 * vue et sur la planche.
 */

export interface FaceDuCube {
  readonly nom: string;
  /** Ce que montre la vue, dit en toutes lettres. */
  readonly titre: string;
  /** Droite, haut et normale de la face, dans le repère du bâtiment. */
  readonly droite: Direction;
  readonly haut: Direction;
  readonly normale: Direction;
}

export const FACES: readonly FaceDuCube[] = [
  { nom: 'Avant', titre: 'Façade avant (long pan, file A)', droite: [1, 0, 0], haut: [0, 0, 1], normale: [0, -1, 0] },
  { nom: 'Arrière', titre: 'Façade arrière (long pan, file B)', droite: [-1, 0, 0], haut: [0, 0, 1], normale: [0, 1, 0] },
  { nom: 'Ouest', titre: 'Pignon ouest (file 1)', droite: [0, -1, 0], haut: [0, 0, 1], normale: [-1, 0, 0] },
  { nom: 'Est', titre: 'Pignon est (dernière file)', droite: [0, 1, 0], haut: [0, 0, 1], normale: [1, 0, 0] },
  { nom: 'Dessus', titre: 'Vue de dessus', droite: [1, 0, 0], haut: [0, 1, 0], normale: [0, 0, 1] },
  { nom: 'Dessous', titre: 'Vue de dessous', droite: [1, 0, 0], haut: [0, -1, 0], normale: [0, 0, -1] },
];

const somme = (...v: readonly (readonly [number, Direction])[]): Direction => {
  const c = (k: 0 | 1 | 2): number => v.reduce((s, [f, d]) => s + f * d[k], 0);
  return [c(0), c(1), c(2)];
};

/**
 * Direction de vue d'une zone d'une face : −1, 0 ou 1 vers la droite et vers le
 * haut. Le milieu montre la face ; un bord, l'arête ; un coin, l'angle.
 */
export const directionDe = (f: FaceDuCube, i: number, j: number): Direction =>
  somme([1, f.normale], [i, f.droite], [j, f.haut]);

/** Nom d'une direction : « Avant, est, dessus ». */
export const nommer = (d: Direction): string =>
  FACES.filter((f) => f.normale.some((c, k) => c !== 0 && c === d[k]))
    .map((f, k) => (k === 0 ? f.nom : f.nom.toLowerCase()))
    .join(', ');

const matrice = (x: Direction, y: Direction, z: Direction, o: Direction): string =>
  `matrix3d(${[x, y, z].map((c) => `${c.map((v) => v.toFixed(5)).join(',')},0`).join(',')},${o.map((v) => v.toFixed(3)).join(',')},1)`;

/** Pose d'une face sur un cube de demi-côté `demi` (px). En CSS, Y descend. */
export const poseDeFace = (f: FaceDuCube, demi: number): string =>
  matrice(f.droite, somme([-1, f.haut]), f.normale, somme([demi, f.normale]));

/** Tourne le cube comme l'œil voit le bâtiment. */
export const orientationDuCube = ({ droite: d, haut: h, vers: v }: Axes): string =>
  matrice([d.x, -h.x, v.x], [d.y, -h.y, v.y], [d.z, -h.z, v.z], [0, 0, 0]);
