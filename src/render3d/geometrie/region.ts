import * as THREE from 'three';
import type { Pt2 } from '../../core/geometry/section';

/**
 * RÉGION PLANE — une section et ses vides, côté par côté.
 *
 * Tout ce que la vue 3D taille est un prisme : une barre, une tôle, un jarret.
 * La section y est décrite par ses CÔTÉS, et non par ses sommets, parce que la
 * normale appartient au côté : au même sommet, un angle droit en porte deux et
 * un congé une seule. On peut alors rogner une section — grugeage, fente — sans
 * jamais recalculer ce qui n'a pas bougé.
 */

/** Un segment du contour, le métal à sa gauche. */
export interface Cote {
  readonly a: Pt2;
  readonly b: Pt2;
  /** Normales sortantes à chaque bout : égales sur un plat, lissées sur un arc. */
  readonly na: Pt2;
  readonly nb: Pt2;
  /** Part du ciel vue de chaque bout, de 0 (fond d'un angle) à 1 (air libre). */
  readonly oa: number;
  readonly ob: number;
}

export type Cycle = readonly Cote[];

export interface Region {
  /** Contour extérieur, sens trigonométrique. */
  readonly exterieur: Cycle;
  /** Vides, sens horaire. */
  readonly vides: readonly Cycle[];
}

/**
 * Au-delà de cet angle, une arête du contour reste VIVE (degrés). En deçà, c'est
 * un arc : les deux facettes partagent leur normale et l'arrondi paraît rond.
 */
const ANGLE_VIF = 35;
const COS_VIF = Math.cos((ANGLE_VIF * Math.PI) / 180);

/** Deux points plus proches que cela sont le même (mm). */
const EPS = 1e-6;

/** Contour en côtés, normales lissées sur les arcs. */
export function cycleDe(points: readonly Pt2[], ouverture = 1): Cycle {
  const pts = points.filter((p, i) => {
    const q = points[(i + points.length - 1) % points.length] as Pt2;
    return Math.hypot(p.y - q.y, p.z - q.z) > EPS;
  });
  const n = pts.length;
  const normales: Pt2[] = [];
  const longueurs: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i] as Pt2;
    const b = pts[(i + 1) % n] as Pt2;
    const l = Math.hypot(b.y - a.y, b.z - a.z);
    normales.push({ y: (b.z - a.z) / l, z: -(b.y - a.y) / l });
    longueurs.push(l);
  }
  /*
   * ⚠ Au raccord d'un plat et d'un arc, c'est la normale du PLAT qui vaut pour
   * les deux. La moyenne des deux penchait celle du plat de quelques degrés à
   * chaque bout : l'âme d'un IPE 400 paraissait bombée, avec un dégradé d'un
   * congé à l'autre sur ce qui est une face plane.
   */
  const joint = (i: number, j: number): [Pt2, Pt2] => {
    const u = normales[i] as Pt2;
    const v = normales[j] as Pt2;
    if (u.y * v.y + u.z * v.z < COS_VIF) return [u, v];
    const lu = longueurs[i] as number;
    const lv = longueurs[j] as number;
    if (lu > 3 * lv) return [u, u];
    if (lv > 3 * lu) return [v, v];
    const l = Math.hypot(u.y + v.y, u.z + v.z);
    const m = { y: (u.y + v.y) / l, z: (u.z + v.z) / l };
    return [m, m];
  };
  return pts.map((a, i) => ({
    a,
    b: pts[(i + 1) % n] as Pt2,
    na: joint((i + n - 1) % n, i)[1],
    nb: joint(i, (i + 1) % n)[0],
    oa: ouverture,
    ob: ouverture,
  }));
}

/** L'arête entre deux côtés qui se suivent est-elle à tracer ? */
export function areteVive(avant: Cote, apres: Cote): boolean {
  return avant.nb.y * apres.na.y + avant.nb.z * apres.na.z < 0.906; // 25°
}

/* ------------------------------------------------------------------ */
/* Ouverture au ciel                                                   */
/* ------------------------------------------------------------------ */

const DIRECTIONS = Array.from({ length: 16 }, (_, k) => {
  const angle = ((k - 7.5) * 11 * Math.PI) / 180;
  return { cos: Math.cos(angle), sin: Math.sin(angle) };
});

/** Fond d'un tube : la lumière y entre par les bouts, on n'y peint pas du noir. */
const OUVERTURE_MINI = 0.15;

/**
 * Part du ciel que la section ne se masque pas à elle-même, vue du point situé à
 * la part `t` d'un côté.
 *
 * ⚠ L'ombre propre d'un profilé ouvert est ce qui le fait lire comme un I et non
 * comme une planche : l'intérieur des semelles est plus sombre que leur dessus.
 * Pour un prisme long, ce calcul dans le plan de la section est EXACT — le
 * masquage ne dépend que de la direction projetée. Il ne coûte rien à l'image :
 * la vue le lit au lieu de le calculer.
 */
