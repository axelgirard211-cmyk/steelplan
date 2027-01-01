import { add, cross, dot, normalize, rotateAround, scale, sub, v3, type Vec3 } from '../math/vec3';

/**
 * DÉPLACEMENT RIGIDE d'une pièce : translation, rotation, symétrie, et leurs
 * compositions. Il ne déforme rien — ni une longueur, ni un perçage.
 */
export interface Mouvement {
  /** Où passe un point. */
  readonly point: (q: Vec3) => Vec3;
  /** Où passe une direction. */
  readonly direction: (d: Vec3) => Vec3;
  /** Une symétrie retourne la pièce : sa droite devient sa gauche. */
  readonly retourne: boolean;
  /** Le pas, quand ce n'est qu'une translation : rien ne tourne, rien ne s'arrondit. */
  readonly pas: Vec3 | null;
}

const meme = (d: Vec3): Vec3 => d;

export const translation = (d: Vec3): Mouvement => ({ point: (q) => add(q, d), direction: meme, retourne: false, pas: d });

/** Rotation d'un angle (degrés) autour de la droite passant par `centre`, sens direct vu depuis la pointe de `axe`. */
export function rotation(centre: Vec3, axe: Vec3, degres: number): Mouvement {
  const k = normalize(axe);
  // ⚠ Les quarts de tour, exacts : cos 90° vaut 6e-17, et une panne tournée d'équerre ne l'était plus tout à fait.
  const quarts = degres / 90;
  const tourner = Number.isInteger(quarts) ? parQuarts(k, ((quarts % 4) + 4) % 4) : (d: Vec3): Vec3 => rotateAround(d, k, (degres * Math.PI) / 180);
  return { point: (q) => add(centre, tourner(sub(q, centre))), direction: tourner, retourne: false, pas: null };
}

function parQuarts(k: Vec3, n: number): (d: Vec3) => Vec3 {
  if (n === 0) return meme;
  return (d) => {
    const lelong = scale(k, dot(k, d));
    if (n === 2) return sub(scale(lelong, 2), d);
    return add(lelong, scale(cross(k, d), n === 1 ? 1 : -1));
  };
}

/** Symétrie par rapport au plan passant par `q0`, de normale `n`. */
export function symetrie(q0: Vec3, n: Vec3): Mouvement {
  const u = normalize(n);
  const dir = (d: Vec3): Vec3 => sub(d, scale(u, 2 * dot(d, u)));
  return { point: (q) => add(q0, dir(sub(q, q0))), direction: dir, retourne: true, pas: null };
}

/** `a`, puis `b`. */
export const composer = (a: Mouvement, b: Mouvement): Mouvement => ({
  point: (q) => b.point(a.point(q)),
  direction: (d) => b.direction(a.direction(d)),
  retourne: a.retourne !== b.retourne,
  pas: a.pas && b.pas ? add(a.pas, b.pas) : null,
});

/** Le même mouvement, `n` fois. */
export function repeter(m: Mouvement, n: number): Mouvement {
  if (m.pas) return translation(scale(m.pas, n));
  let out = translation(v3(0, 0, 0));
  for (let i = 0; i < n; i++) out = i === 0 ? m : composer(out, m);
  return out;
}

/**
 * Aligner : le premier point sur sa cible ; le second, s'il est donné, dans la
 * direction de la sienne ; le troisième dans le plan de la sienne.
 *
 * `null` si deux des points donnés se confondent.
 */
export function alignement(paires: readonly (readonly [Vec3, Vec3])[]): Mouvement | null {
  const [a, b, c] = paires;
  if (!a) return null;
  if (!b) return translation(sub(a[1], a[0]));
  const de = repere(a[0], b[0], c?.[0] ?? null);
  const vers = repere(a[1], b[1], c?.[1] ?? null);
  if (!de || !vers) return null;
  if (!c) {
    // Deux points : la plus petite rotation qui mène une direction sur l'autre.
    const [u, v] = [de[0], vers[0]];
    const n = cross(u, v);
    const cos = dot(u, v);
    const axe = Math.hypot(n.x, n.y, n.z) > 1e-9 ? n : de[1];
    const m = rotation(a[0], axe, enQuarts((Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI));
    return composer(m, translation(sub(a[1], a[0])));
  }
  const dir = (d: Vec3): Vec3 => add(scale(vers[0], dot(d, de[0])), add(scale(vers[1], dot(d, de[1])), scale(vers[2], dot(d, de[2]))));
  return { point: (q) => add(a[1], dir(sub(q, a[0]))), direction: dir, retourne: false, pas: null };
}

/** Un angle à un dix-milliardième près d'un quart de tour EST ce quart de tour. */
export const enQuarts = (deg: number): number => (Math.abs(deg - Math.round(deg / 90) * 90) < 1e-7 ? Math.round(deg / 90) * 90 : deg);

function repere(a: Vec3, b: Vec3, c: Vec3 | null): [Vec3, Vec3, Vec3] | null {
  const u = normalize(sub(b, a));
  if (u.x === 0 && u.y === 0 && u.z === 0) return null;
  const brut = c ? sub(c, a) : Math.abs(u.z) < 0.9 ? v3(0, 0, 1) : v3(1, 0, 0);
  const v = normalize(sub(brut, scale(u, dot(brut, u))));
  if (v.x === 0 && v.y === 0 && v.z === 0) return null;
  return [u, v, cross(u, v)];
}
