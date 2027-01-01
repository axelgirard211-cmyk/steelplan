import type { StructuralModel } from '../../core/build/types';
import { planQuiFaitFace, projeterSurPlan, type PlanDeTravail } from '../../core/edition3d/plan';
import { AXES_DU_BATIMENT, auCompteRond, pasDe, surLaDroite, surLePlan, type Rayon, type Suivi, type Visee } from '../../core/edition3d/visee';
import { add, cross, distance, dot, length, scale, sub, type Vec3 } from '../../core/math/vec3';
import type { Champ } from '../champ';
import { accrocherA, enVec3, enVecteur, pieceSous, type Repere } from './accrochage';

/**
 * VISEUR — où tombe un point que la main montre sur un écran plat.
 *
 * Dans cet ordre : ce qui s'accroche ; une direction que l'on suit depuis le point de
 * départ ; la face sous le pointeur ; le plan de travail. À chaque étape le point
 * est bien CELUI que l'on voit sous le curseur, et l'écran dit lequel des quatre.
 */
export interface Quete {
  /** Point de départ, d'où se comptent directions et distances. */
  readonly base: Vec3 | null;
  /** Directions propres à la demande : l'axe de la barre que l'on étire. */
  readonly axes: readonly Suivi[];
  /** Plan que la demande impose ; `face` : celui de la face visée ; `null` : aucun. */
  readonly impose: PlanDeTravail | 'face' | null;
  /** Où tombe un point libre, faute de mieux. */
  readonly plan: PlanDeTravail;
  /** Ce plan a été choisi : un point libre y tombe même par-dessus une pièce. */
  readonly planChoisi: boolean;
  readonly accrochage: boolean;
  /** N'aller que dans les axes ; un point accroché l'emporte. */
  readonly ortho: boolean;
  /** Rester sur cette direction, même en s'accrochant : « jusqu'au niveau de… ». */
  readonly verrou: Suivi | null;
}

/** Portée du suivi d'une direction (px), et distance à la base en deçà de laquelle on n'en suit aucune. */
const PX_SUIVI = 8;
const PX_DEPART = 6;
/** Une direction qui fuit presque dans l'axe du regard ne se suit pas : un pixel y vaudrait des mètres. */
const SINUS_MINI = 0.17;
/** Au-delà d'un kilomètre, un point n'est plus dans le projet : c'est l'horizon que l'on vise. */
const LOIN = 1_000_000;

export function viserUnPoint(champ: Champ, m: StructuralModel, reperes: readonly Repere[], x: number, y: number, q: Quete): Visee {
  const t = champ.viser(x, y, true);
  const sous = t && pieceSous(champ, t);
  const plan = q.impose === 'face' ? null : q.impose;
  /** Dans un plan imposé, ou sur une face, tout point y est ramené. */
  const ramener = (p: Vec3): Vec3 => {
    if (plan) return projeterSurPlan(plan, p);
    if (q.impose === 'face' && sous) return sub(p, scale(sous.normale, dot(sub(p, sous.point), sous.normale)));
    return p;
  };

  const a = q.accrochage ? accrocherA(champ, m, reperes, { x, y }, t, q.base) : null;
  if (a && !q.verrou) return { p: ramener(a.p), nature: a.nature, sous, suivi: null };

  const r = champ.tirer(x, y);
  const rayon: Rayon = { o: enVec3(r.origin), d: enVec3(r.direction) };
  if (q.base) {
    if (q.verrou) {
      const { dir } = q.verrou;
      const p = a ? add(q.base, scale(dir, dot(sub(a.p, q.base), dir))) : surLaDroite(rayon, q.base, dir);
      if (p) return { p: a ? p : arrondir(champ, q.base, p), nature: a?.nature ?? 'libre', sous, suivi: q.verrou };
    }
    const s = suivre(champ, rayon, x, y, q.base, directionsDe(q.axes, plan), q.ortho);
    if (s) return { ...s, nature: 'libre', sous };
  }

  if (sous && !plan && !(q.planChoisi && q.impose === null)) return { p: sous.point, nature: 'face', sous, suivi: null };
  const travail = plan ?? q.plan;
  const p = auPlus(q.base ?? travail.o, surLePlan(rayon, travail.o, travail.n)) ?? auPlus(q.base ?? travail.o, surLePlanDeFace(champ, rayon, q.base ?? travail.o)) ?? travail.o;
  return { p: dansLePlan(champ, travail, q.base ?? travail.o, p), nature: 'libre', sous, suivi: null };
}

/** Directions que l'on peut suivre : celles de la demande, puis celles du bâtiment ; dans un plan, les siennes. */
export function directionsDe(propres: readonly Suivi[], plan: PlanDeTravail | null): readonly Suivi[] {
  const l: Suivi[] = [];
  const ajouter = (s: Suivi): void => {
    if (!l.some((x) => Math.abs(dot(x.dir, s.dir)) > 0.9999)) l.push(s);
  };
  for (const s of propres) ajouter(AXES_DU_BATIMENT.find((x) => Math.abs(dot(x.dir, s.dir)) > 0.9999) ?? s);
  for (const s of AXES_DU_BATIMENT) if (!plan || Math.abs(dot(s.dir, plan.n)) < 1e-3) ajouter(s);
  if (plan) {
    ajouter({ dir: plan.u, nom: 'le long', axe: null });
    ajouter({ dir: plan.v, nom: 'en travers', axe: null });
  }
  return l;
}

/** La direction que longe le pointeur, et où il en est. En ortho, la plus proche, si loin qu'elle passe. */
function suivre(champ: Champ, r: Rayon, x: number, y: number, base: Vec3, l: readonly Suivi[], ortho: boolean): Pick<Visee, 'p' | 'suivi'> | null {
  const projeter = champ.projeter();
  const o = projeter(enVecteur(base));
  if (o && Math.hypot(o.x - x, o.y - y) < PX_DEPART) return { p: base, suivi: null };
  let mieux: { readonly s: Suivi; readonly p: Vec3; readonly e: number } | null = null;
  for (const s of l) {
    if (length(cross(s.dir, r.d)) < SINUS_MINI) continue;
    const p = surLaDroite(r, base, s.dir);
    const q = p && projeter(enVecteur(p));
    if (!p || !q || distance(p, base) > LOIN) continue;
    const e = Math.hypot(q.x - x, q.y - y);
    if (e < (mieux?.e ?? (ortho ? Infinity : PX_SUIVI))) mieux = { s, p, e };
  }
  return mieux && { p: arrondir(champ, base, mieux.p), suivi: mieux.s };
}

const arrondir = (champ: Champ, base: Vec3, p: Vec3): Vec3 => auCompteRond(base, p, pasDe(champ.maille(enVecteur(p))));

const surLePlanDeFace = (champ: Champ, r: Rayon, o: Vec3): Vec3 | null => {
  const { n } = planQuiFaitFace(enVec3(champ.regard.axes().vers), o);
  return surLePlan(r, o, n);
};

const auPlus = (o: Vec3, p: Vec3 | null): Vec3 | null => (p && distance(o, p) < LOIN ? p : null);

/** Un point libre, à des coordonnées rondes dans son plan, comptées depuis le point de départ. */
function dansLePlan(champ: Champ, plan: PlanDeTravail, o: Vec3, p: Vec3): Vec3 {
  const pas = pasDe(champ.maille(enVecteur(p)));
  const d = sub(p, o);
  const rond = (k: Vec3): Vec3 => scale(k, Math.round(dot(d, k) / pas) * pas);
  return add(o, add(add(rond(plan.u), rond(plan.v)), scale(plan.n, dot(d, plan.n))));
}
