import { getProfile } from '../catalog/index';
import type { Member } from '../geometry/member';
import { add, scale, sub, type Vec3 } from '../math/vec3';
import type { Bbox, Pt } from './scene';
import { silhouette } from './silhouette';
import { depth, project, type ViewDir } from './view';

/**
 * CE QU'ON VOIT D'UNE PIÈCE dans une vue, une fois posées celles qui sont devant.
 *
 * ⚠ Une façade nommait tout ce qui était de son côté du bâtiment : sur un pignon,
 * les poteaux des trois premières files, l'un derrière l'autre, avec trois repères
 * pour le même trait. Seul celui du pignon se voit, et c'est lui qu'on cherche.
 */

interface Ecran {
  readonly m: Member;
  readonly contour: readonly Pt[];
  readonly boite: Bbox;
  readonly a: Pt;
  readonly l2: number;
  readonly u: Pt;
  /** Profondeur de l'axe vers l'observateur, à l'origine et à l'extrémité (mm). */
  readonly d0: number;
  readonly d1: number;
}

/** Où l'on essaie d'accrocher un repère, du milieu vers les abouts. */
const ESSAIS = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.18, 0.82, 0.1, 0.9] as const;

export class Visibilite {
  private readonly ecrans: readonly Ecran[];

  /** `cachent` : les pièces tracées par leur silhouette, seules à en cacher d'autres. */
  constructor(cachent: readonly Member[], private readonly v: ViewDir) {
    const ecrans = cachent.flatMap((m): Ecran[] => {
      const contour = silhouette(m, v);
      if (contour.length < 3) return [];
      const [a, b] = [project(m.start, v), project(m.end, v)];
      const [xs, ys] = [contour.map((q) => q.x), contour.map((q) => q.y)];
      return [{
        m,
        contour,
        boite: { min: { x: Math.min(...xs), y: Math.min(...ys) }, max: { x: Math.max(...xs), y: Math.max(...ys) } },
        a,
        u: { x: b.x - a.x, y: b.y - a.y },
        l2: (b.x - a.x) ** 2 + (b.y - a.y) ** 2,
        d0: depth(m.start, v),
        d1: depth(m.end, v),
      }];
    });
    // Le premier plan d'abord : une pièce cachée l'est presque toujours par lui.
    this.ecrans = ecrans.sort((a, b) => Math.max(b.d0, b.d1) - Math.max(a.d0, a.d1));
  }

  /**
   * Les points de la pièce où accrocher son repère, du milieu vers les abouts :
   * visibles, et là où aucune autre ne passe si c'est possible — au croisement
   * d'une croix de Saint-André, il désignerait les deux diagonales. Aucun quand
   * la pièce est cachée.
   */
  accroches(m: Member): Vec3[] {
    const visibles: Vec3[] = [];
    const seule: Vec3[] = [];
    for (const k of ESSAIS) {
      const p = add(m.start, scale(sub(m.end, m.start), k));
      const q = project(p, this.v);
      // Devant : de plus d'une demi-épaisseur, deux pièces accolées se voient toutes deux.
      const limite = depth(p, this.v) + getProfile(m.profileId).b / 2;
      let [cachee, accompagnee] = [false, false];
      for (const e of this.ecrans) {
        if (e.m === m || !dedans(e, q)) continue;
        accompagnee = true;
        cachee = this.profondeurSur(e, q) > limite;
        if (cachee) break;
      }
      if (!cachee) (accompagnee ? visibles : seule).push(p);
    }
    return seule.length > 0 ? seule : visibles;
  }

  /** Profondeur de l'axe d'une pièce à la verticale du point `q` de la vue. */
  private profondeurSur(e: Ecran, q: Pt): number {
    const k = Math.min(1, Math.max(0, ((q.x - e.a.x) * e.u.x + (q.y - e.a.y) * e.u.y) / (e.l2 || 1)));
    return e.d0 + (e.d1 - e.d0) * k;
  }
}

function dedans(e: Ecran, q: Pt): boolean {
  if (q.x < e.boite.min.x || q.x > e.boite.max.x || q.y < e.boite.min.y || q.y > e.boite.max.y) return false;
  let in_ = false;
  for (const [i, a] of e.contour.entries()) {
    const b = e.contour[(i + 1) % e.contour.length] as Pt;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) in_ = !in_;
  }
  return in_;
}
