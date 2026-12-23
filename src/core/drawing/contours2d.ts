import { joindre } from './ensemble2d';
import { flattenArc } from './hatch';
import type { EntiteDessin } from './retouches';
import { bboxDe, type Pt } from './scene';

/**
 * CONTOURS — les surfaces qu'enferment des traits : ce qui se hachure, et ce qui se
 * mesure. ⚠ Tout est en millimètres papier.
 */

/** Flèche d'un arc rendu par des segments : assez pour un dessin. */
const FLECHE = 0.01;
/** Et pour une mesure : l'aire d'un cercle s'écrit au millième. */
const FLECHE_DE_MESURE = 1e-5;

export interface Surface {
  readonly contour: readonly Pt[];
  readonly trous: readonly (readonly Pt[])[];
}

/** Aire signée : positive dans le sens trigonométrique. */
export function aireDe(l: readonly Pt[]): number {
  let s = 0;
  l.forEach((p, i) => {
    const q = l[(i + 1) % l.length] as Pt;
    s += p.x * q.y - q.x * p.y;
  });
  return s / 2;
}

export function perimetreDe(l: readonly Pt[]): number {
  return l.reduce((s, p, i) => s + Math.hypot((l[(i + 1) % l.length] as Pt).x - p.x, (l[(i + 1) % l.length] as Pt).y - p.y), 0);
}

/** Le contour que ferme une entité à elle seule, ou `null`. */
export function contourDe(e: EntiteDessin, finesse = FLECHE): readonly Pt[] | null {
  if (e.kind === 'polyligne') return e.fermee && e.points.length > 2 ? e.points : null;
  if (e.kind === 'cercle') return flattenArc(e.c, e.r, 0, 2 * Math.PI, finesse).slice(0, -1);
  return e.kind === 'hachure' || e.kind === 'remplissage' ? e.contour : null;
}

function estDans(p: Pt, l: readonly Pt[]): boolean {
  let dedans = false;
  for (let i = 0, j = l.length - 1; i < l.length; j = i++) {
    const [a, b] = [l[i] as Pt, l[j] as Pt];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) dedans = !dedans;
  }
  return dedans;
}

/**
 * Les surfaces que bordent ces traits : contours fermés, cercles, et lignes ou arcs
 * qui se touchent bout à bout. Un contour dans un autre y fait un trou ; un contour
 * dans ce trou est de nouveau plein.
 */
export function contoursAHachurer(entites: readonly EntiteDessin[], finesse = FLECHE): Surface[] {
  const ouverts = entites.filter((e) => contourDe(e) === null);
  const contours = [...entites, ...joindre(ouverts, finesse).map((r) => r.entite)]
    .flatMap((e) => {
      const l = contourDe(e, finesse);
      return l ? [l] : [];
    })
    // Le même contour dessiné deux fois se ferait un trou à lui-même.
    .filter((l, i, tous) => !tous.slice(0, i).some((m) => confondus(l, m)));
  const autour = contours.map((l) => contours.filter((m) => m !== l && englobe(m, l)));
  return contours.flatMap((contour, i) => {
    const niveau = (autour[i] as unknown[]).length;
    if (niveau % 2 === 1) return [];
    return [{ contour, trous: contours.filter((_, j) => (autour[j] as unknown[]).length === niveau + 1 && (autour[j] as readonly (readonly Pt[])[]).includes(contour)) }];
  });
}

/** Aire et périmètre de ces surfaces (mm papier), leurs trous déduits de l'une et ajoutés à l'autre. */
export function mesurerDes(l: readonly Surface[]): { readonly aire: number; readonly perimetre: number } {
  const somme = (f: (m: readonly Pt[]) => number, trou: 1 | -1): number => l.reduce((s, x) => s + f(x.contour) + x.trous.reduce((t, h) => t + trou * f(h), 0), 0);
  return { aire: somme((m) => Math.abs(aireDe(m)), -1), perimetre: somme(perimetreDe, 1) };
}

/** Les surfaces que bordent ces traits, assez finement rendues pour les mesurer. */
export const surfacesDe = (entites: readonly EntiteDessin[]): Surface[] => contoursAHachurer(entites, FLECHE_DE_MESURE);

/** Au centième près : deux traits l'un sur l'autre ne sont pas dessinés plus finement. */
const JEU = 0.01;

function confondus(l: readonly Pt[], m: readonly Pt[]): boolean {
  const [a, b] = [bboxDe(l), bboxDe(m)];
  return [a.min.x - b.min.x, a.min.y - b.min.y, a.max.x - b.max.x, a.max.y - b.max.y, Math.abs(aireDe(l)) - Math.abs(aireDe(m))].every((d) => Math.abs(d) <= JEU);
}

/** Le contour `m` contient-il `l` tout entier ? */
function englobe(m: readonly Pt[], l: readonly Pt[]): boolean {
  const [a, b] = [bboxDe(m), bboxDe(l)];
  if (b.min.x < a.min.x - JEU || b.min.y < a.min.y - JEU || b.max.x > a.max.x + JEU || b.max.y > a.max.y + JEU) return false;
  return Math.abs(aireDe(m)) > Math.abs(aireDe(l)) && l.every((p) => estDans(p, m));
}
