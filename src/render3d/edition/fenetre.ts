import type * as THREE from 'three';
import { boutVisible } from '../../core/edition3d/barres';
import type { AboutDesigne } from '../../core/edition3d/mouvoir';
import type { Member } from '../../core/geometry/member';
import type { Champ } from '../champ';
import type { PieceVue } from '../pieces';
import { enVecteur } from './accrochage';
import { aretesDe, coteDeBoite, traceur, type Tracer } from './traits';

/**
 * FENÊTRE — désigner tout ce que l'on entoure.
 *
 * Tirée vers la droite, elle prend ce qu'elle contient en entier ; vers la gauche, ce
 * qu'elle touche. ⚠ Elle traverse le bâtiment, comme en DAO : de face, un poteau
 * entouré emmène ceux qui sont derrière lui. Pour n'en prendre qu'un, on isole.
 */
export interface Cadre {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface Fenetre extends Cadre {
  /** Tirée vers la gauche : elle prend tout ce qu'elle touche. */
  readonly capture: boolean;
}

export const fenetreEntre = (a: { readonly x: number; readonly y: number }, b: { readonly x: number; readonly y: number }): Fenetre => ({
  x0: Math.min(a.x, b.x),
  y0: Math.min(a.y, b.y),
  x1: Math.max(a.x, b.x),
  y1: Math.max(a.y, b.y),
  capture: b.x < a.x,
});

const dedans = (f: Cadre, x: number, y: number): boolean => x >= f.x0 && x <= f.x1 && y >= f.y0 && y <= f.y1;

/** Le segment entre-t-il dans le cadre ? Rogné côté par côté, il en reste quelque chose. */
export function traverse(f: Cadre, ax: number, ay: number, bx: number, by: number): boolean {
  let [t0, t1] = [0, 1];
  for (const [p, q] of [
    [ax - bx, ax - f.x0],
    [bx - ax, f.x1 - ax],
    [ay - by, ay - f.y0],
    [by - ay, f.y1 - ay],
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

function prise(p: PieceVue, f: Fenetre, tracer: Tracer): boolean {
  // Sa boîte d'abord : elle règle presque tous les cas en douze traits.
  let [x0, y0, x1, y1, tout] = [Infinity, Infinity, -Infinity, -Infinity, true];
  for (const [a, b] of coteDeBoite(p)) {
    const t = tracer(a, b);
    if (!t) {
      tout = false;
      continue;
    }
    tout &&= t.entier && dedans(f, t.ax, t.ay) && dedans(f, t.bx, t.by);
    [x0, x1] = [Math.min(x0, t.ax, t.bx), Math.max(x1, t.ax, t.bx)];
    [y0, y1] = [Math.min(y0, t.ay, t.by), Math.max(y1, t.ay, t.by)];
  }
  if (tout) return true;
  if (x1 < f.x0 || x0 > f.x1 || y1 < f.y0 || y0 > f.y1) return false;
  for (const [a, b] of aretesDe(p)) {
    const t = tracer(a, b);
    if (!f.capture && !(t?.entier && dedans(f, t.ax, t.ay) && dedans(f, t.bx, t.by))) return false;
    if (f.capture && t && traverse(f, t.ax, t.ay, t.bx, t.by)) return true;
  }
  return !f.capture;
}

/** Pièces que prend la fenêtre. Les cordons n'en sont pas : ils suivent ce qu'ils soudent. */
export function piecesDansLaFenetre(champ: Champ, f: Fenetre): string[] {
  const tracer = traceur(champ);
  const out: string[] = [];
  for (const p of champ.designables()) if (p.famille !== 'cordon' && prise(p, f, tracer)) out.push(p.id);
  // Posée au milieu d'une grande tôle, elle n'en croise aucune arête : elle la touche pourtant.
  const t = f.capture ? champ.viser((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, true) : null;
  const id = t && champ.pieces[t.rang]?.id;
  return id && !out.includes(id) ? [...out, id] : out;
}

/** Abouts de barres que contient la fenêtre, et barres prises tout entières. */
export function aboutsDansLaFenetre(champ: Champ, barres: readonly Member[], f: Cadre): { readonly bouts: AboutDesigne[]; readonly entieres: string[] } {
  const projeter = champ.projeter();
  const bouts: AboutDesigne[] = [];
  const entieres: string[] = [];
  for (const b of barres) {
    if (!champ.montree(b.id)) continue;
    const pris = (['start', 'end'] as const).filter((bout) => {
      const e = projeter(enVecteur(boutVisible(b, bout)));
      return e !== null && dedans(f, e.x, e.y);
    });
    if (pris.length === 2) entieres.push(b.id);
    else for (const bout of pris) bouts.push({ piece: b.id, bout });
  }
  return { bouts, entieres };
}

/** Points que contient la fenêtre : les boulons, par leur tête. */
export function dansLaFenetre<T>(champ: Champ, l: Iterable<T>, ou: (x: T) => THREE.Vector3, f: Cadre): T[] {
  const projeter = champ.projeter();
  return [...l].filter((x) => {
    const e = projeter(ou(x));
    return e !== null && dedans(f, e.x, e.y);
  });
}
