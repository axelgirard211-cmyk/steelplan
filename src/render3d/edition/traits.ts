import * as THREE from 'three';
import type { Champ } from '../champ';
import type { PieceVue } from '../pieces';
import { enVecteur } from './accrochage';

/**
 * TRAITS DE L'ESPACE, À L'ÉCRAN.
 *
 * ⚠ De près, une panne passe derrière l'œil : l'un de ses bouts n'a pas de place à
 * l'écran. On la raccourcit au droit du nez au lieu de l'oublier, sans quoi la
 * fenêtre tirée sur elle ne la prenait pas.
 */

/** Plan le plus proche de l'œil où un trait se dessine encore (mm). */
const NEZ = 10;

export interface Ligne {
  readonly ax: number;
  readonly ay: number;
  readonly bx: number;
  readonly by: number;
}

export interface Trait extends Ligne {
  /** Rien n'en est caché derrière l'œil. */
  readonly entier: boolean;
}

/** Rectangle de l'écran (px). */
export interface Cadre {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Un segment de l'espace, en pixels ; `null` s'il est tout entier derrière l'œil. */
export type Tracer = (a: THREE.Vector3, b: THREE.Vector3) => Trait | null;

export function traceur(champ: Champ): Tracer {
  const [projeter, devant] = [champ.projeter(), champ.regard.profondeur()];
  const [a1, b1] = [new THREE.Vector3(), new THREE.Vector3()];
  const nez = champ.regard.parallele ? 0 : NEZ;
  return (a, b) => {
    const [wa, wb] = [devant(a), devant(b)];
    if (wa < nez && wb < nez) return null;
    const p = projeter(wa >= nez ? a : a1.lerpVectors(a, b, (nez - wa) / (wb - wa)));
    const q = projeter(wb >= nez ? b : b1.lerpVectors(b, a, (nez - wb) / (wa - wb)));
    return p && q && { ax: p.x, ay: p.y, bx: q.x, by: q.y, entier: wa >= nez && wb >= nez };
  };
}

export type Segment = readonly [THREE.Vector3, THREE.Vector3];

/** Du repère d'une pièce à l'espace. */
function poser({ x, y, z, o }: PieceVue['pose']): (a: number, b: number, c: number) => THREE.Vector3 {
  const [X, Y, Z, O] = [x, y, z, o].map(enVecteur) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  return (a, b, c) => O.clone().addScaledVector(X, a).addScaledVector(Y, b).addScaledVector(Z, c);
}

/** Les douze côtés de la boîte d'une pièce, dans son repère. */
export function* coteDeBoite({ solide: { min, max }, pose }: Pick<PieceVue, 'solide' | 'pose'>): Generator<Segment> {
  const le = poser(pose);
  const c = [min, max] as const;
  for (const [i, j] of [[0, 0], [0, 1], [1, 0], [1, 1]] as const) {
    yield [le(min[0], c[i][1], c[j][2]), le(max[0], c[i][1], c[j][2])];
    yield [le(c[i][0], min[1], c[j][2]), le(c[i][0], max[1], c[j][2])];
    yield [le(c[i][0], c[j][1], min[2]), le(c[i][0], c[j][1], max[2])];
  }
}

/** Ses arêtes vives. */
export function* aretesDe({ solide: { aretes: l }, pose }: Pick<PieceVue, 'solide' | 'pose'>): Generator<Segment> {
  const le = poser(pose);
  const n = (k: number): number => l[k] as number;
  for (let k = 0; k < l.length; k += 6) yield [le(n(k), n(k + 1), n(k + 2)), le(n(k + 3), n(k + 4), n(k + 5))];
}

/** Ce qu'un cadre laisse voir d'une ligne, rognée côté par côté ; `null` s'il n'en reste rien. */
export function rogner(f: Cadre, { ax, ay, bx, by }: Ligne): Ligne | null {
  let [t0, t1] = [0, 1];
  for (const [p, q] of [
    [ax - bx, ax - f.x0],
    [bx - ax, f.x1 - ax],
    [ay - by, ay - f.y0],
    [by - ay, f.y1 - ay],
  ] as const) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  const [dx, dy] = [bx - ax, by - ay];
  return { ax: ax + t0 * dx, ay: ay + t0 * dy, bx: ax + t1 * dx, by: ay + t1 * dy };
}
