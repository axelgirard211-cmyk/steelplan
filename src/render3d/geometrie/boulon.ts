import { diametreNominal, listerBoulons, percagesDesBarres } from '../../core/build/bolts';
import type { StructuralModel } from '../../core/build/types';
import { boltLength } from '../../core/bom/boulonnerie';
import { dot, normalize, scale, sub, v3, type Vec3 } from '../../core/math/vec3';
import { Tailleur, type Solide } from './solide';

/**
 * BOULONNERIE — tête, rondelles, tige et écrou, aux proportions de la visserie
 * métrique ISO.
 *
 * Un hangar compte un millier de fixations de trois sortes : chaque sorte est
 * taillée une fois, à l'unité du DIAMÈTRE NOMINAL, et posée par la carte
 * graphique. ⚠ Le serrage, lui, change d'un assemblage à l'autre : la forme est
 * donc découpée en ÉTAGES, que le serrage et la longueur de tige écartent.
 */

/** Diamètre nominal pris pour unité : plats 1,5 — tête 0,65 — écrou 0,8 — rondelle 2 × 0,19. */
const PLATS = 1.5;
const TETE = 0.65;
const ECROU = 0.8;
const RONDELLE = { d: 2, e: 0.19 };

/**
 * Étages d'une fixation. Le sommet d'étage k est rangé à z + k·`ETAGE` : la carte
 * le ramène à sa place en ajoutant le serrage (1) ou la longueur de tige (2).
 */
export const ETAGE = 100;
const COTE_TETE = 0;
const COTE_ECROU = 1;
const BOUT_DE_TIGE = 2;

/** Boulon complet, tige d'ancrage scellée, ou paire d'écrous d'une lierne. */
export type Genre = 'boulon' | 'ancrage' | 'ecrous';

export interface Fixation {
  readonly genre: Genre;
  /** Appui de la tête — ou de l'écrou du dessus — sur la pièce. */
  readonly at: Vec3;
  /** Axe, de la tête vers l'écrou, et une direction de travers pour caler les plats. */
  readonly axe: Vec3;
  readonly travers: Vec3;
  /** Diamètre nominal (mm). */
  readonly d: number;
  readonly serrage: number;
  /** Longueur de tige sous tête (mm). */
  readonly longueur: number;
  readonly pieces: readonly string[];
}

/**
 * Fixations du modèle, lues sur la MÊME liste que celle qui les compte.
 *
 * ⚠ La tige a la longueur COMMANDÉE, pas celle qu'il faudrait : le filet qui
 * dépasse de l'écrou est celui qu'on verra au montage.
 */
export function fixationsDe(model: Pick<StructuralModel, 'members' | 'plates'>): Fixation[] {
  const boulons = listerBoulons(model.members, model.plates).map((b): Fixation => {
    const d = diametreNominal(b);
    return {
      genre: b.kind,
      at: b.at,
      axe: b.axis,
      travers: traversDe(b.axis),
      d,
      serrage: b.grip,
      longueur: boltLength(b.grip, d),
      pieces: b.pieces,
    };
  });
  /*
   * ⚠ Une lierne traverse l'âme de chaque panne et s'y bloque entre deux écrous.
   * Ils sont dans la nomenclature — quatre par lierne — et n'étaient pas à
   * l'écran : le rond paraissait simplement enfilé dans son trou.
   */
  const liernes = new Map(model.members.filter((m) => m.role === 'lierne').map((m) => [m.id, m]));
  const ecrous = model.members.flatMap((m) => {
    if (!m.holes.some((h) => liernes.has(h.from))) return [];
    return percagesDesBarres([m]).flatMap((p, i): Fixation[] => {
      const lierne = liernes.get(m.holes[i]?.from ?? '');
      if (!lierne) return [];
      return [
        {
          genre: 'ecrous',
          at: sub(p.centre, scale(p.axe, p.epaisseur / 2)),
          axe: p.axe,
          travers: traversDe(p.axe),
          d: diametreNominal({ d: p.d, kind: 'boulon' }),
          serrage: p.epaisseur,
          longueur: 0,
          pieces: [m.id, lierne.id],
        },
      ];
    });
  });
  return [...boulons, ...ecrous];
}

