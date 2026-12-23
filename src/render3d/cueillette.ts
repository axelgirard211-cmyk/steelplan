import * as THREE from 'three';
import type { Pose } from './geometrie/forme';
import type { Solide } from './geometrie/solide';
import type { Plan } from './geometrie/tranche';

/**
 * CUEILLETTE — quelle pièce est sous le pointeur, et en quel point.
 *
 * Le rayon est ramené dans le repère de chaque pièce, essayé contre sa boîte, puis
 * contre ses triangles, de la plus proche à la plus lointaine. ⚠ La matière retirée
 * par la coupe n'arrête pas le rayon : on désigne ce qu'on VOIT, y compris la
 * section fraîchement tranchée.
 */

export interface Touche {
  /** Rang de la pièce dans la liste. */
  readonly rang: number;
  readonly point: THREE.Vector3;
  readonly t: number;
  /** Triangle touché, par la place de son premier indice ; −1 : la section tranchée par la coupe. */
  readonly facette: number;
}

interface Cible {
  readonly solide: Solide;
  readonly pose: Pose;
}

/** Autour d'un rayon perdu, on essaie encore huit rayons : un rond de 12 mm se saisit. */
const COURONNE = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)] as const);

export class Cueillette {
  private cibles: readonly Cible[] = [];
  /** Pièce que l'on peut désigner : affichée, et du modèle. */
  private visible: (rang: number) => boolean = () => true;
  private plan: Plan | null = null;

  poser(cibles: readonly Cible[]): void {
    this.cibles = cibles;
  }

  filtrer(visible: (rang: number) => boolean): void {
    this.visible = visible;
  }

  couper(plan: Plan | null): void {
    this.plan = plan;
  }

  /** Vise au pixel, puis, faute de pièce, sur une couronne de `rayon`. */
  viser(tirer: (dx: number, dy: number) => THREE.Ray, rayon: number): Touche | null {
    const droit = this.toucher(tirer(0, 0));
    if (droit) return droit;
    let mieux: Touche | null = null;
    for (const [x, y] of COURONNE) {
      const t = this.toucher(tirer(x * rayon, y * rayon));
      if (t && (!mieux || t.t < mieux.t)) mieux = t;
    }
    return mieux;
  }

  /** Première pièce rencontrée par un rayon, en deçà de `max`. */
  toucher(r: THREE.Ray, max = Infinity): Touche | null {
    const { origin: o, direction: d } = r;
    // La coupe ne garde du rayon qu'un morceau.
    let [de, a] = [0, max];
    if (this.plan) {
      const { n, d: w } = this.plan;
      const pente = n.x * d.x + n.y * d.y + n.z * d.z;
      const cote = n.x * o.x + n.y * o.y + n.z * o.z - w;
      if (Math.abs(pente) < 1e-9) {
        if (cote > 0) return null;
      } else if (pente < 0) de = Math.max(de, -cote / pente);
      else a = Math.min(a, -cote / pente);
    }
    if (de >= a) return null;

    const enfilees: { rang: number; t: number; rayon: Float64Array }[] = [];
    this.cibles.forEach((c, rang) => {
      if (!this.visible(rang)) return;
      const rayon = localiser(c.pose, o, d);
      const t = entree(c.solide, rayon, de, a);
      if (t !== null) enfilees.push({ rang, t, rayon });
    });
    enfilees.sort((x, y) => x.t - y.t);

    let mieux: Omit<Touche, 'point'> | null = null;
    for (const e of enfilees) {
      if (mieux && e.t > mieux.t) break;
      const x = percuter((this.cibles[e.rang] as Cible).solide, e.rayon, de, mieux?.t ?? a);
      if (x) mieux = { rang: e.rang, ...x };
    }
    return mieux && { ...mieux, point: r.at(mieux.t, new THREE.Vector3()) };
  }

