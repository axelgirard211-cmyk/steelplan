import { directionDe, estAnnotation } from './annotations';
import { translation, transformer } from './geometrie2d';
import { flattenArc, hatchLines } from './hatch';
import { arcPar3Points } from './operations2d';
import { traitsDe, type EntiteDessin } from './retouches';
import { pt, type DrawEntity, type Pt } from './scene';

/**
 * RÉUNIR, DÉFAIRE, TIRER — les opérations de DAO qui regardent plusieurs traits à la
 * fois, ou les parties d'un seul. ⚠ Tout est en millimètres papier.
 */

/** Deux bouts plus proches que cela se touchent (mm papier) : moins que l'épaisseur du trait le plus fin. */
export const TOLERANCE = 0.05;
/** Flèche d'un arc que l'on réunit à des lignes : une polyligne n'est faite que de segments. */
const FLECHE = 0.01;

const plus = (a: Pt, b: Pt): Pt => pt(a.x + b.x, a.y + b.y);
const distance = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/* ------------------------------------------------------------------ */
/* Décomposer                                                          */
/* ------------------------------------------------------------------ */

/** Les traits simples dont une entité est faite, ou `null` si elle n'en a qu'un. */
export function decomposer(e: EntiteDessin, echelle: number): EntiteDessin[] | null {
  if (estAnnotation(e)) return traitsDe(e, echelle);
  if (e.kind === 'polyligne') {
    const n = e.points.length;
    if (n < 2) return null;
    return Array.from({ length: e.fermee && n > 2 ? n : n - 1 }, (_, i): EntiteDessin => ({ kind: 'ligne', a: e.points[i] as Pt, b: e.points[(i + 1) % n] as Pt, layer: e.layer }));
  }
  if (e.kind === 'hachure') return hatchLines(e.contour, e.trous, e.pas, e.angle).map(({ a, b }) => ({ kind: 'ligne', a, b, layer: e.layer }));
  return null;
}

/* ------------------------------------------------------------------ */
/* Joindre                                                             */
/* ------------------------------------------------------------------ */

export interface Reunion {
  readonly entite: EntiteDessin;
  /** Rangs des entités réunies, dans l'ordre où elles ont été données. */
  readonly de: readonly number[];
}

type Ligne = Extract<DrawEntity, { kind: 'ligne' }>;

/** Les points d'une entité qui a deux bouts, ou `null`. */
function chaine(e: EntiteDessin, finesse: number): readonly Pt[] | null {
  if (e.kind === 'ligne') return [e.a, e.b];
  if (e.kind === 'polyligne' && !e.fermee && e.points.length > 1) return e.points;
  if (e.kind === 'arc') return flattenArc(e.c, e.r, e.a0, e.a1, finesse);
  return null;
}

/**
 * JOINDRE : des traits bout à bout n'en font plus qu'un. Des lignes toutes portées par
 * une même droite deviennent une seule ligne, même espacées ; les autres, lignes, arcs
 * et polylignes ouvertes, une polyligne, fermée si elle revient à son départ.
 * Ne rend que ce qui a été réuni.
 */
export function joindre(entites: readonly EntiteDessin[], finesse = FLECHE): Reunion[] {
  const lignes = entites.flatMap((e, i) => (e.kind === 'ligne' ? [{ e, i }] : []));
  if (lignes.length > 1 && lignes.length === entites.length && lignes.every(({ e }) => surLaDroite((lignes[0] as { e: Ligne }).e, e))) {
    return [{ entite: fondre(lignes.map((x) => x.e)), de: lignes.map((x) => x.i) }];
  }
  const libres = new Map(entites.flatMap((e, i) => {
    const l = chaine(e, finesse);
    return l && l.length > 1 ? [[i, l] as const] : [];
  }));
  const out: Reunion[] = [];
  for (const [i, l] of [...libres]) {
    if (!libres.has(i)) continue;
    libres.delete(i);
    let points = [...l];
    const de = [i];
    for (let suite = voisine(points, libres); suite; suite = voisine(points, libres)) {
      points = suite.points;
      libres.delete(suite.rang);
      de.push(suite.rang);
    }
    if (de.length === 1) continue;
    const ferme = points.length > 3 && distance(points[0] as Pt, points[points.length - 1] as Pt) <= TOLERANCE;
    const nets = sansSommetDroit(ferme ? points.slice(0, -1) : points, ferme);
    const { layer } = entites[i] as EntiteDessin;
    const [a, b] = nets;
    out.push({ entite: nets.length === 2 && a && b ? { kind: 'ligne', a, b, layer } : { kind: 'polyligne', points: nets, fermee: ferme, layer }, de });
  }
  return out;
}

