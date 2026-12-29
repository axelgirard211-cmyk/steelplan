import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { hole, type Hole } from '../../geometry/holes';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { add, cross, dot, normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { holeDiameter, minEdgeDistance, type BoltSpec } from '../../model/connections';
import { profilsDuPortique } from '../../model/frame';
import type { ProjectParams } from '../../model/project';
import { courseDeTete, deportDesPotelets } from '../secondaire/facades';
import type { Plate } from '../types';

/**
 * ATTACHE DE TÊTE DE POTELET — un gousset soudé sous ce qui coiffe le potelet,
 * boulonné sur son âme au travers de trous OBLONGS verticaux.
 *
 * ⚠ La tête des potelets ne tenait à rien : rien ne ramenait à la toiture le vent
 * que le pignon leur donne, alors que le calcul les suppose appuyés en tête.
 *
 * Le potelet transmet le vent, horizontal ; il ne doit pas porter la traverse,
 * qui fléchit. Les oblongs sont percés dans le gousset, dans le sens de cette
 * flèche : le boulon y coulisse de ±25 mm, et le potelet, arrêté 30 mm sous la
 * traverse, ne la rencontre pas.
 *
 * Sous le faîtage, la traverse n'existe plus — ses deux tronçons s'arrêtent sur
 * leurs platines. Le gousset se soude alors sous la platine de faîtage dont
 * l'épaisseur le contient.
 */

/** Distance du rang de boulons de tête sous le haut du potelet (mm). */
export function rangDeTete(p: ProjectParams): number {
  const d0 = holeDiameter(p.connections.gusset.bolt);
  return Math.ceil((1.5 * d0 + 5) / 5) * 5;
}

/**
 * Hauteur réservée sous la tête du potelet : le rang de boulons, leur écrou,
 * un jeu. Les attaches de contreventement posées sur le potelet restent dessous.
 */
export function reserveDeTete(p: ProjectParams): number {
  /*
   * ⚠ Tout le gousset de tête, pas seulement son rang de boulons : ses oblongs
   * descendent de la course sous le rang, et leur pince au-delà. Un gousset de
   * contreventement posé juste sous le rang entrait dans le gousset de tête dès
   * que les deux mailles d'un pignon se rejoignaient sur un seul potelet.
   */
  const bolt = p.connections.gusset.bolt;
  return rangDeTete(p) + courseDeTete(p) + holeDiameter(bolt) / 2 + pinceDeTete(bolt) + 10;
}

/** Ce qui coiffe le potelet, côté gousset. */
interface Coiffe {
  readonly porteur: Member;
  /** Altitude de la face inférieure qui reçoit le gousset. */
  readonly zSous: number;
  /** Où court cette face en travers du pignon, depuis l'axe du potelet (mm). */
  readonly face: Plage;
  readonly libelle: string;
}

type Plage = readonly [de: number, a: number];

/**
 * Le gousset de tête en travers du pignon, depuis l'axe du potelet (mm) : sur le plat de son âme
 * ET sous la face qui le coiffe, à 5 mm de leurs bords. `null` quand il n'y a pas même la place
 * d'un boulon.
 *
 * ⚠ Un potelet déporté pour tenir ses lisses n'est plus centré sous la traverse : un gousset
 * centré sur lui en sortait d'autant, et son cordon avec.
 */
function gousset(profil: IProfile, face: Plage, bolt: BoltSpec): { readonly centre: number; readonly largeur: number; readonly trous: readonly number[] } | null {
  const d0 = holeDiameter(bolt);
  const pince = pinceDeTete(bolt);
  const plat = profil.h / 2 - profil.tf - profil.r - 5;
  const [de, a] = [Math.max(-plat, face[0] + 5), Math.min(plat, face[1] - 5)];
  const largeur = Math.floor((a - de) / 10) * 10;
  if (largeur < 2 * pince) return null;
  const xb = largeur / 2 - pince;
  return { centre: Math.round((de + a) / 2), largeur, trous: 2 * xb < 2.2 * d0 ? [0] : [-xb, xb] };
}

const pinceDeTete = (bolt: BoltSpec): number => Math.max(1.5 * holeDiameter(bolt), minEdgeDistance(bolt));

/** La tête d'un potelet de ce profil a-t-elle la place de se boulonner sous la traverse du pignon ? */
export function teteBoulonnable(p: ProjectParams, profil: string): boolean {
  const pr = getProfile(profil);
  if (!p.frame.enabled || p.truss.enabled || pr.shape !== 'I') return true;
  const deport = deportDesPotelets({ ...p, secondary: { ...p.secondary, gablePosts: { ...p.secondary.gablePosts, profile: profil } } });
  const demi = getProfile(profilsDuPortique(p, true).traverse).b / 2;
  return gousset(pr, [deport - demi, deport + demi], p.connections.gusset.bolt) !== null;
}

export function tetesDePotelets(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  if (!p.frame.enabled || p.truss.enabled) return;
  const bolt = p.connections.gusset.bolt;
  const d0 = holeDiameter(bolt);
  const pince = pinceDeTete(bolt);
  const t = p.connections.gusset.thickness;
  const traverses = members.filter((m) => m.role === 'traverse');

  for (const po of members.filter((m) => m.role === 'potelet')) {
    const pr = getProfile(po.profileId);
    const f = memberFrame(po);
    // Couché à la main, il n'a plus de tête sous la traverse.
    if (pr.shape !== 'I' || f.ax.z < 0.5) continue;
    const haut = add(po.start, scale(f.ax, fibreAbscissa(f, po.start, po.cutEnd, { y: 0, z: 0 })));

    /*
     * Côté de l'âme : à l'opposé du gousset de contreventement posé en tête, s'il
     * y en a un — les écrous de l'un viendraient sur l'autre.
     */
    const cv = plates.find(
      (pl) => pl.kind === 'gousset-cv' && pl.porteur === po.id && pl.origin.z > (po.start.z + haut.z) / 2,
    );
    const cotes = cv ? [-(Math.sign(dot(cv.v, f.ay)) || 1)] : [1, -1];

    for (const cote of cotes) {
      const decalage = cote * (pr.tw / 2 + t / 2);
      const plan = add(haut, scale(f.ay, decalage));
      const coiffe = coiffeSousLaquelle(plates, traverses, plan, f.ay, f.az, t, haut.z);
      const place = coiffe && gousset(pr, coiffe.face, bolt);
      if (!coiffe || !place) continue;

      const { centre, largeur } = place;
      const zB = haut.z - rangDeTete(p);
      const hauteur = Math.ceil((coiffe.zSous - zB + courseDeTete(p) + d0 / 2 + pince) / 10) * 10;
      const id = `${po.id}-GT`;

      const sBoulons = (zB - po.start.z) / f.ax.z;
      ajouter(
        po.id,
        place.trous.map((x) => hole(sBoulons, { y: 0, z: centre + x }, bolt, 'y', 'ame', id)),
      );
      plates.push({
        id,
        kind: 'gousset-tete',
        grade: coiffe.porteur.grade,
        thickness: t,
        outline: [
          { y: -largeur / 2, z: 0 },
          { y: largeur / 2, z: 0 },
          { y: largeur / 2, z: hauteur },
          { y: -largeur / 2, z: hauteur },
        ],
        holes: place.trous.map((x) => ({
          // Au millimètre : l'oblong reprend le reste.
          at: { y: x, z: Math.round(coiffe.zSous - zB) },
          d: d0,
          oblong: { longueur: d0 + 2 * courseDeTete(p), sens: 'z' as const },
        })),
        pairedWith: null,
        porteur: coiffe.porteur.id,
        origin: v3(plan.x + f.az.x * centre, plan.y, coiffe.zSous),
        u: f.az,
        v: v3(0, 0, -1),
        mark: '',
        position: `gousset de tête de potelet, soudé ${coiffe.libelle} — oblongs ±${courseDeTete(p)} mm — ${po.position}`,
      });
      break;
    }
  }
}

/** Au-delà, une traverse n'est plus celle du pignon (mm) : la demi-semelle du plus large des poteaux. */
const DEPORT_MAXI = 160;

/**
 * La face inférieure qui coiffe le gousset : d'abord une platine de faîtage dont
 * l'épaisseur contient celle du gousset, sinon la semelle inférieure de la
 * traverse du pignon, là où son métal existe.
 */
function coiffeSousLaquelle(
  plates: readonly Plate[],
  traverses: readonly Member[],
  plan: Vec3,
  normale: Vec3,
  largeurAxe: Vec3,
  t: number,
  zHaut: number,
): Coiffe | null {
  const parId = new Map(traverses.map((m) => [m.id, m]));
  for (const pl of plates) {
    if (pl.kind !== 'platine-about' || !pl.porteur) continue;
    const n = normalize(cross(pl.u, pl.v));
    if (Math.abs(dot(n, normale)) < 0.999) continue;
    const ecart = Math.abs(dot(sub(pl.origin, plan), normale));
    if (ecart + t / 2 > pl.thickness / 2 + 0.5) continue;
    const coins = pl.outline.map((q) => add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z))));
    const zSous = Math.min(...coins.map((c) => c.z));
    const xs = coins.map((c) => dot(sub(c, plan), largeurAxe));
    const porteur = parId.get(pl.porteur);
    if (!porteur || zSous < zHaut || zSous > zHaut + 200 || Math.min(...xs) > 0 || Math.max(...xs) < 0) continue;
    return {
      porteur,
      zSous,
      face: [Math.min(...xs), Math.max(...xs)],
      libelle: 'sous la platine de faîtage',
    };
  }
  for (const tr of traverses) {
    const f = memberFrame(tr);
    // Dans le plan vertical de la traverse — celui du pignon, ou d'un pignon que la main a
    // tourné —, dont le potelet peut s'écarter pour tenir ses lisses.
    const aPlat = Math.hypot(f.ax.x, f.ax.y);
    if (aPlat < 1e-6) continue;
    const d = sub(plan, tr.start);
    if (Math.abs(d.x * f.ax.y - d.y * f.ax.x) / aPlat > DEPORT_MAXI) continue;
    const s = (d.x * f.ax.x + d.y * f.ax.y) / (aPlat * aPlat);
    const axe = { y: 0, z: 0 };
    const s0 = fibreAbscissa(f, tr.start, tr.cutStart, axe);
    const s1 = fibreAbscissa(f, tr.start, tr.cutEnd, axe);
    if (s < Math.min(s0, s1) + 10 + t || s > Math.max(s0, s1) - 10 - t) continue;
    const pr = getProfile(tr.profileId);
    const haut = f.az.z >= 0 ? f.az : scale(f.az, -1);
    const q = sub(add(tr.start, scale(f.ax, s)), scale(haut, pr.h / 2));
    const zSous = q.z - (haut.y * (plan.y - q.y) + haut.x * (plan.x - q.x)) / haut.z;
    if (zSous < zHaut || zSous > zHaut + 200) continue;
    const ecart = (f.ax.x * s - d.x) * largeurAxe.x + (f.ax.y * s - d.y) * largeurAxe.y;
    return { porteur: tr, zSous, face: [ecart - pr.b / 2, ecart + pr.b / 2], libelle: 'sous la traverse' };
  }
  return null;
}
