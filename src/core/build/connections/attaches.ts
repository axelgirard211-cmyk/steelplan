import { getProfile } from '../../catalog/index';
import { EN_ATTENTE, hole, type Hole } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { add, dot, scale, sub, type Vec3 } from '../../math/vec3';
import { attacheDePanne } from '../../model/attacheDePanne';
import type { ProjectParams } from '../../model/project';
import { distanceAuSegment, longueurAxe, pointSurLAxe } from './geom';

/**
 * ATTACHES DE PANNES ET DE LISSES.
 *
 * Ce module ne pose que les PERÇAGES. L'échantignolle elle-même est une vraie
 * pièce à débiter et à repérer — elle est construite avec l'ossature secondaire
 * et apparaît à la nomenclature comme n'importe quelle autre barre.
 */

/**
 * Échantignolles : chaque panne est fixée sur la pièce porteuse par deux boulons, à chaque
 * croisement. Sa semelle inférieure est donc percée au droit de chaque portique, là où
 * `attacheDePanne` place les boulons ; la cornière l'est en face.
 */
export function attachesDePannes(
  p: ProjectParams,
  members: readonly Member[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  if (!p.secondary.purlins.enabled) return;
  const { purlinCleat, secondaryBolt: bolt } = p.connections;
  const corniere = purlinCleat.enabled ? getProfile(purlinCleat.profile) : undefined;
  const attaches = members.filter((m) => m.role === 'attache');

  for (const pa of members.filter((m) => m.role === 'panne')) {
    const { z, ys, rangs } = attacheDePanne(getProfile(pa.profileId), corniere, bolt);
    const l = longueurAxe(pa);
    if (ys.length === 0 || l < 4 * Math.max(...rangs)) continue; // sans semelle où percer, ou trop courte pour l'être aux deux bouts

    const fPanne = memberFrame(pa);

    // Une panne débitée par travée repose sur un appui à chacun de ses abouts.
    for (const s of rangs.flatMap((r) => [r, l - r])) {
      // ⚠ Le boulon n'est pas sur l'axe de la panne mais dans sa SEMELLE
      // INFÉRIEURE : c'est depuis ce point-là qu'il faut chercher la cornière,
      // sinon on la cherche à 120 mm de sa position réelle et on ne la trouve pas.
      const point = add(
        pointSurLAxe(pa, s),
        scale(fPanne.az, z),
      );
      // Tolérance déduite de l'empilage réel des pièces, pas choisie au hasard.
      const portee = -z + getProfile(purlinCleat.profile).h + 20;
      const cleat = laPlusProche(attaches, point, portee);
      const provenance = cleat ? cleat.id : 'échantignole';

      const trousPanne: Hole[] = [];
      const trousCleat: Hole[] = [];
      for (const y of ys) {
        trousPanne.push(
          hole(s, { y, z }, bolt, 'z', 'semelle-inf', provenance),
        );
        if (cleat) {
          const profilCleat = getProfile(cleat.profileId);
          if (profilCleat.shape !== 'L') continue;
          /*
           * ⚠ Le trou de la cornière est la PROJECTION du point du boulon dans
           * le repère de la cornière, et non une copie de la cote de la panne :
           * les deux repères ne sont pas orientés pareil — celui de la cornière
           * est retourné —, et recopier `y` posait le trou en miroir.
           */
          const boulon = add(
            add(pointSurLAxe(pa, s), scale(fPanne.ay, y)),
            scale(fPanne.az, z),
          );
          const fCleat = memberFrame(cleat);
          const d = sub(boulon, cleat.start);
          trousCleat.push(
            hole(
              dot(d, fCleat.ax),
              // Le boulon traverse l'aile couchée de la cornière, en son milieu.
              { y: dot(d, fCleat.ay), z: -profilCleat.cz + profilCleat.t / 2 },
              bolt,
              'z',
              'aile',
              pa.id,
            ),
          );
        }
      }
      ajouter(pa.id, trousPanne);
      if (cleat && trousCleat.length > 0) ajouter(cleat.id, trousCleat);
    }
  }
}

/**
 * Échantignolles PERCÉES À L'IDENTIQUE : chaque trou reçoit son symétrique par
 * rapport au milieu de la cornière, en attente s'il ne sert pas.
 *
 * ⚠ Sans cela, l'échantignolle de pignon — une seule panne, deux trous — n'était
 * pas celle des files courantes — deux pannes, quatre trous. Trois repères de
 * cornière, et surtout six variantes de chaque traverse, de chaque poteau et
 * de chaque console : un atelier ne fabrique pas ainsi, il perce toutes les
 * échantignolles pareil et laisse au pignon deux trous sans boulon.
 */
export function percerEnSymetrie(
  members: readonly Member[],
  trous: Map<string, Hole[]>,
): void {
  for (const at of members.filter((m) => m.role === 'attache')) {
    const l = trous.get(at.id);
    if (!l || l.length === 0) continue;
    const longueur = longueurAxe(at);
    const manquants = l
      .filter(
        (h) =>
          !l.some(
            (k) => Math.abs(k.s - (longueur - h.s)) < 0.5 && Math.abs(k.at.y - h.at.y) < 0.5,
          ),
      )
      .map((h) => ({ ...h, s: longueur - h.s, from: EN_ATTENTE }));
    l.push(...manquants);
  }
}

/**
 * La cornière la plus proche d'un point, à moins de `portee`.
 *
 * ⚠ La plus proche, pas la première : près de l'égout, la panne de rive et celle
 * du poteau peuvent n'être qu'à vingt centimètres l'une de l'autre, et la
 * première trouvée recevait alors les trous de sa voisine.
 */
function laPlusProche(attaches: readonly Member[], point: Vec3, portee: number): Member | undefined {
  let mieux: Member | undefined;
  let dMin = portee;
  for (const c of attaches) {
    // Loin en travers d'un seul axe suffit à l'écarter : le cas de presque toutes.
    const borne = dMin + longueurAxe(c);
    if (Math.abs(c.start.x - point.x) > borne || Math.abs(c.start.y - point.y) > borne) continue;
    const d = distanceAuSegment(point, c);
    if (d < dMin) [mieux, dMin] = [c, d];
  }
  return mieux;
}
