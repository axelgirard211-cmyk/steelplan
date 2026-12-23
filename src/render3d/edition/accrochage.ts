import * as THREE from 'three';
import type { StructuralModel } from '../../core/build/types';
import { lexique } from '../../core/edition3d/lexique';
import { auCompteRond, pasDe, surLaDroite, type NatureDePoint, type PieceVisee } from '../../core/edition3d/visee';
import type { Member } from '../../core/geometry/member';
import { add, distance, dot, normalize, scale, sub, v3, type Vec3 } from '../../core/math/vec3';
import type { Projeter } from '../calque';
import type { Champ } from '../champ';
import type { Touche } from '../cueillette';
import type { Files } from '../files';
import { accrocher, type Accroche } from '../metre';

/**
 * ACCROCHAGE — le point remarquable que la main voulait, tout près de celui qu'elle
 * montre.
 *
 * ⚠ Les axes des barres passent avant leurs arêtes : c'est par eux qu'une charpente
 * s'assemble. Accroché à l'angle de la semelle, une barre arrivait à soixante-dix
 * millimètres du nœud, et le calcul n'y voyait plus d'assemblage.
 */
export interface Accroche3d {
  readonly p: Vec3;
  readonly nature: NatureDePoint;
}

/** Un point du bâtiment, connu d'avance : bout ou milieu d'un axe, croisement de files. */
export interface Repere extends Accroche3d {
  /** Barre dont c'est l'axe ; `null` pour un croisement de files. */
  readonly piece: string | null;
}

/** Portée de l'accrochage (px) : un point l'emporte sur un axe ou une arête. */
const PX_POINT = 12;
const PX_LIGNE = 8;
/** Avance que garde un point d'axe sur un angle du métal (px). */
const FAVEUR = 3;
/** Un axe court DANS le métal : son point se prend à travers la moitié du profil, pas à travers le bâtiment (mm). */
const EPAISSEUR = 450;
/** En deçà, deux points se confondent à l'écran : le plus proche de l'œil l'emporte (px). */
const PX_CONFONDUS = 0.75;

export const enVecteur = (p: Vec3): THREE.Vector3 => new THREE.Vector3(p.x, p.y, p.z);
export const enVec3 = (p: THREE.Vector3): Vec3 => v3(p.x, p.y, p.z);

/** Les repères d'un modèle, chacun une fois : cinq barres se rejoignent au même nœud. */
export function reperesDe(m: Pick<StructuralModel, 'members'>, files: Files): Repere[] {
  const vus = new Set<string>();
  const out: Repere[] = [];
  const poser = (p: Vec3, nature: NatureDePoint, piece: string | null): void => {
    const cle = `${piece === null ? '' : nature === 'milieu' ? 'm' : 'e'}${Math.round(p.x)}|${Math.round(p.y)}|${Math.round(p.z)}`;
    if (vus.has(cle)) return;
    vus.add(cle);
    out.push({ p, nature, piece });
  };
  for (const b of m.members) {
    poser(b.start, 'extremite', b.id);
    poser(b.end, 'extremite', b.id);
  }
  for (const b of m.members) poser(scale(add(b.start, b.end), 0.5), 'milieu', b.id);
  for (const x of files.x) for (const y of files.y) poser(v3(x, y, 0), 'file', null);
  return out;
}

interface Candidat extends Accroche3d {
  /** Écart au pointeur (px), et rang : ce qui a la plus petite note l'emporte. */
  readonly note: number;
  /** Un axe se prend dans l'épaisseur du métal ; un angle doit se voir. */
  readonly dedans: boolean;
}

const NATURE: Readonly<Record<Accroche, NatureDePoint>> = { sommet: 'sommet', centre: 'centre', milieu: 'milieu-arete', arete: 'arete', face: 'face' };