/** La première chaîne qui touche l'un des bouts de celle-ci, cousue à elle. */
function voisine(points: readonly Pt[], libres: ReadonlyMap<number, readonly Pt[]>): { readonly points: Pt[]; readonly rang: number } | null {
  const [tete, queue] = [points[0] as Pt, points[points.length - 1] as Pt];
  // Elle s'est refermée : rien ne s'y ajoute plus.
  if (points.length > 3 && distance(tete, queue) <= TOLERANCE) return null;
  for (const [rang, l] of libres) {
    const [a, b] = [l[0] as Pt, l[l.length - 1] as Pt];
    if (distance(queue, a) <= TOLERANCE) return { points: [...points, ...l.slice(1)], rang };
    if (distance(queue, b) <= TOLERANCE) return { points: [...points, ...[...l].reverse().slice(1)], rang };
    if (distance(tete, b) <= TOLERANCE) return { points: [...l.slice(0, -1), ...points], rang };
    if (distance(tete, a) <= TOLERANCE) return { points: [...[...l].reverse().slice(0, -1), ...points], rang };
  }
  return null;
}

/** Écart d'un point à une droite. */
const ecart = (a: Pt, b: Pt, p: Pt): number => Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / (distance(a, b) || 1);

function surLaDroite(d: Ligne, e: Ligne): boolean {
  // La plus longue des deux porte la droite : une ligne courte ne sait pas la donner.
  const [l, c] = distance(d.a, d.b) >= distance(e.a, e.b) ? [d, e] : [e, d];
  return distance(l.a, l.b) > TOLERANCE && ecart(l.a, l.b, c.a) <= TOLERANCE && ecart(l.a, l.b, c.b) <= TOLERANCE;
}

/** Une seule ligne, du bout le plus loin à l'autre. */
function fondre(l: readonly Ligne[]): Ligne {
  const premiere = l[0] as Ligne;
  const bouts = l.flatMap((e) => [e.a, e.b]);
  let [a, b] = [premiere.a, premiere.b];
  for (const p of bouts) for (const q of bouts) if (distance(p, q) > distance(a, b)) [a, b] = [p, q];
  const [dx, dy] = [premiere.b.x - premiere.a.x, premiere.b.y - premiere.a.y];
  return (b.x - a.x) * dx + (b.y - a.y) * dy >= 0 ? { ...premiere, a, b } : { ...premiere, a: b, b: a };
}

/** Sans les sommets où rien ne tourne : deux lignes alignées, bout à bout, n'en font qu'une. */
function sansSommetDroit(l: readonly Pt[], ferme: boolean): Pt[] {
  const n = l.length;
  return l.filter((p, i) => {
    if (!ferme && (i === 0 || i === n - 1)) return true;
    const [a, b] = [l[(i + n - 1) % n] as Pt, l[(i + 1) % n] as Pt];
    const [ux, uy, vx, vy] = [p.x - a.x, p.y - a.y, b.x - p.x, b.y - p.y];
    const [lu, lv] = [Math.hypot(ux, uy), Math.hypot(vx, vy)];
    // ⚠ Le sinus, et non l'écart : sur un arrondi, chaque sommet n'est qu'à un centième de la corde.
    return lu < 1e-9 || lv < 1e-9 ? lv >= 1e-9 : ux * vx + uy * vy < 0 || Math.abs(ux * vy - uy * vx) > 1e-6 * lu * lv;
  });
}

/* ------------------------------------------------------------------ */
/* Étirer                                                              */
/* ------------------------------------------------------------------ */

