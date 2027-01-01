import { add, dot, scale, type Vec3 } from '../../core/math/vec3';
import type { Pose } from './forme';
import type { Solide } from './solide';

/** Plan de coupe : la matière où n·p dépasse d est retirée. */
export interface Plan {
  readonly n: Vec3;
  readonly d: number;
}

/**
 * Contour d'une pièce tranchée par un plan : des segments dans l'espace, ajoutés
 * à `out` (six nombres chacun).
 *
 * C'est la ligne forte d'un dessin de coupe : la matière coupée se cerne d'un
 * trait, ce qui est derrière reste en trait fin.
 */
export function trancher(s: Solide, { x, y, z, o }: Pose, plan: Plan, out: number[]): void {
  const n = [dot(plan.n, x), dot(plan.n, y), dot(plan.n, z)] as const;
  const d = plan.d - dot(plan.n, o);
  // La boîte de la pièce est-elle à cheval sur le plan ? Sinon rien à faire.
  let [milieu, demi] = [0, 0];
  for (let c = 0; c < 3; c++) {
    const [a, b, k] = [s.min[c] as number, s.max[c] as number, n[c] as number];
    milieu += (k * (a + b)) / 2;
    demi += (Math.abs(k) * (b - a)) / 2;
  }
  if (Math.abs(milieu - d) > demi) return;

  const p = s.positions;
  const cote = (i: number): number =>
    n[0] * (p[i] as number) + n[1] * (p[i + 1] as number) + n[2] * (p[i + 2] as number) - d;
  const coupe = (i: number, j: number, di: number, dj: number): void => {
    const t = di / (di - dj);
    const m = [0, 1, 2].map((c) => (p[i + c] as number) + t * ((p[j + c] as number) - (p[i + c] as number)));
    const w = add(o, add(add(scale(x, m[0] as number), scale(y, m[1] as number)), scale(z, m[2] as number)));
    out.push(w.x, w.y, w.z);
  };
  for (let k = 0; k < s.indices.length; k += 3) {
    const [a, b, c] = [s.indices[k], s.indices[k + 1], s.indices[k + 2]].map((i) => (i as number) * 3) as [number, number, number];
    const [da, db, dc] = [cote(a), cote(b), cote(c)];
    // Un sommet posé sur le plan compte d'un seul côté : jamais de trait en double.
    const [ha, hb, hc] = [da > 0, db > 0, dc > 0];
    if (ha === hb && hb === hc) continue;
    if (ha !== hb) coupe(a, b, da, db);
    if (hb !== hc) coupe(b, c, db, dc);
    if (hc !== ha) coupe(c, a, dc, da);
  }
}
