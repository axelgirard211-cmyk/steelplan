import { add, cross, dot, normalize, scale, sub, v3, type Vec3 } from '../../core/math/vec3';
import type { Bout } from './prisme';
import { areteVive, type Cote, type Cycle } from './region';
import { Tailleur, type Solide } from './solide';

/**
 * CORDON — un bourrelet de métal déposé dans l'angle de deux pièces.
 *
 * Sa section est celle du cordon d'angle : un côté sur le support, un côté sur la
 * paroi, et une surface libre légèrement bombée. Elle est promenée le long d'une
 * suite de STATIONS, ce qui tient aussi bien le trait droit d'un gousset que le
 * tour complet d'un profilé.
 *
 * ⚠ La quatrième valeur des normales n'est pas ici la part de ciel, mais
 * l'ABSCISSE le long du dépôt : c'est elle qui fait lire les vagues du cordon.
 */

/** Abscisse de dépôt représentée par une pleine échelle (mm). */
export const ECHELLE_DEPOT = 8192;

/** Bombé de la surface libre, en part du côté. */
const BOMBE = 0.1;
/** Facettes de la surface libre. */
const FACETTES = 4;

interface Station {
  /** Racine du cordon : l'angle entre support et paroi. */
  readonly p: Vec3;
  /** Côté posé sur le support, longueur comprise. */
  readonly e: Vec3;
  /** Côté posé sur la paroi, longueur comprise. */
  readonly w: Vec3;
}

/** Surface libre d'une station, du support à la paroi. */
function surfaceLibre(s: Station): { readonly p: Vec3; readonly n: Vec3 }[] {
  const corde = sub(s.w, s.e);
  const m = normalize(add(s.e, s.w));
  const plan = cross(s.e, s.w);
  const b = BOMBE * Math.hypot(s.e.x, s.e.y, s.e.z);
  return Array.from({ length: FACETTES + 1 }, (_, k) => {
    const v = k / FACETTES;
    const tangente = add(corde, scale(m, 4 * b * (1 - 2 * v)));
    return {
      p: add(add(s.p, scale(s.e, 1 - v)), add(scale(s.w, v), scale(m, 4 * b * v * (1 - v)))),
      n: normalize(cross(tangente, plan)),
    };
  });
}

function balayer(t: Tailleur, stations: readonly Station[], ferme: boolean): void {
  const s0 = stations[0];
  if (!s0) return;
  /*
   * Du support vers la paroi, tourne-t-on dans le sens direct du dépôt ? ⚠ Jugé
   * sur tout le trajet : à un angle vif, plusieurs stations partagent leur point.
   */
  const avance = stations.slice(1).reduce((v, s, i) => {
    const avant = stations[i] as Station;
    return v + dot(cross(s.e, s.w), sub(s.p, avant.p));
  }, 0);
  const direct = avance > 0;
  const pousse = (p: Vec3, n: Vec3, u: number): number =>
    t.sommet(p.x, p.y, p.z, n.x, n.y, n.z, Math.min(1, u / ECHELLE_DEPOT));

  let u = 0;
  const rangees = (ferme ? [...stations, s0] : stations).map((s, i) => {
    const avant = stations[i - 1];
    if (avant) u += Math.hypot(s.p.x - avant.p.x, s.p.y - avant.p.y, s.p.z - avant.p.z);
    const libre = surfaceLibre(s);
    const versSupport = normalize(scale(s.w, -1));
    const versParoi = normalize(scale(s.e, -1));
    return {
      s,
      bandes: [
        libre.map(({ p, n }) => pousse(p, n, u)),
        [pousse(s.p, versSupport, u), pousse(add(s.p, s.e), versSupport, u)],
        [pousse(add(s.p, s.w), versParoi, u), pousse(s.p, versParoi, u)],
      ],
    };
  });

  rangees.slice(1).forEach((r1, i) => {
    r1.bandes.forEach((b1, j) => {
      const b0 = rangees[i]?.bandes[j] as number[];
      for (let k = 0; k + 1 < b1.length; k++) {
        const q = [b0[k], b0[k + 1], b1[k + 1], b1[k]] as [number, number, number, number];
        if (direct) t.quad(...q);
        else t.quad(q[3], q[2], q[1], q[0]);
      }
    });
  });
  if (ferme) return;

  // Bouts francs : la section du cordon, fermée sur sa racine.
  for (const [r, fin] of [
    [rangees[0], false],
    [rangees[rangees.length - 1], true],
  ] as const) {
    if (!r) continue;
    const sens = fin === direct ? 1 : -1;
    const n = scale(normalize(cross(r.s.e, r.s.w)), sens);
    const racine = pousse(r.s.p, n, 0);
    const bord = surfaceLibre(r.s).map(({ p }) => pousse(p, n, 0));
    for (let k = 0; k < FACETTES; k++) {
      const [a, b] = [bord[k], bord[k + 1]] as [number, number];
      if (sens > 0) t.triangle(racine, a, b);
      else t.triangle(racine, b, a);
    }
  }
}

