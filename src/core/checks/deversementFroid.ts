import type { ColdProfile } from '../catalog/types';
import { sectionEfficace } from './froid';

/**
 * DÉVERSEMENT D'UN PROFIL FORMÉ À FROID QUE RIEN NE TIENT — EN 1993-1-3 § 6.2.4.
 *
 * Une panne ou une lisse est vissée à sa peau, et seule sa semelle libre peut se dérober
 * (voir `semelleLibre.ts`). Un chevêtre d'ouverture n'a de peau que d'un côté du vide, et
 * souvent aucune vis : il déverse d'un bloc, comme une poutrelle, entre ses maintiens.
 *
 * La norme renvoie à l'EN 1993-1-1 § 6.3.2.2, courbe b. Le moment critique demande
 * l'inertie de gauchissement, que le catalogue n'a pas : elle fait plus des neuf dixièmes
 * de la raideur d'une tôle de 2 mm. On la calcule sur la ligne moyenne, par l'annexe C.
 */

const E = 210_000;
const G = 81_000;
/** Facteur d'imperfection de la courbe b. */
const ALPHA_B = 0.34;

interface Point {
  readonly y: number;
  readonly z: number;
}

export interface Sectorielles {
  /** Inertie de gauchissement (mm⁶) et de torsion (mm⁴). */
  readonly iw: number;
  readonly it: number;
  /** Centre de cisaillement, dans le repère des points donnés (mm). */
  readonly centre: Point;
}

/**
 * Caractéristiques sectorielles d'une section OUVERTE d'épaisseur constante, donnée par sa
 * ligne moyenne (EN 1993-1-3 annexe C).
 */
export function sectorielles(ligne: readonly Point[], t: number): Sectorielles {
  let [aire, sy, sz, iyy, izz, iyz] = [0, 0, 0, 0, 0, 0];
  let [so, iyo, izo, ioo] = [0, 0, 0, 0];
  let omega = 0;
  for (const [i, b] of ligne.slice(1).entries()) {
    const a = ligne[i] as Point;
    const dA = t * Math.hypot(b.y - a.y, b.z - a.z);
    const w0 = omega;
    omega += a.y * b.z - b.y * a.z;
    /** ∫ f·g dA sur un segment où f et g varient linéairement. */
    const produit = (fa: number, fb: number, ga: number, gb: number): number => ((2 * fa * ga + 2 * fb * gb + fa * gb + fb * ga) * dA) / 6;
    aire += dA;
    sy += ((a.z + b.z) / 2) * dA;
    sz += ((a.y + b.y) / 2) * dA;
    iyy += produit(a.z, b.z, a.z, b.z);
    izz += produit(a.y, b.y, a.y, b.y);
    iyz += produit(a.y, b.y, a.z, b.z);
    so += ((w0 + omega) / 2) * dA;
    iyo += produit(a.y, b.y, w0, omega);
    izo += produit(a.z, b.z, w0, omega);
    ioo += produit(w0, omega, w0, omega);
  }
  // Aux axes passant par le centre de gravité, l'aire sectorielle comptée depuis sa moyenne.
  const [cy, cz] = [sz / aire, sy / aire];
  iyy -= aire * cz * cz;
  izz -= aire * cy * cy;
  iyz -= aire * cy * cz;
  const iyw = iyo - (sz * so) / aire;
  const izw = izo - (sy * so) / aire;
  const iww = ioo - (so * so) / aire;
  const det = iyy * izz - iyz * iyz;
  const centre = { y: (izw * izz - iyw * iyz) / det, z: (izw * iyz - iyw * iyy) / det };
  return { iw: iww + centre.z * iyw - centre.y * izw, it: (aire * t * t) / 3, centre };
}

/** Ligne moyenne d'un Z ou d'un C à lèvres, angles vifs, l'âme sur y = 0. */
function ligneMoyenne(p: ColdProfile): Point[] {
  const z = (p.h - p.t) / 2;
  const levre = p.c - p.t / 2;
  const [haut, bas] = [p.aile - p.t, (p.shape === 'Z' ? -1 : 1) * (p.aile2 - p.t)];
  return [{ y: haut, z: z - levre }, { y: haut, z }, { y: 0, z }, { y: 0, z: -z }, { y: bas, z: -z }, { y: bas, z: levre - z }];
}

/** χLT d'un profil libre entre deux maintiens distants de `l`, moment supposé uniforme (C1 = 1). */
export function chiLTFroid(p: ColdProfile, fy: number, l: number): { chiLT: number; lambdaLT: number; mcr: number; iw: number; it: number } {
  const { iw, it } = sectorielles(ligneMoyenne(p), p.t);
  if (l <= 0) return { chiLT: 1, lambdaLT: 0, mcr: Infinity, iw, it };
  const mcr = (Math.PI / l) * Math.sqrt(E * p.Iz * (G * it + (Math.PI ** 2 * E * iw) / (l * l)));
  const lambdaLT = Math.sqrt((sectionEfficace(p, fy).Weff * fy) / mcr);
  if (lambdaLT <= 0.2) return { chiLT: 1, lambdaLT, mcr, iw, it };
  const phi = 0.5 * (1 + ALPHA_B * (lambdaLT - 0.2) + lambdaLT ** 2);
  return { chiLT: Math.min(1, 1 / (phi + Math.sqrt(phi ** 2 - lambdaLT ** 2))), lambdaLT, mcr, iw, it };
}
