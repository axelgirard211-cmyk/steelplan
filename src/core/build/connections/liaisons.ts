import { getProfile } from '../../catalog/index';
import { memberFrame, type Member } from '../../geometry/member';
import { distance, dot, normalize, sub, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { genou, type ReglagesDuNoeud } from '../genou';
import type { Haunch } from '../types';
import { surLAxe } from './geom';

/**
 * QUI TOUCHE QUI, lu sur la géométrie des pièces et non sur leurs noms.
 *
 * Une pièce ajoutée à la main n'a pas l'identifiant que le générateur lui aurait
 * donné : un poteau recopié doit trouver sa traverse, son jarret et ses platines
 * comme les autres.
 */

/**
 * Traverse → jarrets soudés sous elle : racine ET pointe sur son axe ; la racine seule quand il
 * passe sous un joint de traverse qui n'a de place nulle part ailleurs.
 */
export type JarretsParTraverse = ReadonlyMap<string, readonly Haunch[]>;

export function jarretsParTraverse(haunches: readonly Haunch[], members: readonly Member[]): JarretsParTraverse {
  const out = new Map<string, Haunch[]>();
  if (haunches.length === 0) return out;
  const traverses = members.filter((m) => m.role === 'traverse');
  for (const h of haunches) {
    const t = traverses.find((m) => surLAxe(h.root, m, 2) && surLAxe(h.tip, m, 2)) ?? traverses.find((m) => surLAxe(h.root, m, 2));
    if (!t) continue;
    const l = out.get(t.id);
    if (l) l.push(h);
    else out.set(t.id, [h]);
  }
  return out;
}

/** Le jarret dont la racine est à cet about de la traverse. */
export function jarretAuBout(jarrets: JarretsParTraverse, traverse: Member, about: Vec3): Haunch | undefined {
  const portee = 2 * getProfile(traverse.profileId).h;
  return jarrets.get(traverse.id)?.find((x) => distance(x.root, about) < Math.max(portee, 1000) && distance(x.root, about) < distance(x.tip, about));
}

/** Sa hauteur sous la traverse (mm) ; 0 s'il n'y en a pas. */
export const sousJarretAuBout = (jarrets: JarretsParTraverse, traverse: Member, about: Vec3): number =>
  Math.max(0, jarretAuBout(jarrets, traverse, about)?.rootDepth ?? 0);

/** La traverse posée sur la tête d'un poteau, et sa direction depuis lui. */
export interface TraverseDuPoteau {
  readonly traverse: Member;
  readonly about: 'start' | 'end';
  /** Du nœud vers la travée, unitaire. */
  readonly vers: Vec3;
}

export function traverseDuPoteau(po: Member, traverses: readonly Member[]): TraverseDuPoteau | null {
  const traverse = traverses.find((m) => surLAxe(po.end, m, 2));
  if (!traverse) return null;
  const about = distance(traverse.start, po.end) < 2 ? 'start' : 'end';
  return { traverse, about, vers: normalize(sub(about === 'start' ? traverse.end : traverse.start, po.end)) };
}

/**
 * Altitude du bas de la platine de genou d'un poteau, ou `null` sans genou.
 *
 * C'est la limite haute de tout ce qui se soude sur la face intérieure du
 * poteau : la platine de la traverse y est plaquée sur toute sa largeur.
 */
export function basDuGenou(p: ProjectParams, po: Member, traverses: readonly Member[], jarrets: JarretsParTraverse): number | null {
  const t = p.frame.enabled ? traverseDuPoteau(po, traverses) : null;
  if (!t) return null;
  const { platine } = genou(p, po.end, t.vers, po.profileId, t.traverse.profileId, sousJarretAuBout(jarrets, t.traverse, po.end), reglagesDuGenou(p, po));
  return platine.centre.z - (platine.hauteur / 2) * axeDuPoteau(po).z;
}

/** Axe d'un poteau, de son pied vers sa tête. */
export const axeDuPoteau = (po: Member): Vec3 => memberFrame(po).ax;

/** Ce que la main a changé en tête d'un poteau : son axe, l'épaisseur de son plat, et celle de la platine qui s'y boulonne. */
export const reglagesDuGenou = (p: ProjectParams, po: Member, platine = `${po.id}-PLA`): ReglagesDuNoeud => ({
  epaisseur: epaisseurDeTole(p, platine, p.connections.rafterToColumn.thickness),
  epaisseurDuPlat: epaisseurDuPlatDeTete(p, po),
  axePoteau: axeDuPoteau(po),
});

/** Épaisseur du plat qui ferme un poteau en tête, quand le réglage du projet le demande (mm). */
export const epaisseurDuPlatDeTete = (p: ProjectParams, po: Member): number => epaisseurDeTole(p, `${po.id}-PF`, p.connections.raidisseurs.epaisseur);

/**
 * Traverse dont l'about est en face de celui-ci au faîtage : même plan, versants
 * opposés, abouts au même point à une demi-hauteur près — deux traverses de
 * profils différents s'alignent par le dessus, pas par l'axe.
 */
export function traverseDEnFace(tr: Member, sommet: Vec3, traverses: readonly Member[]): { readonly traverse: Member; readonly bout: 'start' | 'end' } | null {
  const d = normalize(sub(milieu(tr), sommet));
  let mieux: { traverse: Member; bout: 'start' | 'end' } | null = null;
  let dMin = Infinity;
  for (const b of traverses) {
    if (b === tr) continue;
    const bout = b.end.z > b.start.z ? 'end' : 'start';
    const s = b[bout];
    const ecart = distance(s, sommet);
    if (ecart >= dMin || ecart > Math.max(2, (getProfile(tr.profileId).h + getProfile(b.profileId).h) / 4)) continue;
    // De l'autre côté du joint : le tronçon d'une traverse éclissée continue, lui, dans la même direction.
    const v = normalize(sub(milieu(b), s));
    if (d.x * v.x + d.y * v.y > 0) continue;
    [mieux, dMin] = [{ traverse: b, bout }, ecart];
  }
  return mieux;
}

/**
 * La traverse `b` poursuit-elle `a` au-delà de son extrémité, dans le même sens et de la même
 * façon, montante ou descendante ?
 *
 * ⚠ La direction ne suffit pas : les deux traverses d'un toit presque plat se suivent elles
 * aussi, mais au faîtage l'une monte et l'autre descend.
 */
export function seSuivent(a: Member, b: Member): boolean {
  const [u, v] = [sub(a.end, a.start), sub(b.end, b.start)];
  const pente = (z: number): number => (Math.abs(z) < 1e-6 ? 0 : z);
  return u.x * v.x + u.y * v.y > 0 && pente(u.z) * pente(v.z) >= 0;
}

const milieu = (m: Member): Vec3 => ({ x: (m.start.x + m.end.x) / 2, y: (m.start.y + m.end.y) / 2, z: (m.start.z + m.end.z) / 2 });

/** La main a-t-elle scié cette barre à cet about ? Rien ne s'y boulonne plus. */
export const aboutScie = (p: ProjectParams, id: string, bout: 'start' | 'end'): boolean =>
  p.retouches3d.barres[id]?.[bout === 'start' ? 'coupeDebut' : 'coupeFin']?.franche === true;

/** Épaisseur d'une platine : celle que la main lui a donnée, sinon celle du projet. */
export const epaisseurDeTole = (p: ProjectParams, id: string, parDefaut: number): number => p.retouches3d.toles[id]?.epaisseur ?? parDefaut;

/** Le point `q`, vu depuis `o`, le long de `axe` (mm). */
export const lelongDe = (q: Vec3, o: Vec3, axe: Vec3): number => dot(sub(q, o), axe);
