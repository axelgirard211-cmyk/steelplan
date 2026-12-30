import { add, distance, normalize, scale, sub, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import type { BoltPlacement } from '../build/bolts';
import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import { boulonsDe, estUnBoulon, idDuBoulon } from './boulons';
import type { Retouche } from './carnet';
import { copier } from './copier';
import { effacer, sansOrphelines } from './effacer';
import { lexique } from './lexique';
import { translation, type Mouvement } from './mouvement';
import { deplacer, etirer, type Designation } from './mouvoir';
import { copierLesOuvertures, effacerLesOuvertures, menerLesOuvertures } from './ouvertures';
import { percer, reprendreTrous, trousDuBoulon, type TrouDesigne, type TrouSitue } from './percer';
import { changer, type Proprietes } from './proprietes';
import type { Creation } from './recopie';

/**
 * TOUTE UNE SÉLECTION : des pièces, des cordons, des boulons (`boulons.ts`), ou le cadre d'une
 * ouverture, qui l'emmène avec lui (`ouvertures.ts`).
 *
 * ⚠ Pris avec une des pièces qu'il serre, un boulon la suit de lui-même : il ne se déplace pas une
 * seconde fois.
 */
export { boulonsDe, estUnBoulon, idDuBoulon } from './boulons';

/**
 * Tous les trous que traverse le boulon de celui-ci ; le trou seul, s'il n'en a pas.
 *
 * ⚠ Reprendre un trou sans son vis-à-vis démonte le boulon : on les reprend ensemble.
 */
export function trousEnFace(p: ProjectParams, m: StructuralModel, h: TrouDesigne): readonly TrouDesigne[] {
  for (const b of boulonsDe(m).values()) {
    if (!b.pieces.includes(h.piece)) continue;
    const l: TrouSitue[] = trousDuBoulon(p, m, b);
    if (l.some((x) => x.piece === h.piece && x.place === h.place)) return l;
  }
  return [h];
}

/** Les pièces d'une sélection, et ses boulons que ne tient aucune d'elles. */
function trier(m: StructuralModel, ids: Iterable<string>): { readonly pieces: string[]; readonly boulons: BoltPlacement[] } {
  const connus = boulonsDe(m);
  const l = [...ids];
  const pieces = l.filter((id) => !estUnBoulon(id));
  const prises = new Set(pieces);
  return { pieces, boulons: l.flatMap((id) => connus.get(id) ?? []).filter((b) => !b.pieces.some((x) => prises.has(x))) };
}

/** Les mêmes boulons, dans un modèle dont les pièces ont bougé ; sans ceux qui les ont suivies. */
const restes = (n: StructuralModel, l: readonly BoltPlacement[]): BoltPlacement[] => l.flatMap((b) => boulonsDe(n).get(idDuBoulon(b)) ?? []);

/** `barresSeules` : le cadre d'une ouverture se déplace sans elle. */
export function deplacerTout(p: ProjectParams, m: StructuralModel, ids: readonly string[], t: Mouvement, barresSeules = false): Retouche {
  const ouvertures = barresSeules ? null : menerLesOuvertures(p, m, { pieces: ids }, t);
  if (ouvertures) return { ...p, ouvertures };
  const { pieces, boulons } = trier(m, ids);
  let q = pieces.length > 0 ? { ...p, ...deplacer(p, m, pieces, t) } : p;
  if (boulons.length > 0) {
    const n = pieces.length > 0 ? buildProject(q) : m;
    for (const b of restes(n, boulons)) for (const h of trousDuBoulon(q, n, b)) q = { ...q, ...reprendreTrous(q, n, [h], { pas: sub(t.point(h.centre), h.centre) }) };
  }
  return q;
}

export function etirerTout(p: ProjectParams, m: StructuralModel, d: Designation, pas: Vec3): Retouche {
  const ouvertures = menerLesOuvertures(p, m, d, translation(pas));
  return ouvertures ? { ...p, ouvertures } : etirer(p, m, d, pas);
}

export interface Copie extends Creation {
  /** Boulons dont la copie tombait à côté de toute pièce. */
  readonly manques: number;
  /** Pourquoi des ouvertures copiées n'ont pas été posées. */
  readonly refusees: readonly string[];
}

export function copierTout(p: ProjectParams, m: StructuralModel, ids: readonly string[], mouvements: readonly Mouvement[]): Copie {
  const o = copierLesOuvertures(p, m, { pieces: ids }, mouvements);
  if (o) return { freeMembers: p.freeMembers, retouches3d: p.retouches3d, doubles: 0, manques: 0, ...o };
  const { pieces, boulons } = trier(m, ids);
  const c = pieces.length > 0 ? copier(p, m, pieces, mouvements) : { freeMembers: p.freeMembers, retouches3d: p.retouches3d, crees: [], doubles: 0 };
  let q = { ...p, freeMembers: c.freeMembers, retouches3d: c.retouches3d };
  let manques = 0;
  if (boulons.length > 0) {
    const n = pieces.length > 0 ? buildProject(q) : m;
    const poses = boulons.map((b) => ({ b, trous: trousDuBoulon(p, m, b) }));
    for (const t of mouvements) {
      for (const { b, trous } of poses) {
        // Là-bas, il n'y a peut-être plus que l'une des pièces qu'il serrait : on perce celle que l'on y trouve.
        const axe = t.direction(normalize(b.axis));
        const r = trous.reduce<ReturnType<typeof percer>>((x, h) => x ?? percer(q, n, t.point(h.centre), axe, b.d), null);
        if (r) q = { ...q, ...r.retouche };
        else manques += 1;
      }
    }
  }
  return { freeMembers: q.freeMembers, retouches3d: q.retouches3d, crees: c.crees, doubles: c.doubles, manques, refusees: [] };
}

export function effacerTout(p: ProjectParams, m: StructuralModel, ids: readonly string[]): Retouche {
  const ouvertures = effacerLesOuvertures(p, m, { pieces: ids });
  if (ouvertures) return { ...sansOrphelines(p, m, { freeMembers: p.freeMembers, retouches3d: p.retouches3d, ouvertures }), ouvertures };
  const { pieces, boulons } = trier(m, ids);
  let q = pieces.length > 0 ? { ...p, ...effacer(p, m, pieces) } : p;
  if (boulons.length > 0) {
    const n = pieces.length > 0 ? buildProject(q) : m;
    q = { ...q, ...reprendreTrous(q, n, restes(n, boulons).flatMap((b) => trousDuBoulon(q, n, b)), 'reboucher') };
  }
  return q;
}

/** Une propriété changée sur toute la sélection ; `percage` vaut pour les trous de ses boulons. */
export function changerTout(p: ProjectParams, m: StructuralModel, ids: Iterable<string>, x: Proprietes & { readonly percage?: number }): Retouche {
  const l = [...ids];
  const { percage, ...reste } = x;
  let q = { ...p, ...changer(p, m, l.filter((id) => !estUnBoulon(id)), reste) };
  if (percage !== undefined) {
    const trous = l.flatMap((id) => boulonsDe(m).get(id) ?? []).flatMap((b) => trousDuBoulon(p, m, b));
    q = { ...q, ...reprendreTrous(q, m, trous, { d: percage }) };
  }
  return q;
}

/**
 * La sélection, une fois la retouche faite : ce qui en reste, les pièces qui ont
 * changé de nom — un jarret déplacé devient une pièce ajoutée —, et les boulons là
 * où le mouvement les a menés.
 */
export function retrouver(ids: Iterable<string>, avant: { readonly p: Retouche; readonly m: StructuralModel }, apres: { readonly p: Retouche; readonly m: StructuralModel }, t?: Mouvement): string[] {
  const l = [...ids];
  const lx = lexique(apres.m);
  const la = (id: string): boolean => lx.barres.has(id) || lx.jarrets.has(id) || lx.toles.has(id) || lx.cordons.has(id);
  const connues = lexique(avant.m);
  const etait = (id: string): boolean => connues.barres.has(id) || connues.jarrets.has(id) || connues.toles.has(id) || connues.cordons.has(id);
  // ⚠ Une ouverture menée ailleurs y coupe d'autres lisses, qui ne sont pas celles que l'on tenait.
  const ouverture = apres.p.ouvertures !== undefined && apres.p.ouvertures !== avant.p.ouvertures;
  const perdues = !ouverture && l.some((id) => !estUnBoulon(id) && !la(id));
  const neuves = perdues ? [...lx.barres.keys(), ...lx.jarrets.keys(), ...lx.toles.keys()].filter((id) => !etait(id)) : [];
  const [boulons, apresBoulons] = [boulonsDe(avant.m), boulonsDe(apres.m)];
  const suivis = l.flatMap((id) => {
    const b = boulons.get(id);
    if (!b) return [];
    const q = t ? t.point(b.at) : b.at;
    const direct = idDuBoulon({ at: q });
    if (apresBoulons.has(direct)) return [direct];
    // La tête a pu changer de côté avec l'empilage.
    const bout = t ? t.point(add(b.at, scale(normalize(b.axis), b.grip))) : add(b.at, scale(normalize(b.axis), b.grip));
    for (const [cle, x] of apresBoulons) if (distance(x.at, q) < 1 || distance(x.at, bout) < 1) return [cle];
    return [];
  });
  return [...new Set([...l.filter((id) => !estUnBoulon(id) && la(id)), ...neuves, ...suivis])];
}