export function cielVu(r: Region): (c: Cote, t: number) => number {
  const tous = [r.exterieur, ...r.vides].flat();
  return (c, t) => {
    const ly = c.b.y - c.a.y;
    const lz = c.b.z - c.a.z;
    const l = Math.hypot(ly, lz);
    const n = { y: lz / l, z: -ly / l };
    // Un peu en retrait des bouts et décollé de la face : le sommet, lui, touche
    // le côté voisin et se verrait masqué par lui dans toutes les directions.
    const e = Math.min(0.5, l * 0.1) / l;
    const k = Math.min(1 - e, Math.max(e, t));
    const p = { y: c.a.y + ly * k + n.y * 1e-3, z: c.a.z + lz * k + n.z * 1e-3 };
    let libre = 0;
    let total = 0;
    for (const d of DIRECTIONS) {
      const dy = n.y * d.cos - n.z * d.sin;
      const dz = n.z * d.cos + n.y * d.sin;
      total += d.cos;
      if (!tous.some((x) => x !== c && croise(p, dy, dz, x))) libre += d.cos;
    }
    return Math.max(OUVERTURE_MINI, libre / total);
  };
}

/** Pose sur chaque côté la part de ciel vue de ses deux bouts. */
export function ouvrir(r: Region): Region {
  const vu = cielVu(r);
  const cote = (c: Cote): Cote => ({ ...c, oa: vu(c, 0), ob: vu(c, 1) });
  return { exterieur: r.exterieur.map(cote), vides: r.vides.map((v) => v.map(cote)) };
}

/** Sous cette largeur (mm), la nuance d'un bord à l'autre d'un plat ne se voit pas. */
const PLAT_MINI = 30;

/**
 * Ajoute des sommets sur les longs plats dont l'éclairement n'est pas linéaire.
 *
 * ⚠ L'âme d'un I est sombre près des semelles et claire au milieu : avec deux
 * sommets, tout le plat prenait la valeur sombre de ses bords. `occupe` dit où
 * un trou empêche de poser un sommet — il doit tenir entier sur un seul côté.
 */
export function nuancer(r: Region, occupe: (c: Cote) => readonly (readonly [number, number])[]): Region {
  const vu = cielVu(r);
  const cycle = (cotes: Cycle): Cycle =>
    cotes.flatMap((c) => {
      if (Math.hypot(c.b.y - c.a.y, c.b.z - c.a.z) < PLAT_MINI) return [c];
      if (Math.abs(vu(c, 0.5) - (c.oa + c.ob) / 2) < 0.08) return [c];
      const pris = occupe(c);
      const libre = (t: number): boolean => pris.every(([de, a]) => t <= de || t >= a);
      const parts = [0.16, 0.5, 0.84].flatMap((vise) => {
        for (let e = 0; e <= 0.12; e += 0.02) {
          for (const t of [vise - e, vise + e]) if (libre(t)) return [t];
        }
        return [];
      });
      const out: Cote[] = [];
      let reste = c;
      let fait = 0;
      for (const t of parts) {
        const [avant, apres] = scinder(reste, (t - fait) / (1 - fait));
        const o = vu(c, t);
        out.push({ ...avant, ob: o });
        reste = { ...apres, oa: o };
        fait = t;
      }
      return [...out, reste];
    });
  return { exterieur: cycle(r.exterieur), vides: r.vides.map(cycle) };
}

/** La demi-droite p + t·(dy, dz) coupe-t-elle le côté ? */
function croise(p: Pt2, dy: number, dz: number, c: Cote): boolean {
  const ey = c.b.y - c.a.y;
  const ez = c.b.z - c.a.z;
  const det = dy * ez - dz * ey;
  if (Math.abs(det) < 1e-12) return false;
  const oy = c.a.y - p.y;
  const oz = c.a.z - p.z;
  const t = (oy * ez - oz * ey) / det;
  const u = (oy * dz - oz * dy) / det;
  return t > 1e-6 && u >= 0 && u <= 1;
}

/* ------------------------------------------------------------------ */
/* Découpe                                                             */
/* ------------------------------------------------------------------ */

const melange = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Coupe un côté en deux au paramètre `t`. */
function scinder(c: Cote, t: number): [Cote, Cote] {
  const m = { y: melange(c.a.y, c.b.y, t), z: melange(c.a.z, c.b.z, t) };
  const ny = melange(c.na.y, c.nb.y, t);
  const nz = melange(c.na.z, c.nb.z, t);
  const l = Math.hypot(ny, nz) || 1;
  const n = { y: ny / l, z: nz / l };
  const o = melange(c.oa, c.ob, t);
  return [
    { ...c, b: m, nb: n, ob: o },
    { ...c, a: m, na: n, oa: o },
  ];
}

/** Côtés du cycle, coupés là où ils franchissent la droite n·q = d. */
function franchir(cycle: Cycle, n: Pt2, d: number): Cote[] {
  const f = (q: Pt2): number => n.y * q.y + n.z * q.z - d;
  const out: Cote[] = [];
  for (const c of cycle) {
    const fa = f(c.a);
    const fb = f(c.b);
    if ((fa > EPS && fb < -EPS) || (fa < -EPS && fb > EPS)) out.push(...scinder(c, fa / (fa - fb)));
    else out.push(c);
  }
  return out;
}

