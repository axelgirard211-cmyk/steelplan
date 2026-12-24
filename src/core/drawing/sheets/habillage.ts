import { buildingLength, type GridParams } from '../../model/grid';
import { chaineDeCotes, coteLineaire, coteNiveau } from '../dimension';
import { bulleDeFile } from '../reperage';
import { pt, type Bbox, type DrawScene, type Pt } from '../scene';
import { project, type ViewDir } from '../view';

/**
 * HABILLAGE D'UNE ÉLÉVATION — ce qui situe un dessin sans jamais passer dessus :
 * les entraxes et les files dessous, les niveaux à côté.
 */

/** Du bas du dessin à la chaîne, au total et au centre des bulles (mm papier). */
const SOUS = { chaine: 10, total: 17.5, bulles: 27 } as const;
const RAYON_BULLE = 4;
/** Place à garder sous une élévation habillée (mm papier). */
export const HAUTEUR_TRAME = SOUS.bulles + RAYON_BULLE + 1;
/** Place à garder du côté des niveaux (mm papier). */
export const LARGEUR_NIVEAUX = 25;
/** D'un niveau écrit à celui du dessus (mm papier). */
const ENTRE_NIVEAUX = 5;

/**
 * Les axes du bâtiment dans une vue : ses files, du sol à l'égout. Ils comptent dans ce
 * que la feuille doit contenir.
 *
 * ⚠ Ils se tracent même quand la main a effacé ou emporté les pièces qui les tenaient :
 * un bâtiment déplacé d'un bloc envoyait ses bulles et ses cotes à trente mètres du cadre.
 */
export function axesDansLaVue(g: GridParams, v: ViewDir, haut = g.eaveHeight): Pt[] {
  return [0, buildingLength(g)].flatMap((x) => [0, g.span].flatMap((y) => [0, haut].map((z) => project({ x, y, z }, v))));
}

export interface Repere {
  /** Abscisse sur la feuille. */
  readonly x: number;
  /** Abscisse dans le bâtiment (mm). */
  readonly v: number;
  /** Nom de la file ; absent pour un point coté sans nom, faîtage ou potelet. */
  readonly file?: string;
}

/**
 * Entraxes, total et bulles sous une élévation. Les axes des files servent
 * d'attaches aux cotes : ils descendent du dessin jusqu'à leur bulle.
 */
export function trameSousLaVue(s: DrawScene, reperes: readonly Repere[], bas: number): void {
  const l = [...reperes].sort((a, b) => a.x - b.x).filter((r, i, t) => i === 0 || Math.abs(r.x - (t[i - 1] as Repere).x) > 0.2);
  const [premier, dernier] = [l[0], l[l.length - 1]];
  if (!premier || !dernier || l.length < 2) return;
  const detail = l.length > 2;
  const yTotal = bas - (detail ? SOUS.total : SOUS.chaine);
  const options = { attaches: false } as const;
  if (detail) {
    const y = bas - SOUS.chaine;
    chaineDeCotes(s, l.map((r) => pt(r.x, y)), 0, l.slice(1).map((r, i) => Math.abs(r.v - (l[i] as Repere).v)), { ...options, total: false });
  }
  coteLineaire(s, pt(premier.x, yTotal), pt(dernier.x, yTotal), 0, Math.abs(dernier.v - premier.v), options);
  const yBulle = bas - SOUS.bulles;
  for (const r of l) {
    const fin = r.file === undefined ? bas - SOUS.chaine - 2 : yBulle + RAYON_BULLE;
    s.ligne(pt(r.x, bas - 1.5), pt(r.x, fin), 'axe');
    if (r.file !== undefined) bulleDeFile(s, pt(r.x, yBulle), r.file);
  }
}

/**
 * Niveaux du sol, de l'égout et du faîtage, à côté du dessin.
 * ⚠ Posés sur l'axe du poteau, « +6,000 » s'écrivait en travers du jarret.
 *
 * ⚠ Deux niveaux trop proches pour deux lignes d'écriture : celle du second remonte
 * avant son nombre. Décalé vers le dehors, il barrait « +6,000 » de son trait et, sur
 * un bâtiment qui remplit la feuille, passait le cadre.
 */
export function niveauxACote(s: DrawScene, niveaux: readonly { readonly y: number; readonly altitude: number }[], x: number, sens: 1 | -1): void {
  let dernier = -Infinity;
  for (const n of [...niveaux].sort((a, b) => a.y - b.y)) {
    const y = Math.max(n.y, dernier + ENTRE_NIVEAUX);
    dernier = y;
    const depart = x + sens * 3;
    s.ligne(pt(x + sens * 1.5, n.y), pt(depart, n.y), 'cotation');
    coteNiveau(s, pt(depart + sens * 2, y), n.altitude, 17, sens);
    s.ligne(pt(depart, n.y), pt(depart + sens * 2, y), 'cotation');
  }
}

/** Ligne de sol, plus large que le dessin. */
export function solSous(s: DrawScene, dessin: Bbox, y: number): void {
  s.ligne(pt(dessin.min.x - 8, y), pt(dessin.max.x + 8, y), 'contour');
}
