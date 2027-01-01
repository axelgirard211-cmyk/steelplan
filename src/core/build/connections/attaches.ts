import { getProfile } from '../../catalog/index';
import { EN_ATTENTE, hole, type Hole } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { add, distance, dot, scale, sub, type Vec3 } from '../../math/vec3';
import { attacheDePanne } from '../../model/attacheDePanne';
import type { ProjectParams } from '../../model/project';
import { estAjoutee } from '../../model/retouches3d';
import { distanceAuSegment, longueurAxe, pointSurLAxe } from './geom';
import { aboutScie } from './liaisons';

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
    const { z, ys, rangs, duTalon } = attacheDePanne(getProfile(pa.profileId), corniere, bolt);
    if (ys.length === 0) continue; // sans semelle où percer
    // D'un about à l'autre, ou d'un about à un appui franchi : de quoi ne pas mêler leurs boulons.
    const auMoins = 2 * (Math.min(...rangs) + Math.max(...rangs));
    const l = longueurAxe(pa);
    if (l < auMoins) continue;

    const fPanne = memberFrame(pa);

    // Une panne débitée par travée repose sur un appui à chacun de ses abouts. Jointe à sa
    // voisine, elle passe d'un trait sur l'appui du milieu, et garde les boulons qu'elles y avaient.
    // Tolérance déduite de l'empilage réel des pièces, pas choisie au hasard.
    const dessous = -z + getProfile(purlinCleat.profile).h + 20;
    // ⚠ Le boulon n'est pas sur l'axe de la panne mais dans sa SEMELLE
    // INFÉRIEURE : c'est depuis ce point-là qu'il faut chercher la cornière,
    // sinon on la cherche à 120 mm de sa position réelle et on ne la trouve pas.
    const semelle = (s: number, y = 0): Vec3 => add(pointSurLAxe(pa, s), add(scale(fPanne.ay, y), scale(fPanne.az, z)));
    const milieu = ((ys[0] as number) + (ys.at(-1) as number)) / 2;
    /** Celle qui la reçoit en `s`, sur un appui dont le milieu est en `au`. */
    const cornierePour = (s: number, au: number): Member | undefined => laPlusProche(attaches, semelle(s), dessous, semelle(au, milieu), duTalon);

    // ⚠ Une seule par appui : deux files à vingt centimètres l'une de l'autre l'ont toutes deux dessous.
    const passages = attaches
      .map((c) => ({ c, s: dot(sub(scale(add(c.start, c.end), 0.5), pa.start), fPanne.ax) }))
      .filter(({ c, s }) => s > auMoins && s < l - auMoins && cornierePour(s, s) === c)
      .flatMap(({ s }) => rangs.flatMap((r) => [{ s: s - r, au: s }, { s: s + r, au: s }]));
    const debut = aboutScie(p, pa.id, 'start') ? [] : rangs.map((r) => ({ s: r, au: 0 }));
    const fin = aboutScie(p, pa.id, 'end') ? [] : rangs.map((r) => ({ s: l - r, au: l }));
    for (const { s, au } of [...debut, ...passages, ...fin]) {
      const cleat = cornierePour(s, au);
      // Sans une cornière dessous alors que les autres pannes en ont, la panne a été
      // emmenée ailleurs : elle reste percée, mais aucun boulon ne la tient.
      const provenance = cleat ? cleat.id : attaches.length > 0 ? EN_ATTENTE : 'échantignole';
      // Une panne ajoutée n'est percée que là où elle pose : coupée en deux à la main,
      // ses moitiés n'ont rien à boulonner à l'endroit de la coupe.
      if (!cleat && attaches.length > 0 && estAjoutee(pa.id)) continue;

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
          const fCleat = memberFrame(cleat);
          const d = sub(semelle(s, y), cleat.start);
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
 * De celles qui passent à moins de `portee` d'un point, la cornière dont le perçage tombe le plus
 * près d'`attendu`, le milieu des boulons de la panne sur cet appui.
 *
 * ⚠ La plus proche, pas la première : près de l'égout, la panne de rive et celle
 * du poteau peuvent n'être qu'à vingt centimètres l'une de l'autre, et la
 * première trouvée recevait alors les trous de sa voisine.
 *
 * ⚠ Et la plus proche de l'endroit où la panne l'ATTEND, non de sa semelle : recopiée treize
 * millimètres plus haut, une panne montait son échantignolle entre l'original et la sienne, qui
 * se boulonnait alors à celle de la copie.
 */
function laPlusProche(attaches: readonly Member[], point: Vec3, portee: number, attendu: Vec3, duTalon: number): Member | undefined {
  let mieux: Member | undefined;
  let dMin = Infinity;
  for (const c of attaches) {
    // Loin en travers d'un seul axe suffit à l'écarter : le cas de presque toutes.
    const borne = portee + longueurAxe(c);
    if (Math.abs(c.start.x - point.x) > borne || Math.abs(c.start.y - point.y) > borne) continue;
    if (distanceAuSegment(point, c) >= portee) continue;
    const d = distance(attendu, siege(c, duTalon));
    if (d < dMin - A_EGALITE) [mieux, dMin] = [c, d];
  }
  return mieux;
}

/** Milieu des boulons que reçoit cette cornière, au dos de son aile couchée. */
function siege(c: Member, duTalon: number): Vec3 {
  const profil = getProfile(c.profileId);
  const f = memberFrame(c);
  const [y, z] = profil.shape === 'L' ? [duTalon - profil.cy, -profil.cz] : [0, -profil.h / 2];
  return add(scale(add(c.start, c.end), 0.5), add(scale(f.ay, y), scale(f.az, z)));
}

/** Deux distances plus proches que cela n'en font qu'une : le calcul ne les départage pas (mm). */
const A_EGALITE = 1e-3;