  /** Normale de la face touchée, sortant du métal. */
  normale(t: Touche): THREE.Vector3 {
    const { solide: s, pose } = this.cibles[t.rang] as Cible;
    if (t.facette < 0) {
      const { n } = this.plan as Plan;
      return new THREE.Vector3(n.x, n.y, n.z);
    }
    const sommet = (k: number): THREE.Vector3 => new THREE.Vector3().fromArray(s.positions, (s.indices[t.facette + k] as number) * 3);
    const [a, b, c] = [sommet(0), sommet(1), sommet(2)];
    // Les faces sont tournées hors du métal : trigonométriques, vues de dehors.
    const q = b.sub(a).cross(c.sub(a));
    return new THREE.Vector3()
      .addScaledVector(pose.x as THREE.Vector3, q.x)
      .addScaledVector(pose.y as THREE.Vector3, q.y)
      .addScaledVector(pose.z as THREE.Vector3, q.z)
      .normalize();
  }
}

/** Le rayon dans le repère d'une pièce : origine puis direction. */
function localiser(p: Pose, o: THREE.Vector3, d: THREE.Vector3): Float64Array {
  const out = new Float64Array(6);
  const [x, y, z] = [o.x - p.o.x, o.y - p.o.y, o.z - p.o.z];
  [p.x, p.y, p.z].forEach((axe, k) => {
    out[k] = axe.x * x + axe.y * y + axe.z * z;
    out[k + 3] = axe.x * d.x + axe.y * d.y + axe.z * d.z;
  });
  return out;
}

/** Entrée du rayon dans la boîte de la pièce, entre `de` et `a`. */
function entree(s: Solide, r: Float64Array, de: number, a: number): number | null {
  let [t0, t1] = [de, a];
  for (let k = 0; k < 3; k++) {
    const [o, d] = [r[k] as number, r[k + 3] as number];
    const [lo, hi] = [s.min[k] as number, s.max[k] as number];
    if (Math.abs(d) < 1e-12) {
      if (o < lo || o > hi) return null;
      continue;
    }
    const [u, v] = [(lo - o) / d, (hi - o) / d];
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
    if (t0 > t1) return null;
  }
  return t0;
}

/**
 * Premier point de matière sur le rayon, entre `de` et `a`.
 *
 * ⚠ Un nombre IMPAIR de parois au-delà de `de` veut dire que le rayon y est déjà
 * dans le métal : c'est la section tranchée par la coupe, et c'est elle qu'on
 * touche, pas la paroi du fond.
 */
function percuter(s: Solide, r: Float64Array, de: number, a: number): { readonly t: number; readonly facette: number } | null {
  const { positions: p, indices: idx } = s;
  const [ox, oy, oz, dx, dy, dz] = r as unknown as [number, number, number, number, number, number];
  let [mieux, facette] = [Infinity, -1];
  let parois = 0;
  for (let k = 0; k < idx.length; k += 3) {
    const i = (idx[k] as number) * 3, j = (idx[k + 1] as number) * 3, l = (idx[k + 2] as number) * 3;
    const ax = p[i] as number, ay = p[i + 1] as number, az = p[i + 2] as number;
    const ux = (p[j] as number) - ax, uy = (p[j + 1] as number) - ay, uz = (p[j + 2] as number) - az;
    const vx = (p[l] as number) - ax, vy = (p[l + 1] as number) - ay, vz = (p[l + 2] as number) - az;
    const hx = dy * vz - dz * vy, hy = dz * vx - dx * vz, hz = dx * vy - dy * vx;
    const det = ux * hx + uy * hy + uz * hz;
    if (det > -1e-9 && det < 1e-9) continue;
    const sx = ox - ax, sy = oy - ay, sz = oz - az;
    const u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < 0 || u > 1) continue;
    const qx = sy * uz - sz * uy, qy = sz * ux - sx * uz, qz = sx * uy - sy * ux;
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (vx * qx + vy * qy + vz * qz) / det;
    if (t <= de) continue;
    parois += 1;
    if (t < mieux) {
      mieux = t;
      facette = k;
    }
  }
  if (de > 0 && parois % 2 === 1) return de < a ? { t: de, facette: -1 } : null;
  return mieux < a ? { t: mieux, facette } : null;
}
