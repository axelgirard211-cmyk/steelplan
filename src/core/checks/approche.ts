import type { Member } from '../geometry/member';
import { add, distance, dot, scale, sub } from '../math/vec3';

/** Où deux barres passent au plus près : la part de chacune où cela arrive, et ce qui les sépare alors (mm). */
export function approche(a: Pick<Member, 'start' | 'end'>, b: Pick<Member, 'start' | 'end'>): { readonly s: number; readonly t: number; readonly ecart: number } {
  const [u, v, w] = [sub(a.end, a.start), sub(b.end, b.start), sub(a.start, b.start)];
  const [uu, uv, vv, uw, vw] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)];
  const borne = (x: number): number => Math.max(0, Math.min(1, x));
  const d = uu * vv - uv * uv;
  // Parallèles : partout au même écart, le bout de l'une décide.
  let s = d > 1e-9 * uu * vv ? borne((uv * vw - vv * uw) / d) : 0;
  const t = borne((uv * s + vw) / vv);
  s = borne((uv * t - uw) / uu);
  return { s, t, ecart: distance(add(a.start, scale(u, s)), add(b.start, scale(v, t))) };
}