/** Une direction d'équerre à l'axe, horizontale quand c'est possible. */
function traversDe(axe: Vec3): Vec3 {
  const ref = Math.abs(axe.z) > 0.9 ? v3(1, 0, 0) : v3(0, 0, 1);
  return normalize(sub(ref, scale(axe, dot(ref, axe))));
}

/**
 * Forme d'une fixation, axe suivant +z, appui de la tête à l'origine.
 *
 * La version légère — deux prismes hexagonaux — est celle des boulons qui ne
 * font que quelques pixels.
 */
export function formeDeFixation(genre: Genre, detail: boolean): Solide {
  const t = new Tailleur();
  const e = detail ? RONDELLE.e : 0;
  const dessus = genre === 'boulon' ? TETE : ECROU;
  hexagone(t, -e, -e - dessus, COTE_TETE, detail);
  if (genre === 'ancrage') {
    // Écrou et contre-écrou sur la platine ; le reste de la tige est dans le béton.
    if (detail) {
      rondelle(t, 0, -e, COTE_TETE);
      hexagone(t, -e - dessus - 0.02, -e - dessus - 0.5, COTE_TETE, detail);
      tige(t, 0.8, COTE_ECROU, -e - dessus - 1.1, COTE_TETE);
    }
    return t.solide();
  }
  hexagone(t, e, e + ECROU, COTE_ECROU, detail);
  if (!detail) return t.solide();
  rondelle(t, 0, -e, COTE_TETE);
  rondelle(t, 0, e, COTE_ECROU);
  if (genre === 'boulon') tige(t, -e, COTE_TETE, -e, BOUT_DE_TIGE);
  return t.solide();
}

/** Point d'un cercle de rayon `r`, au rang k/n. */
const cercle = (r: number, k: number, n: number): [number, number] => {
  const a = (2 * Math.PI * k) / n;
  return [r * Math.cos(a), r * Math.sin(a)];
};

/** Disque ou polygone fermant un solide à la cote z, tourné vers `sens`. */
function fond(t: Tailleur, points: readonly (readonly [number, number])[], z: number, sens: number): void {
  const rangs = points.map(([x, y]) => t.sommet(x, y, z, 0, 0, sens));
  for (let k = 1; k + 1 < rangs.length; k++) {
    const [a, b, c] = [rangs[0], rangs[k], rangs[k + 1]] as [number, number, number];
    if (sens > 0) t.triangle(a, b, c);
    else t.triangle(a, c, b);
  }
}

/**
 * Tête ou écrou, de sa face d'appui `z0` à son dessus `z1`.
 *
 * Le dessus est chanfreiné à 30° : c'est ce cercle inscrit dans l'hexagone qui
 * fait reconnaître une tête de boulon d'un simple prisme.
 */
function hexagone(t: Tailleur, z0: number, z1: number, etage: number, chanfrein: boolean): void {
  const sens = Math.sign(z1 - z0);
  const h = etage * ETAGE;
  const r = PLATS / 2 / Math.cos(Math.PI / 6);
  const coins = Array.from({ length: 6 }, (_, k) => cercle(r, k, 6));
  const tri = (a: number, b: number, c: number): void => (sens > 0 ? t.triangle(a, b, c) : t.triangle(a, c, b));
  fond(t, coins, z0 + h, -sens);
  const bas = chanfrein ? z1 - sens * (r - PLATS / 2) * Math.tan(Math.PI / 6) : z1;
  const plats = Array.from({ length: 6 }, (_, k) => cercle(PLATS / 2, k + 0.5, 6));
  for (let k = 0; k < 6; k++) {
    const [a, b, m] = [coins[k], coins[(k + 1) % 6], plats[k]] as [number, number][] as [
      [number, number],
      [number, number],
      [number, number],
    ];
    const [nx, ny] = [m[0] / (PLATS / 2), m[1] / (PLATS / 2)];
    const s = (p: readonly [number, number], z: number): number => t.sommet(p[0], p[1], z + h, nx, ny, 0);
    const [a0, b0, b1, a1] = [s(a, z0), s(b, z0), s(b, bas), s(a, bas)];
    tri(a0, b0, b1);
    tri(a0, b1, a1);
    if (!chanfrein) continue;
    tri(a1, b1, s(m, z1));
    // L'angle abattu : du coin baissé au cercle du dessus.
    const avant = plats[(k + 5) % 6] as [number, number];
    const haut = cercle(PLATS / 2, k, 6);
    const [cx, cy] = cercle(Math.sin(Math.PI / 6), k, 6);
    const c = (p: readonly [number, number], z: number): number =>
      t.sommet(p[0], p[1], z + h, cx, cy, sens * Math.cos(Math.PI / 6));
    const [q0, q1, q2, q3] = [c(a, bas), c(m, z1), c(haut, z1), c(avant, z1)];
    tri(q0, q1, q2);
    tri(q0, q2, q3);
  }
  const dessus = chanfrein ? plats.flatMap((m, k) => [cercle(PLATS / 2, k, 6), m]) : coins;
  fond(t, dessus, z1 + h, sens);
}

