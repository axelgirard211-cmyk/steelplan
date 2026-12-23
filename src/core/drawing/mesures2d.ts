import { directionDe, type CoteDessin } from './annotations';
import { mesurerDes } from './contours2d';
import { transformer, translation } from './geometrie2d';
import { poigneesDe } from './operations2d';
import type { EntiteDessin } from './retouches';
import { pt, type DrawEntity, type Pt } from './scene';

/**
 * MESURES D'UNE ENTITÉ — sa longueur, son inclinaison, l'aire qu'elle enferme ; et la
 * même entité ramenée à la mesure que l'on écrit.
 *
 * ⚠ Tout est en millimètres papier et en degrés. Pour lire des mesures réelles, on donne
 * l'entité elle-même en vrai (`Regle.enVrai`).
 */

type De<K extends DrawEntity['kind']> = Extract<DrawEntity, { readonly kind: K }>;

const DEG = 180 / Math.PI;
/** ⚠ Un quart de tour tombe juste : `cos(90°)` laisserait une verticale penchée d'un cheveu. */
const QUARTS: readonly Pt[] = [pt(1, 0), pt(0, 1), pt(-1, 0), pt(0, -1)];
const cap = (degres: number): Pt => {
  const q = (((degres / 90) % 4) + 4) % 4;
  return QUARTS[q] ?? pt(Math.cos(degres / DEG), Math.sin(degres / DEG));
};

/** Un angle ramené entre 0 et 360°, sans la poussière du calcul. */
const tour = (degres: number): number => {
  const a = Math.round((degres - 360 * Math.floor(degres / 360)) * 1e9) / 1e9;
  return a >= 360 ? 0 : a;
};

/** Rayon d'un cercle à l'échelle, même s'il est dessiné plus gros que nature. */
export const rayonDe = (e: De<'cercle'>): number => e.reel ?? e.r;

/** Longueur dessinée ; `null` pour ce qui n'est pas un trait. */
export function longueurDe(e: EntiteDessin): number | null {
  switch (e.kind) {
    case 'ligne':
      return Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
    case 'polyligne':
      return e.points.reduce((s, p, i) => {
        const q = e.points[i + 1] ?? (e.fermee ? e.points[0] : undefined);
        return q ? s + Math.hypot(q.x - p.x, q.y - p.y) : s;
      }, 0);
    case 'cercle':
      return 2 * Math.PI * rayonDe(e);
    case 'arc':
      return Math.abs(e.a1 - e.a0) * e.r;
    default:
      return null;
  }
}

/** Aire enfermée, trous déduits ; `null` pour ce qui n'enferme rien. */
export function surfaceDe(e: EntiteDessin): number | null {
  if (e.kind === 'cercle') return Math.PI * rayonDe(e) ** 2;
  if (e.kind === 'polyligne') return e.fermee && e.points.length > 2 ? mesurerDes([{ contour: e.points, trous: [] }]).aire : null;
  return e.kind === 'hachure' || e.kind === 'remplissage' ? mesurerDes([e]).aire : null;
}

/* ---------------- Ligne ---------------- */

/** Direction de `a` vers `b`, de 0 à 360°. */
export const inclinaisonDe = (e: De<'ligne'>): number => tour(Math.atan2(e.b.y - e.a.y, e.b.x - e.a.x) * DEG);

/** À cette longueur : son départ reste où il est, et sa direction aussi. */
export function deLongueur(e: De<'ligne'>, l: number): De<'ligne'> {
  const l0 = longueurDe(e) as number;
  if (l0 < 1e-9) return { ...e, b: pt(e.a.x + l, e.a.y) };
  return { ...e, b: pt(e.a.x + ((e.b.x - e.a.x) * l) / l0, e.a.y + ((e.b.y - e.a.y) * l) / l0) };
}

/** Dans cette direction, de la même longueur, depuis son départ. */
export function dInclinaison(e: De<'ligne'>, degres: number): De<'ligne'> {
  const [u, l] = [cap(degres), longueurDe(e) as number];
  return { ...e, b: pt(e.a.x + u.x * l, e.a.y + u.y * l) };
}

/* ---------------- Arc ---------------- */

/** Angle que balaie un arc. */
export const ouvertureDe = (e: De<'arc'>): number => Math.abs(e.a1 - e.a0) * DEG;

/** De cette ouverture, depuis son départ et dans son sens. */
export const dOuverture = (e: De<'arc'>, degres: number): De<'arc'> => ({ ...e, a1: e.a0 + ((e.a1 < e.a0 ? -1 : 1) * degres) / DEG });

/* ---------------- Cote ---------------- */

export type Mesuree = 'alignee' | 'horizontale' | 'verticale' | 'autre';

/** Ce que mesure une cote : la distance de ses points, ou ce qu'elle en voit dans une direction. */
export function sensDe({ direction }: CoteDessin): Mesuree {
  if (direction === undefined) return 'alignee';
  const s = Math.abs(Math.sin(direction));
  return s < 1e-9 ? 'horizontale' : s > 1 - 1e-9 ? 'verticale' : 'autre';
}

/** La même cote, mesurée autrement. ⚠ Sa ligne reste où elle est : son écart se compte dans une autre direction. */
export function mesuree(e: CoteDessin, sens: Exclude<Mesuree, 'autre'>): CoteDessin {
  const milieu = (poigneesDe(e)[2] as { p: Pt }).p;
  const { direction: _, ...alignee } = e;
  const neuve: CoteDessin = sens === 'alignee' ? alignee : { ...alignee, direction: sens === 'horizontale' ? 0 : Math.PI / 2 };
  const d = directionDe(neuve);
  return { ...neuve, decalage: (milieu.x - e.a.x) * -Math.sin(d) + (milieu.y - e.a.y) * Math.cos(d) };
}

/* ---------------- Place ---------------- */

/** Le point par où l'on situe une entité, et son nom ; `null` si aucun ne va de soi. */
export function placeDe(e: EntiteDessin): { readonly nom: string; readonly p: Pt } | null {
  switch (e.kind) {
    case 'ligne':
      return { nom: 'Départ', p: e.a };
    case 'cercle':
    case 'arc':
      return { nom: 'Centre', p: e.c };
    case 'texte':
      return { nom: 'Insertion', p: e.at };
    default:
      return null;
  }
}

/** Amenée là, sans changer de forme ; une coordonnée laissée de côté ne bouge pas. */
export function placeeEn(e: EntiteDessin, { x, y }: Partial<Pt>): EntiteDessin {
  const p = placeDe(e)?.p;
  return p ? transformer(e, translation((x ?? p.x) - p.x, (y ?? p.y) - p.y)) : e;
}