/**
 * ÉTIRER : déplace de `d` ce qui est dans la fenêtre — les sommets, les bouts, les
 * origines —, et laisse le reste. Rend l'entité elle-même si rien n'a bougé.
 */
export function etirer(e: EntiteDessin, dedans: (p: Pt) => boolean, d: Pt): EntiteDessin {
  const va = (p: Pt): Pt => (dedans(p) ? plus(p, d) : p);
  const tous = (l: readonly Pt[]): readonly Pt[] => (l.some(dedans) ? l.map(va) : l);
  switch (e.kind) {
    case 'ligne':
      return dedans(e.a) || dedans(e.b) ? { ...e, a: va(e.a), b: va(e.b) } : e;
    case 'polyligne':
    case 'repere':
      return e.points.some(dedans) ? { ...e, points: tous(e.points) } : e;
    case 'hachure':
    case 'remplissage':
      return e.contour.some(dedans) || e.trous.some((t) => t.some(dedans)) ? { ...e, contour: tous(e.contour), trous: e.trous.map(tous) } : e;
    case 'cercle':
      return dedans(e.c) ? { ...e, c: va(e.c) } : e;
    case 'texte':
      return dedans(e.at) ? { ...e, at: va(e.at) } : e;
    case 'arc':
      return etirerLArc(e, dedans, d);
    case 'cote-rayon':
      return dedans(e.c) ? { ...e, c: va(e.c), vers: plus(e.vers, d) } : dedans(e.vers) ? { ...e, vers: va(e.vers) } : e;
    case 'cote-angle':
      return [e.sommet, e.a, e.b].some(dedans) ? { ...e, sommet: va(e.sommet), a: va(e.a), b: va(e.b) } : e;
    case 'cote': {
      const dir = directionDe(e);
      const n = pt(-Math.sin(dir), Math.cos(dir));
      const t = ((e.b.x - e.a.x) * Math.cos(dir) + (e.b.y - e.a.y) * Math.sin(dir)) / 2;
      const ligne = pt(e.a.x + t * Math.cos(dir) + n.x * e.decalage, e.a.y + t * Math.sin(dir) + n.y * e.decalage);
      const [da, db, dl] = [dedans(e.a), dedans(e.b), dedans(ligne)];
      if (!da && !db && !dl) return e;
      const vers = d.x * n.x + d.y * n.y;
      // Une cote alignée dont un seul bout bouge tourne avec lui : elle garde son décalage.
      // Sinon la ligne de cote reste où elle est, à moins d'être elle-même dans la fenêtre.
      const decalage = e.direction === undefined && da !== db ? e.decalage : e.decalage + (dl ? vers : 0) - (da ? vers : 0);
      return { ...e, a: va(e.a), b: va(e.b), decalage };
    }
  }
}

/** Un arc tiré par un bout garde sa flèche ; pris par les deux, il se déplace. */
function etirerLArc(e: Extract<DrawEntity, { kind: 'arc' }>, dedans: (p: Pt) => boolean, d: Pt): EntiteDessin {
  const sur = (a: number): Pt => pt(e.c.x + e.r * Math.cos(a), e.c.y + e.r * Math.sin(a));
  const [a, m, b] = [sur(e.a0), sur((e.a0 + e.a1) / 2), sur(e.a1)];
  const [da, db] = [dedans(a), dedans(b)];
  if (!da && !db) return e;
  if (da && db) return transformer(e, translation(d.x, d.y));
  const [a2, b2] = [da ? plus(a, d) : a, db ? plus(b, d) : b];
  // La flèche se compte à gauche de la corde.
  const [l, l2] = [distance(a, b), distance(a2, b2)];
  if (l < 1e-9 || l2 < 1e-9) return e;
  const fleche = ((m.x - (a.x + b.x) / 2) * -(b.y - a.y) + (m.y - (a.y + b.y) / 2) * (b.x - a.x)) / l;
  const m2 = pt((a2.x + b2.x) / 2 - (fleche * (b2.y - a2.y)) / l2, (a2.y + b2.y) / 2 + (fleche * (b2.x - a2.x)) / l2);
  return arcPar3Points(a2, m2, b2, e.layer) ?? e;
}