/**
 * Garde de la région ce qui vérifie n·q ≤ d. Le bord neuf suit la droite.
 *
 * Une coupe peut séparer la région en plusieurs morceaux — les deux joues d'un
 * tube fendu — ou n'en laisser aucun.
 */
export function rogner(r: Region, n: Pt2, d: number): Region[] {
  const dedans = (c: Cote): boolean => n.y * (c.a.y + c.b.y) + n.z * (c.a.z + c.b.z) < 2 * d - EPS;
  const entiers: Cycle[] = [];
  const chaines: Cote[][] = [];
  for (const cycle of [r.exterieur, ...r.vides]) {
    const cotes = franchir(cycle, n, d);
    if (cotes.every(dedans)) {
      entiers.push(cotes);
      continue;
    }
    // On part d'un côté retiré : chaque suite de côtés gardés est alors entière.
    const depart = cotes.findIndex((c) => !dedans(c));
    let chaine: Cote[] | null = null;
    for (let k = 1; k <= cotes.length; k++) {
      const c = cotes[(depart + k) % cotes.length] as Cote;
      if (!dedans(c)) chaine = null;
      else if (chaine) chaine.push(c);
      else chaines.push((chaine = [c]));
    }
  }

  /*
   * Chaque suite se termine sur la droite ; le bord y file, métal à gauche,
   * jusqu'à la prochaine suite qui en repart. C'est ce qui recoud correctement
   * un tube, dont la droite traverse à la fois le dehors et le vide.
   */
  const u = (q: Pt2): number => -n.z * q.y + n.y * q.z;
  const cycles: Cote[][] = [];
  const restantes = new Set(chaines);
  while (restantes.size > 0) {
    const premiere = restantes.values().next().value as Cote[];
    const cycle: Cote[] = [];
    let c: Cote[] | null = premiere;
    while (c && restantes.has(c)) {
      restantes.delete(c);
      cycle.push(...c);
      const fin = (c[c.length - 1] as Cote).b;
      let suivante: Cote[] | null = null;
      let mieux = Infinity;
      for (const x of chaines) {
        const e = u((x[0] as Cote).a) - u(fin);
        if (e > -EPS && e < mieux) {
          mieux = e;
          suivante = x;
        }
      }
      if (!suivante) break;
      if (mieux > EPS) cycle.push({ a: fin, b: (suivante[0] as Cote).a, na: n, nb: n, oa: 1, ob: 1 });
      c = suivante;
    }
    cycles.push(cycle);
  }

  const exterieurs = [...cycles, ...entiers.filter((c) => aire(c) > 0)];
  const vides = entiers.filter((c) => aire(c) <= 0);
  return exterieurs.map((exterieur) => ({
    exterieur,
    vides: vides.filter((v) => exterieurs.length === 1 || contient(exterieur, (v[0] as Cote).a)),
  }));
}

/** Aire signée d'un contour (mm²) : positive dans le sens trigonométrique. */
export function aire(c: Cycle): number {
  return c.reduce((s, k) => s + k.a.y * k.b.z - k.b.y * k.a.z, 0) / 2;
}

/** Aire de métal d'une région (mm²). */
export function aireDe(r: Region): number {
  return aire(r.exterieur) + r.vides.reduce((s, v) => s + aire(v), 0);
}

function contient(c: Cycle, q: Pt2): boolean {
  let dedans = false;
  for (const { a, b } of c) {
    if (a.z > q.z !== b.z > q.z && q.y < a.y + ((b.y - a.y) * (q.z - a.z)) / (b.z - a.z)) dedans = !dedans;
  }
  return dedans;
}

/** Triangles d'une région : les sommets dans l'ordre des côtés, faces en sens trigonométrique. */
export function trianguler(r: Region): { points: Pt2[]; faces: number[][] } {
  const cycles = [r.exterieur, ...r.vides].map((c) => c.map((k) => k.a));
  return trianguleContours(cycles);
}

/** Même chose, d'un contour et de ses vides donnés en points. */
export function trianguleContours(cycles: readonly (readonly Pt2[])[]): { points: Pt2[]; faces: number[][] } {
  const [contour, ...trous] = cycles.map((c) => c.map((p) => new THREE.Vector2(p.y, p.z)));
  const points = cycles.flat();
  const faces = THREE.ShapeUtils.triangulateShape(contour as THREE.Vector2[], trous).map((f) => {
    const [a, b, c] = f.map((i) => points[i] as Pt2) as [Pt2, Pt2, Pt2];
    const s = (b.y - a.y) * (c.z - a.z) - (c.y - a.y) * (b.z - a.z);
    return s >= 0 ? f : [f[0] as number, f[2] as number, f[1] as number];
  });
  return { points, faces };
}
