import { dansPlan, type PlanDeTravail } from '../../../core/edition3d/plan';
import { add, distance, EX, EY, EZ, normalize, scale, sub, v3, type Vec3 } from '../../../core/math/vec3';
import type { Saisie } from '../../dao/saisie';

const AXES = { x: EX, y: EY, z: EZ } as const;

/**
 * Point désigné par une saisie (`dao/saisie.ts`), ou `null` si elle n'en désigne pas.
 *
 * Deux valeurs et un angle se lisent dans `plan` : le sol dès que la vue plonge un peu, la
 * façade ou le pignon que l'on regarde de face, ou le plan de travail choisi. Trois valeurs se
 * lisent dans le bâtiment. Sans point de départ, elles partent de l'origine. `pointeur` donne
 * la direction d'une distance seule.
 */
export function pointSaisi(s: Saisie, base: Vec3 | null, pointeur: Vec3 | null, plan: PlanDeTravail): Vec3 | null {
  if (s.type === 'coordonnees') {
    const [a, b, c] = s.v as [number, number, number | undefined];
    const absolu = s.prefixe === '#' || base === null;
    // « @ » sans point de départ n'a pas de sens : refusé plutôt que lu en absolu.
    if (absolu && s.prefixe === '@') return null;
    if (c !== undefined) return absolu ? v3(a, b, c) : add(base, v3(a, b, c));
    return add(absolu ? plan.o : base, dansPlan(plan, a, b));
  }
  if (!base) return null;
  if (s.type === 'polaire') {
    const t = (s.angle * Math.PI) / 180;
    return add(base, dansPlan(plan, s.d * Math.cos(t), s.d * Math.sin(t)));
  }
  if (s.type === 'axe') return add(base, scale(AXES[s.axe], s.d));
  if (s.type === 'nombre') {
    if (!pointeur || distance(base, pointeur) < 1e-6) return null;
    return add(base, scale(normalize(sub(pointeur, base)), s.v));
  }
  return null;
}
