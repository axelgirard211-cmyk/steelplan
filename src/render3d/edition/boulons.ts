import * as THREE from 'three';
import { diametreNominal, type BoltPlacement } from '../../core/build/bolts';
import type { StructuralModel } from '../../core/build/types';
import { boulonsDe } from '../../core/edition3d/ensemble';
import type { PieceVisee } from '../../core/edition3d/visee';
import { add, dot, normalize, scale, sub, type Vec3 } from '../../core/math/vec3';
import type { Champ } from '../champ';
import { enVec3, enVecteur } from './accrochage';

/**
 * BOULONS SOUS LA MAIN.
 *
 * Ils ne sont pas des pièces de la vue : la carte les pose par milliers, d'après une
 * liste. On les cherche donc à part, comme des cylindres, tête et écrou compris.
 */

/** Rayon d'une tête, sur ses angles ; ce qui dépasse côté tête et côté écrou — en diamètres. */
const RAYON = 0.87;
const TETE = 0.65;
const ECROU = 1.1;
/** Un boulon de seize se saisit encore de loin (px). */
const PX_MINI = 4;
/** Plus loin du rayon, on n'y regarde pas (mm) : c'est le cas de presque tous. */
const A_COTE = 2_000;

/** Les boulons que l'on voit : ils se montrent tant qu'une des pièces qu'ils serrent est en plein. */
export const boulonsVisibles = (champ: Champ, m: StructuralModel): [string, BoltPlacement][] => [...boulonsDe(m)].filter(([, b]) => b.pieces.some((id) => champ.montree(id)));

/** Le boulon que l'on montre, s'il est devant toute autre chose. */
export function boulonSous(champ: Champ, m: StructuralModel, x: number, y: number): { readonly t: number; readonly sous: PieceVisee } | null {
  const r = champ.tirer(x, y);
  const [o, d] = [enVec3(r.origin), enVec3(r.direction)];
  let mieux: { readonly t: number; readonly id: string; readonly b: BoltPlacement } | null = null;
  for (const [id, b] of boulonsDe(m)) {
    if (r.distanceSqToPoint(P.set(b.at.x, b.at.y, b.at.z)) > A_COTE * A_COTE || !b.pieces.some((q) => champ.montree(q))) continue;
    const n = diametreNominal(b);
    const axe = normalize(b.axis);
    const rayon = Math.max(RAYON * n, PX_MINI * champ.maille(P));
    const t = percerLeCylindre(o, d, sub(b.at, scale(axe, TETE * n)), axe, b.grip + (TETE + ECROU) * n, rayon);
    if (t !== null && (!mieux || t < mieux.t)) mieux = { t, id, b };
  }
  if (!mieux) return null;
  const axe = normalize(mieux.b.axis);
  // Vu d'un côté ou de l'autre, c'est par là qu'on le prend.
  return { t: mieux.t, sous: { id: mieux.id, point: add(o, scale(d, mieux.t)), normale: dot(axe, d) > 0 ? scale(axe, -1) : axe } };
}

const P = new THREE.Vector3();

/** Entrée d'un rayon dans un cylindre plein ; `null` s'il passe à côté. */
export function percerLeCylindre(o: Vec3, d: Vec3, base: Vec3, axe: Vec3, hauteur: number, rayon: number): number | null {
  const w = sub(o, base);
  const [dz, wz] = [dot(d, axe), dot(w, axe)];
  const [dp, wp] = [sub(d, scale(axe, dz)), sub(w, scale(axe, wz))];
  const [a, b, c] = [dot(dp, dp), dot(dp, wp), dot(wp, wp) - rayon * rayon];
  let [t0, t1] = [0, Infinity];
  if (a < 1e-12) {
    if (c > 0) return null;
  } else {
    const q = b * b - a * c;
    if (q < 0) return null;
    [t0, t1] = [Math.max(0, (-b - Math.sqrt(q)) / a), (-b + Math.sqrt(q)) / a];
  }
  if (Math.abs(dz) < 1e-12) {
    if (wz < 0 || wz > hauteur) return null;
  } else {
    const [u, v] = [-wz / dz, (hauteur - wz) / dz];
    [t0, t1] = [Math.max(t0, Math.min(u, v)), Math.min(t1, Math.max(u, v))];
  }
  return t0 <= t1 ? t0 : null;
}

/** Tête et écrou d'un boulon : où le cerner. */
export function boutsDuBoulon(b: BoltPlacement): readonly THREE.Vector3[] {
  const axe = normalize(b.axis);
  return [b.at, add(b.at, scale(axe, b.grip))].map(enVecteur);
}
