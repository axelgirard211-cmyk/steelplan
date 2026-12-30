import { getProfile } from '../../catalog/index';
import type { IProfile } from '../../catalog/types';
import { hole, type Hole } from '../../geometry/holes';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { auDessus, enDessous } from '../../math/arrondis';
import { auMillimetre } from '../../math/nombre';
import { add, dot, scale, v3, type Vec3 } from '../../math/vec3';
import { holeDiameter, minEdgeDistance, type BoltSpec } from '../../model/connections';
import { profilsDuPortique } from '../../model/frame';
import type { ProjectParams } from '../../model/project';
import { courseDeTete } from '../secondaire/coiffe';
import { deportDesPotelets } from '../secondaire/facades';
import { altitudeDe, dansLePignon, faceDuGousset, pignonAuDessus, sousFaces, type SousFace } from '../sousFaces';
import type { Haunch, Plate } from '../types';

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
 * l'épaisseur le contient ; sous un jarret, c'est à sa semelle.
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

type Plage = readonly [de: number, a: number];

const SOUS: Readonly<Record<SousFace['quoi'], string>> = {
  traverse: 'sous la traverse',
  jarret: 'sous le jarret',
  faitage: 'sous la platine de faîtage',
};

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
  const largeur = enDessous(a - de, 10);
  if (largeur < 2 * pince) return null;
  const xb = largeur / 2 - pince;
  return { centre: auMillimetre((de + a) / 2), largeur, trous: 2 * xb < 2.2 * d0 ? [0] : [-xb, xb] };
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
  haunches: readonly Haunch[],
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  if (!p.frame.enabled || p.truss.enabled) return;
  const bolt = p.connections.gusset.bolt;
  const d0 = holeDiameter(bolt);
  const pince = pinceDeTete(bolt);
  const t = p.connections.gusset.thickness;

  for (const po of members.filter((m) => m.role === 'potelet')) {
    const pr = getProfile(po.profileId);
    const f = memberFrame(po);
    // Couché à la main, il n'a plus de tête sous la traverse ; tourné sur lui-même, son gousset ne serait plus en travers d'elle.
    if (pr.shape !== 'I' || f.ax.z < 0.5) continue;
    const pignon = pignonAuDessus(po, members);
    if (!pignon || Math.abs(dot(f.ay, pignon.axe)) < D_EQUERRE) continue;
    const faces = sousFaces(pignon.traverses, haunches, plates, pignon.axe);
    const haut = add(po.start, scale(f.ax, fibreAbscissa(f, po.start, po.cutEnd, { y: 0, z: 0 })));

    /*
     * Côté de l'âme : de préférence à l'opposé du gousset de contreventement posé en
     * tête, s'il y en a un, pour ne pas serrer les écrous de l'un au-dessus de l'autre.
     */
    const cv = plates.find(
      (pl) => pl.kind === 'gousset-cv' && pl.porteur === po.id && pl.origin.z > (po.start.z + haut.z) / 2,
    );
    const prefere = cv ? -(Math.sign(dot(cv.v, f.ay)) || 1) : 1;

    for (const cote of [prefere, -prefere]) {
      const decalage = cote * (pr.tw / 2 + t / 2);
      const axe = add(haut, scale(f.ay, decalage));
      const plan = dansLePignon(axe, pignon.axe);
      const coiffe = coiffeDuGousset(faces, plan, t);
      const place = coiffe && gousset(pr, enTravers(coiffe, plan, dansLePignon(f.az, pignon.axe)), bolt);
      if (!coiffe || !place) continue;

      const { centre, largeur } = place;
      const zSous = altitudeDe(coiffe, plan.y);
      const zB = haut.z - rangDeTete(p);
      const hauteur = auDessus(zSous - zB + courseDeTete(p) + d0 / 2 + pince, 10);
      const id = `${po.id}-GT`;

      const sBoulons = (zB - po.start.z) / f.ax.z;
      ajouter(
        po.id,
        place.trous.map((x) => hole(sBoulons, { y: 0, z: centre + x }, bolt, 'y', 'ame', id)),
      );
      plates.push({
        id,
        kind: 'gousset-tete',
        grade: coiffe.traverse.grade,
        thickness: t,
        outline: [
          { y: -largeur / 2, z: 0 },
          { y: largeur / 2, z: 0 },
          { y: largeur / 2, z: hauteur },
          { y: -largeur / 2, z: hauteur },
        ],
        holes: place.trous.map((x) => ({
          // Au millimètre : l'oblong reprend le reste.
          at: { y: x, z: auMillimetre(zSous - zB) },
          d: d0,
          oblong: { longueur: d0 + 2 * courseDeTete(p), sens: 'z' as const },
        })),
        pairedWith: null,
        porteur: coiffe.traverse.id,
        origin: { ...add(axe, scale(f.az, centre)), z: zSous },
        u: f.az,
        v: v3(0, 0, -1),
        mark: '',
        position: `gousset de tête de potelet, soudé ${SOUS[coiffe.quoi]} — oblongs ±${courseDeTete(p)} mm — ${po.position}`,
      });
      break;
    }
  }
}

/** Cosinus au-dessus duquel un gousset est encore en travers de la traverse. */
const D_EQUERRE = 0.95;
/** Au-delà, ce qui passe au-dessus de la tête ne la coiffe plus (mm). */
const HAUTEUR_MAXI = 200;

/**
 * La face sous laquelle se soude un gousset d'épaisseur `t` centré sur `plan`, à l'altitude de la
 * tête du potelet, dans le repère du pignon.
 */
function coiffeDuGousset(faces: readonly SousFace[], plan: Vec3, t: number): SousFace | null {
  const f = faceDuGousset(faces, plan.y, t);
  if (!f) return null;
  const jeu = altitudeDe(f, plan.y) - plan.z;
  return jeu < 0 || jeu > HAUTEUR_MAXI ? null : f;
}

/** Où court une face en travers du pignon, depuis l'axe du potelet et dans le sens de son âme (mm). */
function enTravers(f: SousFace, plan: Vec3, ame: Vec3): Plage {
  const milieu = (f.de.x - plan.x) * ame.x;
  return [milieu - f.largeur / 2, milieu + f.largeur / 2];
}
