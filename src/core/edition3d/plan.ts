import { add, cross, dot, EX, EY, EZ, normalize, scale, sub, type Vec3 } from '../math/vec3';
import type { Mouvement } from './mouvement';

/**
 * PLAN DE TRAVAIL — où tombe un point que rien n'accroche.
 *
 * Un écran est plat : un point cliqué dans le vide n'a pas de profondeur. Il tombe
 * donc dans un plan : celui que l'on regarde le plus de face, ou celui que l'on a
 * choisi — le sol, un portique, un long pan, la face d'une pièce. Deux valeurs tapées se
 * lisent aussi dans un plan, qui n'est pas toujours celui-là : voir `Poste.plan`.
 */
export type SorteDePlan = 'horizontal' | 'portique' | 'longpan' | 'face';

export interface PlanDeTravail {
  readonly sorte: SorteDePlan;
  readonly o: Vec3;
  /** Première et seconde coordonnées dans le plan, et ce qui en sort : un repère direct. */
  readonly u: Vec3;
  readonly v: Vec3;
  readonly n: Vec3;
}

export const LIBELLE_PLAN: Readonly<Record<SorteDePlan, string>> = {
  horizontal: 'horizontal (X, Y)',
  portique: 'd’un portique (Y, Z)',
  longpan: 'd’un long pan (X, Z)',
  face: 'd’une face',
};

const AXES: Readonly<Record<Exclude<SorteDePlan, 'face'>, readonly [Vec3, Vec3]>> = {
  horizontal: [EX, EY],
  portique: [EY, EZ],
  longpan: [EX, EZ],
};

export function planDuBatiment(sorte: Exclude<SorteDePlan, 'face'>, o: Vec3): PlanDeTravail {
  const [u, v] = AXES[sorte];
  return { sorte, o, u, v, n: cross(u, v) };
}

/** Des trois plans du bâtiment, celui que l'on regarde le plus de face. `vers` : de ce qu'on regarde vers l'œil. */
export function planQuiFaitFace(vers: Vec3, o: Vec3): PlanDeTravail {
  const plans = (['portique', 'longpan', 'horizontal'] as const).map((s) => planDuBatiment(s, o));
  return plans.reduce((a, b) => (Math.abs(dot(b.n, vers)) > Math.abs(dot(a.n, vers)) + 1e-6 ? b : a));
}

/**
 * Le plan d'une face. Sa première coordonnée suit l'axe de la pièce s'il y est, et
 * l'horizontale sinon ; la seconde monte.
 */
export function planDeFace(point: Vec3, normale: Vec3, axe?: Vec3): PlanDeTravail {
  const n = normalize(normale);
  const a = axe && Math.abs(dot(normalize(axe), n)) < 0.1 ? axe : cross(EZ, n);
  const brut = dansLePlan(a, n);
  const u = brut.x === 0 && brut.y === 0 && brut.z === 0 ? normalize(dansLePlan(EX, n)) : normalize(brut);
  const v = cross(n, u);
  // Les deux se retournent ensemble : le repère reste direct.
  const monte = Math.abs(v.z) > 1e-3 ? v.z : v.y;
  return monte < -1e-6 ? { sorte: 'face', o: point, u: scale(u, -1), v: scale(v, -1), n } : { sorte: 'face', o: point, u, v, n };
}

const dansLePlan = (d: Vec3, n: Vec3): Vec3 => sub(d, scale(n, dot(d, n)));

/** Le même plan, passant ailleurs. */
export const planPar = (p: PlanDeTravail, o: Vec3): PlanDeTravail => ({ ...p, o });

/** Le même plan, mené par ce mouvement : s'il tourne, ce n'est plus l'un des trois du bâtiment. */
export const planMene = (p: PlanDeTravail, t: Mouvement): PlanDeTravail => ({
  sorte: t.pas ? p.sorte : 'face',
  o: t.point(p.o),
  u: t.direction(p.u),
  v: t.direction(p.v),
  n: t.direction(p.n),
});

/** Déplacement de `a` et `b` dans le plan. */
export const dansPlan = (p: PlanDeTravail, a: number, b: number): Vec3 => add(scale(p.u, a), scale(p.v, b));

export const projeterSurPlan = (p: PlanDeTravail, q: Vec3): Vec3 => sub(q, scale(p.n, dot(sub(q, p.o), p.n)));
