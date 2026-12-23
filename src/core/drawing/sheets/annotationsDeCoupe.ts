import type { Weld } from '../../geometry/weld';
import { bulleRepere, rayonDeBulle } from '../dimension';
import { pt, type Bbox, type DrawScene, type Pt } from '../scene';
import { symboleSoudure } from '../weldSymbol';

/**
 * CE QUI S'ÉCRIT À CÔTÉ D'UNE PIÈCE SOUDÉE montrée en coupe : sa bulle, et le symbole
 * de chacun de ses cordons.
 *
 * Bulle À DROITE de la pièce, à mi-hauteur, et symboles AU-DESSUS : les cotes occupent
 * le dessous et la gauche. Posés au point le plus éloigné de l'axe, bulle et symbole
 * tombaient l'un sur l'autre, ou sur les cotes.
 */

/** Un cordon, et le milieu de sa ligne sur le papier. */
export interface CordonSurPapier {
  readonly w: Weld;
  readonly at: Pt;
}

/** Une pièce soudée en coupe, telle qu'elle est posée sur le papier. */
export interface PieceEnCoupe {
  readonly repere: string;
  readonly contour: readonly Pt[];
  /** Contour du profil qui la porte, et son axe. */
  readonly profil: readonly Pt[];
  readonly axe: Pt;
  /** Un cordon par gorge, de haut en bas. */
  readonly cordons: readonly CordonSurPapier[];
  /** Un raidisseur a ses cordons sur trois bords : chaque symbole vise le sien. */
  readonly auCordon: boolean;
  /** Où bulle et symboles doivent tenir. */
  readonly zone: Bbox;
}

/** Du bord de la pièce au centre de sa bulle, et d'un symbole au suivant (mm). */
const RECUL = 8;
const PAS_DES_SYMBOLES = 7;
/** Du coude au bout du symbole, longueur écrite comprise (mm). */
const LARGEUR_DU_SYMBOLE = 28;

export function annoterPiece(s: DrawScene, { repere, contour, profil, axe, cordons, auCordon, zone }: PieceEnCoupe): void {
  const xDroit = Math.max(...contour.map((q) => q.x));
  const [yMin, yMax] = [Math.min(...contour.map((q) => q.y)), Math.max(...contour.map((q) => q.y))];
  const milieu = (yMin + yMax) / 2;
  const [xProfil, yProfil] = [Math.max(...profil.map((q) => q.x)), Math.max(...profil.map((q) => q.y))];
  const bulle = pt(Math.min(zone.max.x - 5, Math.max(xDroit, xProfil) + RECUL), Math.max(zone.min.y, Math.min(zone.max.y - 3, milieu)));
  const premier = cordons[0];
  const joint = !premier ? null : premier.w.pourtour ? pt(xProfil, yProfil) : boutDuCordon(contour, premier.at);

  /*
   * La bulle désigne la pièce, la flèche son joint : l'une prend le coin du bas, l'autre
   * celui du haut. ⚠ Au même coin, ou croisées, on ne savait plus laquelle disait quoi.
   */
  const aDroite = contour.filter((q) => q.x > xDroit - 0.5);
  const bas = aDroite.reduce((a, q) => (q.y < a.y ? q : a));
  bulleRepere(s, bulle, bas, repere);

  if (!premier || !joint) return;
  /*
   * Au-dessus de la pièce ; mais le cordon qui fait le tour du profil se rejoint par le
   * côté, à hauteur de sa semelle. ⚠ D'en haut, la flèche passait sur un trou d'ancrage.
   */
  const { pourtour } = premier.w;
  const x = Math.max(pourtour ? xDroit : joint.x, axe.x) + RECUL;
  const y = pourtour ? Math.max(yProfil + 1, bulle.y + rayonDeBulle(repere) + 1.5) : Math.max(yMax + 4, yProfil + 4, bulle.y + PAS_DES_SYMBOLES);
  const coude = pt(Math.min(zone.max.x - LARGEUR_DU_SYMBOLE, x), Math.min(zone.max.y, y));
  for (const [k, c] of cordons.entries()) symboleSoudure(s, auCordon ? c.at : joint, pt(coude.x, coude.y - PAS_DES_SYMBOLES * k), c.w);
}

/** Des coins également proches du cordon, celui du haut à droite : du côté du symbole. */
function boutDuCordon(contour: readonly Pt[], cordon: Pt): Pt {
  const ecart = (q: Pt): number => Math.hypot(q.x - cordon.x, q.y - cordon.y);
  const auPlusPres = Math.min(...contour.map(ecart));
  return contour.filter((q) => ecart(q) <= 1.5 * auPlusPres + 0.3).reduce((a, q) => (q.x + q.y > a.x + a.y ? q : a));
}