const FACETTES_RONDELLE = 18;

/** Rondelle plate entre deux cotes. Son trou est celui de la tige : on ne le voit pas. */
function rondelle(t: Tailleur, z0: number, z1: number, etage: number): void {
  const [lo, hi] = [Math.min(z0, z1) + etage * ETAGE, Math.max(z0, z1) + etage * ETAGE];
  const bord = Array.from({ length: FACETTES_RONDELLE }, (_, k) => cercle(RONDELLE.d / 2, k, FACETTES_RONDELLE));
  manchon(t, bord, lo, bord, hi, 0);
  fond(t, bord, lo, -1);
  fond(t, bord, hi, 1);
}

const FACETTES_TIGE = 14;
const CHANFREIN = 0.08;

/** Tige filetée d'un étage à l'autre, chanfreinée à ses deux bouts. */
function tige(t: Tailleur, z0: number, etage0: number, z1: number, etage1: number): void {
  // L'étage du bas de la tige est le plus petit en cote vraie, pas en rangement.
  const [bas, haut] =
    etage0 > etage1
      ? [z1 + etage1 * ETAGE, z0 + etage0 * ETAGE]
      : [z0 + etage0 * ETAGE, z1 + etage1 * ETAGE];
  const plein = Array.from({ length: FACETTES_TIGE }, (_, k) => cercle(0.5, k, FACETTES_TIGE));
  const fin = plein.map(([x, y]): [number, number] => [x * (1 - 2 * CHANFREIN), y * (1 - 2 * CHANFREIN)]);
  manchon(t, fin, bas, plein, bas + CHANFREIN, -Math.SQRT1_2);
  manchon(t, plein, bas + CHANFREIN, plein, haut - CHANFREIN, 0);
  manchon(t, plein, haut - CHANFREIN, fin, haut, Math.SQRT1_2);
  fond(t, fin, bas, -1);
  fond(t, fin, haut, 1);
}

/** Bande de révolution d'une couronne à l'autre ; `nz` : inclinaison de sa normale. */
function manchon(
  t: Tailleur,
  c0: readonly (readonly [number, number])[],
  z0: number,
  c1: readonly (readonly [number, number])[],
  z1: number,
  nz: number,
): void {
  const n = c0.length;
  const nr = Math.sqrt(1 - nz * nz);
  const couronne = (c: typeof c0, z: number): number[] =>
    c.map(([x, y]) => {
      const l = Math.hypot(x, y);
      return t.sommet(x, y, z, (x / l) * nr, (y / l) * nr, nz);
    });
  const [r0, r1] = [couronne(c0, z0), couronne(c1, z1)];
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    t.quad(r0[k] as number, r0[j] as number, r1[j] as number, r1[k] as number);
  }
}

/** Place un sommet de la forme sur une fixation : le calcul que refait la carte. */
export function coteDeFixation(z: number, f: Pick<Fixation, 'd' | 'serrage' | 'longueur'>): number {
  const etage = Math.floor(z / ETAGE + 0.5);
  return (z - etage * ETAGE) * f.d + (etage === COTE_ECROU ? f.serrage : etage === BOUT_DE_TIGE ? f.longueur : 0);
}
