import * as THREE from 'three';
import { rogner, type Cadre, type Ligne } from '../../render2d/cadre';
import { passer } from '../../render2d/marques';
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

export interface Trait extends Ligne {
  /** Rien n'en est caché derrière l'œil. */
  readonly entier: boolean;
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

/** Trace des segments d'un seul chemin : c'est ce qui permet d'en suivre des milliers à la main. */
export function tracerSegments(ctx: CanvasRenderingContext2D, segments: Iterable<Segment>, tracer: Tracer, cadre: Cadre, style: { readonly couleur: string; readonly largeur?: number; readonly tirets?: readonly number[]; readonly lisere?: boolean }): void {
  const large = { x0: cadre.x0 - 50, y0: cadre.y0 - 50, x1: cadre.x1 + 50, y1: cadre.y1 + 50 };
  ctx.beginPath();
  for (const [a, b] of segments) {
    const t = tracer(a, b);
    // ⚠ Rogné au cadre : passé près de l'œil, un trait s'étend sur des millions de pixels, et ses tirets avec lui.
    const l = t && rogner(large, t);
    if (!l) continue;
    ctx.moveTo(l.ax, l.ay);
    ctx.lineTo(l.bx, l.by);
  }
  passer(ctx, style);
}
