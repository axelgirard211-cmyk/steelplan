import { getProfile } from '../../catalog/index';
import { frameStations, ridgeY } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { EY } from '../../math/vec3';
import { traversesDeFile } from '../buildFrame';
import { jarretsParTraverse } from '../connections/liaisons';
import { faitages } from '../connections/platines';
import { altitudeDe, faceDuGousset, penteDe, premiereFace, sousFaces, type Pignon, type SousFace } from '../sousFaces';
import type { Haunch, Plate } from '../types';

/**
 * LA TÊTE DES POTELETS SOUS UN PORTIQUE : où ils s'arrêtent, comment ils se coupent, et de combien
 * ils s'écartent du faîtage pour que leur gousset ait une face où se souder.
 */

/** Course verticale permise par les oblongs de l'attache de tête, de part et d'autre (mm). */
export function courseDeTete(p: ProjectParams): number {
  return p.secondary.gablePosts.courseTete;
}

/**
 * Jeu entre la tête d'un potelet et la traverse qui le coiffe (mm) : la course
 * de ses oblongs, plus 5 mm.
 *
 * ⚠ Le potelet ne PORTE pas la traverse : il lui transmet le vent, et la laisse
 * fléchir. Arrêté au contact, il reprenait la toiture du pignon dès la première
 * neige — et la vérification, qui ne lui donne que son poids propre, ne le savait
 * pas. Un jeu plus court que la course la rendrait inutile : la traverse
 * toucherait le potelet avant le bout des oblongs.
 */
export function jeuSousTraverse(p: ProjectParams): number {
  return courseDeTete(p) + 5;
}

const lues = new WeakMap<ProjectParams, readonly (readonly SousFace[])[]>();

/** Les faces inférieures du portique de pignon ouest (0) ou est (1), avant que rien d'autre ne soit posé. */
function facesDuPignon(p: ProjectParams, pignon: 0 | 1): readonly SousFace[] {
  const deja = lues.get(p);
  if (deja) return deja[pignon] as readonly SousFace[];
  const files = frameStations(p.grid);
  const faces = [0, files.length - 1].map((i) => {
    const { members, haunches } = traversesDeFile(p, files[i] as number, i, false);
    return facesDuPortique(p, { axe: EY, traverses: members }, haunches);
  });
  lues.set(p, faces);
  return faces[pignon] as readonly SousFace[];
}

/** Les faces inférieures d'un portique, platines de faîtage comprises. */
export function facesDuPortique(p: ProjectParams, { axe, traverses }: Pignon, haunches: readonly Haunch[]): SousFace[] {
  const plates: Plate[] = [];
  faitages(p, traverses, jarretsParTraverse(haunches, traverses), plates);
  return sousFaces(traverses, haunches, plates, axe);
}

/** Tête d'un potelet : l'altitude où s'arrête son axe (mm), et la pente de sa coupe (dz/dy). */
export interface TeteDePotelet {
  readonly z: number;
  readonly pente: number;
}

/**
 * La tête suit la face qui la coiffe, et sa semelle garde le jeu sous toutes celles qu'elle croise.
 * Sous les platines de faîtage, qui descendent plus bas que la traverse, elle est d'équerre.
 *
 * `demi` : de l'axe du potelet au bord de sa section, le long du pignon.
 */
export function teteSous(faces: readonly SousFace[], y: number, demi: number, jeu: number): TeteDePotelet {
  // La platine de faîtage tient aussi son jeu de côté : la traverse bouge, le potelet non.
  const largeur = (f: SousFace): number => demi + (f.quoi === 'faitage' ? jeu : 0);
  const croisees = faces.filter((f) => f.de.y < y + largeur(f) && f.a.y > y - largeur(f));
  const axe = premiereFace(faces.filter((f) => f.quoi !== 'faitage'), y);
  const pente = !axe || croisees.some((f) => f.quoi === 'faitage') ? 0 : penteDe(axe);
  let z = axe ? altitudeDe(axe, y) - jeu : Infinity;
  for (const f of croisees) {
    for (const q of [Math.max(f.de.y, y - largeur(f)), Math.min(f.a.y, y + largeur(f))]) {
      const plafond = altitudeDe(f, q) - jeu - pente * (q - y);
      if (plafond < z - 1e-6) z = plafond;
    }
  }
  return { z, pente };
}

/** Celle d'un potelet du pignon ouest (0) ou est (1), selon les réglages. */
export const teteSousLePortique = (p: ProjectParams, y: number, pignon: 0 | 1): TeteDePotelet =>
  teteSous(facesDuPignon(p, pignon), y, getProfile(p.secondary.gablePosts.profile).b / 2, jeuSousTraverse(p));

/** De combien un potelet peut s'écarter de sa place pour tenir sa tête (mm). */
const ECART_MAXI = 150;

/**
 * La place d'un potelet voisin du faîtage.
 *
 * ⚠ Son gousset, sur le côté de l'âme, peut tomber sur la rive des platines : ni sous elles, ni
 * assez loin d'elles pour se souder sous la traverse. Le potelet s'en écarte alors de quelques
 * millimètres, plutôt que de rester sans attache.
 */
export function placeAupresDuFaitage(p: ProjectParams, y: number): number {
  const pr = getProfile(p.secondary.gablePosts.profile);
  if (!p.frame.enabled || p.truss.enabled || p.grid.roofType === 'monopente' || pr.shape !== 'I') return y;
  if (Math.abs(y - ridgeY(p.grid)) > 2 * ECART_MAXI) return y;
  const faces = facesDuPignon(p, 0);
  const t = p.connections.gusset.thickness;
  const tient = (q: number): boolean => [1, -1].some((cote) => faceDuGousset(faces, q + (cote * (pr.tw + t)) / 2, t) !== null);
  for (let e = 0; e <= ECART_MAXI; e++) for (const q of [y - e, y + e]) if (tient(q)) return q;
  return y;
}
