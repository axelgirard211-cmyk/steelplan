import { distanceA, segmentsDe } from './geometrie2d';
import type { Ajout, EntiteDessin } from './retouches';
import type { DrawEntity, Pt } from './scene';
import type { Sheet } from './sheet';
import { croisementsPres, pointsRemarquables } from './viseur2d';

/**
 * À QUOI TIENT UNE COTE — ce que la planche générée porte sous chacun de ses points.
 *
 * ⚠ Une cote posée à la main est en millimètres de papier, son chiffre avec elle. Que le
 * modèle change : le dessin bouge dessous, et elle annonce toujours l'ancienne longueur, au
 * même endroit. Rien ne la distinguait des bonnes. Elle retient donc, quand elle s'écrit, sur
 * quoi elle est prise : un bout de trait, un centre, un trait. Le jour où il n'y est plus,
 * elle est à revoir (`retouches.ts`).
 */

/** De la plus sûre à la moins sûre : un point qui est un bout et sur un trait est un bout. */
export const PRISES = ['extremite', 'centre', 'quadrant', 'intersection', 'milieu', 'insertion', 'trait', 'cercle', 'droite'] as const;
export type Prise = (typeof PRISES)[number];

/**
 * Au-delà, ce n'est plus le même endroit (mm papier). ⚠ Bien moins que l'œil n'en voit : un
 * centième de papier vaut un millimètre au 1:100, et la cote serait fausse d'autant.
 */
const JEU = 1e-4;
/** Une droite est la même à un dix-millième de radian près. */
const MEME_ANGLE = 1e-4;

/** Ce que mesure un point d'une annotation : l'endroit, le cercle, ou la droite qui y passe. */
type Visee =
  | { readonly sur: 'point'; readonly p: Pt }
  | { readonly sur: 'cercle'; readonly p: Pt; readonly r: number }
  | { readonly sur: 'droite'; readonly p: Pt; readonly angle: number };

function viseesDe(e: EntiteDessin): readonly Visee[] {
  switch (e.kind) {
    case 'cote':
      return [e.a, e.b].map((p) => ({ sur: 'point', p }));
    case 'cote-rayon':
      return [{ sur: 'cercle', p: e.c, r: e.r }];
    case 'cote-angle':
      return [e.a, e.b].map((q) => ({ sur: 'droite', p: e.sommet, angle: Math.atan2(q.y - e.sommet.y, q.x - e.sommet.x) }));
    case 'repere':
      return e.points.slice(0, 1).map((p) => ({ sur: 'point', p }));
    default:
      return [];
  }
}

const proches = (a: Pt, b: Pt): boolean => Math.abs(a.x - b.x) <= JEU && Math.abs(a.y - b.y) <= JEU;

function memes(a: Visee, b: Visee | undefined): boolean {
  if (!b || a.sur !== b.sur || !proches(a.p, b.p)) return false;
  if (a.sur === 'cercle') return Math.abs(a.r - (b as typeof a).r) <= JEU;
  return a.sur === 'point' || Math.abs(Math.sin(a.angle - (b as typeof a).angle)) <= MEME_ANGLE;
}

/** Ce trait pourrait-il passer par ce point ? ⚠ Une planche en a des milliers : on n'interroge que ceux-là. */
function autourDe(p: Pt, t: DrawEntity): boolean {
  const entre = (v: number, a: number, b: number): boolean => v >= Math.min(a, b) - JEU && v <= Math.max(a, b) + JEU;
  switch (t.kind) {
    case 'ligne':
      return entre(p.x, t.a.x, t.b.x) && entre(p.y, t.a.y, t.b.y);
    case 'cercle':
    case 'arc':
      return entre(p.x, t.c.x - t.r, t.c.x + t.r) && entre(p.y, t.c.y - t.r, t.c.y + t.r);
    case 'texte':
      return proches(p, t.at);
    default:
      return true;
  }
}

/** Tout ce que ces traits offrent à cet endroit. */
function prisesAu(v: Visee, traits: readonly DrawEntity[]): ReadonlySet<Prise> {
  switch (v.sur) {
    case 'cercle':
      return new Set(traits.some((t) => (t.kind === 'cercle' || t.kind === 'arc') && proches(t.c, v.p) && Math.abs(t.r - v.r) <= JEU) ? ['cercle'] : []);
    case 'droite': {
      const [c, s] = [Math.cos(v.angle), Math.sin(v.angle)];
      const ecart = (q: Pt): number => Math.abs((q.x - v.p.x) * s - (q.y - v.p.y) * c);
      const cotes = traits.flatMap((t) => (t.kind === 'ligne' ? [[t.a, t.b] as const] : t.kind === 'polyligne' ? segmentsDe(t.points, t.fermee) : []));
      // Le côté de l'angle est un trait : pas un point qui se trouve sur sa droite.
      return new Set(cotes.some(([a, b]) => ecart(a) <= JEU && ecart(b) <= JEU && !proches(a, b)) ? ['droite'] : []);
    }
    case 'point': {
      const la = traits.filter((t) => autourDe(v.p, t));
      const out = new Set<Prise>(la.flatMap((t) => pointsRemarquables(t).flatMap((q) => (proches(q.p, v.p) ? [q.nature as Prise] : []))));
      if (croisementsPres(v.p, la, JEU).some((q) => proches(q, v.p))) out.add('intersection');
      if (la.some((t) => t.kind !== 'texte' && distanceA(v.p, t) <= JEU)) out.add('trait');
      return out;
    }
  }
}

/** ⚠ L'éditeur le redemande à chaque geste ; la planche générée, elle, ne change pas sous lui. */
const connues = new WeakMap<Sheet, Map<string, ReadonlySet<Prise>>>();
function prises(v: Visee, sheet: Sheet): ReadonlySet<Prise> {
  let deja = connues.get(sheet);
  if (!deja) connues.set(sheet, (deja = new Map()));
  const cle = JSON.stringify(v);
  let l = deja.get(cle);
  if (!l) deja.set(cle, (l = prisesAu(v, sheet.scene.entities)));
  return l;
}

/**
 * Cet ajout, et sur quoi il est pris dans la planche. ⚠ Un point que la main n'a pas bougé
 * depuis `avant` garde sa prise : pousser la ligne d'une cote périmée ne la rend pas juste.
 */
export function attacher(a: Ajout, avant: EntiteDessin | null, sheet: Sheet): Ajout {
  const { tient: anciennes, ...nu } = a;
  const deja = avant ? viseesDe(avant) : [];
  const tient = viseesDe(a.entite).map((v, i) => (anciennes && memes(v, deja[i]) ? (anciennes[i] ?? null) : (PRISES.find((x) => prises(v, sheet).has(x)) ?? null)));
  return tient.some((x) => x !== null) ? { ...nu, tient } : nu;
}

/** L'un de ses points n'est plus sur ce qu'il mesurait : le modèle a changé sous elle. */
export function lachee(a: Ajout, sheet: Sheet): boolean {
  if (!a.tient) return false;
  const visees = viseesDe(a.entite);
  return a.tient.some((x, i) => x !== null && visees[i] !== undefined && !prises(visees[i], sheet).has(x));
}