/** Où s'accrocher, ou `null` s'il n'y a rien de remarquable sous la main. */
export function accrocherA(
  champ: Champ,
  m: StructuralModel,
  reperes: readonly Repere[],
  souris: { readonly x: number; readonly y: number },
  touche: Touche | null,
  /** Point de départ : le pied de la perpendiculaire s'en déduit. */
  base: Vec3 | null,
): Accroche3d | null {
  const projeter = champ.projeter();
  const ecart = (p: THREE.Vector3): number => ecartDe(projeter, p, souris);
  const l: Candidat[] = [];
  const v = new THREE.Vector3();
  for (const { p, nature, piece } of reperes) {
    const e = ecart(v.set(p.x, p.y, p.z));
    if (e <= PX_POINT && (piece === null || champ.montree(piece))) l.push({ p, nature, note: e - FAVEUR, dedans: true });
  }
  const piece = touche && champ.pieces[touche.rang];
  if (touche && piece) {
    const barre = lexique(m).barres.get(piece.id);
    if (barre) l.push(...surLAxe(champ, barre, souris, base, ecart));
    const x = accrocher(piece, touche, souris, projeter, (p) => champ.recul(p));
    if (x.accroche !== 'face') l.push({ p: enVec3(x.p), nature: NATURE[x.accroche], note: ecart(x.p) + (x.accroche === 'arete' ? 2 * PX_POINT : 0), dedans: false });
  }
  return choisir(champ, l);
}

const ecartDe = (projeter: Projeter, p: THREE.Vector3, { x, y }: { readonly x: number; readonly y: number }): number => {
  const e = projeter(p);
  return e ? Math.hypot(e.x - x, e.y - y) : Infinity;
};

/** Sur l'axe de la barre visée : le pied de la perpendiculaire, et le point le plus proche, à une distance ronde du bout. */
function surLAxe(champ: Champ, b: Member, { x, y }: { readonly x: number; readonly y: number }, base: Vec3 | null, ecart: (p: THREE.Vector3) => number): Candidat[] {
  const r = champ.tirer(x, y);
  const [l, ax] = [distance(b.start, b.end), normalize(sub(b.end, b.start))];
  const out: Candidat[] = [];
  const dedans = (p: Vec3): boolean => {
    const s = dot(sub(p, b.start), ax);
    return s >= 0 && s <= l;
  };
  const pied = base && add(b.start, scale(ax, dot(sub(base, b.start), ax)));
  if (pied && dedans(pied) && distance(pied, base) > 1) {
    const e = ecart(enVecteur(pied));
    if (e <= PX_POINT) out.push({ p: pied, nature: 'perpendiculaire', note: e, dedans: true });
  }
  const q = surLaDroite({ o: enVec3(r.origin), d: enVec3(r.direction) }, b.start, ax);
  if (q && dedans(q)) {
    const bout = distance(q, b.start) <= l / 2 ? b.start : b.end;
    const p = auCompteRond(bout, q, pasDe(champ.maille(enVecteur(q))));
    const e = ecart(enVecteur(q));
    if (e <= PX_LIGNE && dedans(p)) out.push({ p, nature: 'axe', note: e + 2 * PX_POINT - FAVEUR, dedans: true });
  }
  return out;
}

/** Le mieux placé de ceux que l'on voit ; à égalité, le plus près de l'œil. */
function choisir(champ: Champ, l: readonly Candidat[]): Accroche3d | null {
  const tries = [...l].sort((a, b) => a.note - b.note);
  let mieux: { readonly c: Candidat; readonly d: number } | null = null;
  for (const c of tries) {
    if (mieux && c.note > mieux.c.note + PX_CONFONDUS) break;
    const v = champ.voir(enVecteur(c.p));
    if (!v || v.enfoui > (c.dedans ? EPAISSEUR : 0)) continue;
    if (!mieux || v.d < mieux.d - 1) mieux = { c: mieux ? { ...c, note: mieux.c.note } : c, d: v.d };
  }
  return mieux && { p: mieux.c.p, nature: mieux.c.nature };
}

/** La pièce touchée, telle que la reçoivent les commandes. */
export function pieceSous(champ: Champ, t: Touche): PieceVisee {
  const { vaut } = champ.pieces[t.rang] as { readonly vaut: readonly string[] };
  return {
    id: vaut[0] as string,
    ...(vaut.length > 1 ? { avec: vaut.slice(1) } : {}),
    point: enVec3(t.point),
    normale: enVec3(champ.normale(t)),
  };
}