/**
 * Cordon droit, de x = 0 à `longueur` : support suivant y, paroi suivant z. Ses
 * deux bouts s'amincissent, comme l'amorce et le cratère d'un vrai dépôt.
 */
export function cordonDroit(longueur: number, cote: number): Solide {
  const t = new Tailleur();
  const fuite = Math.min(cote * 0.9, longueur / 3);
  const station = (x: number, k: number): Station => ({
    p: v3(x, 0, 0),
    e: v3(0, cote * k, 0),
    w: v3(0, 0, cote * k),
  });
  balayer(t, [station(0, 0.4), station(fuite, 1), station(longueur - fuite, 1), station(longueur, 0.4)], false);
  return t.solide();
}

/**
 * Cordon qui suit le contour d'un prisme au droit d'un de ses bouts.
 *
 * `sens` vaut +1 pour l'about d'arrivée, −1 pour celui de départ ; `cote` donne la
 * jambe du cordon le long de chaque côté — les semelles et l'âme n'ont pas la même
 * gorge.
 */
export function cordonDeContour(
  cotes: Cycle,
  bout: Bout,
  sens: 1 | -1,
  cote: (c: Cote) => number,
  ferme: boolean,
): Solide {
  const t = new Tailleur();
  const point = (q: { y: number; z: number }): Vec3 => v3(bout.x + bout.py * q.y + bout.pz * q.z, q.y, q.z);
  const nPlan = normalize(v3(sens, -sens * bout.py, -sens * bout.pz));

  // Directions du cordon le long de chaque côté : sur la platine, sur la paroi.
  const brins = cotes.map((c) => {
    const [a, b] = [point(c.a), point(c.b)];
    const d = normalize(sub(b, a));
    const vers = (v: Vec3, cible: Vec3): Vec3 => (dot(v, cible) < 0 ? scale(v, -1) : v);
    const l = Math.hypot(c.b.y - c.a.y, c.b.z - c.a.z);
    const dehors = v3(0, (c.b.z - c.a.z) / l, -(c.b.y - c.a.y) / l);
    const recul = v3(-sens, 0, 0);
    return {
      c,
      a,
      b,
      l,
      k: cote(c),
      e: vers(normalize(cross(d, nPlan)), dehors),
      w: normalize(sub(recul, scale(d, dot(recul, d)))),
    };
  });

  const stations: Station[] = [];
  const poser = (p: Vec3, e: Vec3, w: Vec3, k: number, onglet = 1): void => {
    stations.push({ p, e: scale(e, k * onglet), w: scale(w, k) });
  };
  brins.forEach((brin, i) => {
    const avant = i > 0 || ferme ? brins[(i + brins.length - 1) % brins.length] : undefined;
    if (!avant) {
      poser(brin.a, brin.e, brin.w, brin.k);
    } else {
      const k = (avant.k + brin.k) / 2;
      const m = normalize(add(avant.e, brin.e));
      const w = normalize(add(avant.w, brin.w));
      const cos = Math.min(1, dot(avant.e, brin.e));
      const angle = Math.acos(cos);
      const convexe = avant.c.nb.y * brin.c.na.z - avant.c.nb.z * brin.c.na.y > 0;
      if (!areteVive(avant.c, brin.c)) {
        /*
         * ⚠ Dans un congé, le cordon se resserre vers le centre de l'arc : une
         * jambe plus longue que son rayon s'y replierait sur elle-même.
         */
        const rayon = angle > 1e-3 && !convexe ? Math.min(avant.l, brin.l) / angle : Infinity;
        poser(brin.a, m, w, Math.min(k, 0.9 * rayon));
      } else if (convexe) {
        for (const [ca, cb] of EVENTAIL) poser(brin.a, normalize(add(scale(avant.e, ca), scale(brin.e, cb))), w, k);
      } else {
        poser(brin.a, m, w, k, 1 / Math.max(0.5, Math.cos(angle / 2)));
      }
    }
    if (!ferme && i === brins.length - 1) poser(brin.b, brin.e, brin.w, brin.k);
  });
  balayer(t, stations, ferme);
  return t.solide();
}

/** Mélange des deux directions en tournant autour d'un angle vif. */
const EVENTAIL = [
  [1, 0],
  [0.87, 0.5],
  [0.5, 0.87],
  [0, 1],
] as const;
