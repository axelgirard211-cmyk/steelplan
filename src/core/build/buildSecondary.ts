import { createRound, getProfile } from '../catalog/index';
import type { Member } from '../geometry/member';
import { add, cross, distance, normalize, scale, sub, v3, EX, type Vec3 } from '../math/vec3';
import { longueurDEchantignolle } from '../model/attacheDePanne';
import { frameStations } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { barre } from './secondaire/commun';
import { buildGablePosts, buildRails } from './secondaire/facades';
import { buildOuvertures } from './secondaire/ouvertures';
import { corniereSousPanne, passageDesLiernes, purlinLines, purlinSpacing, saillieDeLierne, type PurlinAxis } from './secondaire/pannes';

/*
 * ⚠ Les lisses et les potelets vivent dans `secondaire/facades`, les lignes de
 * pannes dans `secondaire/pannes`, et leurs fonctions publiques sont RÉEXPORTÉES
 * ici : le point d'entrée de l'ossature secondaire reste unique, quel que soit
 * le découpage interne.
 */
export { gablePostStations } from './secondaire/facades';
export { railLevels } from './secondaire/niveaux';
export { purlinSpacing, purlinStations, saillieDeLierne } from './secondaire/pannes';

/**
 * Ossature secondaire : pannes et liernes, lisses de bardage, potelets.
 *
 * Deux principes tenus partout ici :
 *  - une pièce PAR TRAVÉE. Pannes et lisses sont débitées travée par travée,
 *    c'est leur longueur réelle de commande ; les modéliser d'un seul tenant
 *    sur toute la longueur du bâtiment donnerait des cotes de débit fausses ;
 *  - les pièces sont EMPILÉES, pas confondues avec la ligne de toiture : une
 *    panne repose sur le dessus de la traverse, une lisse est plaquée sur la
 *    face extérieure du poteau. Les décalages sont calculés depuis les hauteurs
 *    de section réelles, pour que la 3D montre le montage et non un schéma.
 */

export interface SecondaryResult {
  readonly members: Member[];
  /** Entraxes réellement obtenus (mm), à coter sur les plans. */
  readonly purlinSpacing: number;
  readonly railSpacing: number;
}

export function buildSecondary(p: ProjectParams): SecondaryResult {
  const members: Member[] = [];
  const s = p.secondary;

  const pannes = s.purlins.enabled ? buildPurlins(p, members) : 0;
  const lisses = buildRails(p, members);
  if (s.gablePosts.enabled) buildGablePosts(p, members);
  /*
   * ⚠ APRÈS les lisses, jamais avant : le chevêtre borde le vide que les lisses
   * viennent de laisser. `buildRails` a déjà retiré les tronçons traversant les
   * ouvertures ; on pose ici ce qui reprend leurs abouts.
   */
  buildOuvertures(p, members);

  return { members, purlinSpacing: pannes, railSpacing: lisses };
}

/* ------------------------------------------------------------------ */
/* Pannes et liernes                                                   */
/* ------------------------------------------------------------------ */

function buildPurlins(p: ProjectParams, out: Member[]): number {
  const g = p.grid;
  const pu = p.secondary.purlins;
  const stations = frameStations(g);
  const lignes = purlinLines(p);

  let n = 0;
  for (const [cote, axes] of lignes) {
    for (const axe of axes) {
      // Au faîtage les deux versants proposent la même panne : on ne la pose
      // qu'une fois, du côté gauche.
      if (cote === 'droite' && axe.faitiere) continue;
      n += 1;
      for (let t = 0; t < stations.length - 1; t++) {
        out.push(
          barre(
            `PA-${cote[0]}${n}-${t}`,
            'panne',
            pu.profile,
            pu.grade,
            v3(stations[t] as number, axe.y, axe.z),
            v3(stations[t + 1] as number, axe.y, axe.z),
            axe.up,
            `panne ${n} — travée ${t + 1}`,
          ),
        );
      }
    }
  }

  if (pu.sagBars.enabled) buildSagBars(p, out, lignes);
  if (p.connections.purlinCleat.enabled) buildCleats(p, out, lignes);
  return purlinSpacing(p);
}

/**
 * Liernes : ronds tendus entre pannes voisines, qui bloquent le déversement des
 * pannes sous le poids de la couverture.
 *
 * ⚠ Une lierne relie DEUX PANNES VOISINES, elle ne traverse pas le versant d'un
 * bout à l'autre : sa longueur est l'entraxe réel des pannes suivant le rampant.
 * Elle reste dans le plan du versant — même abscisse aux deux abouts — parce
 * qu'elle est perpendiculaire aux pannes qu'elle entretoise.
 *
 * Le nombre de FILES répartit les liernes dans la travée : une file à mi-travée,
 * deux files aux tiers.
 */
function buildSagBars(
  p: ProjectParams,
  out: Member[],
  lignes: Map<'gauche' | 'droite', PurlinAxis[]>,
): void {
  const sb = p.secondary.purlins.sagBars;
  const stations = frameStations(p.grid);
  const profil = createRound(sb.diameter);
  const panne = getProfile(p.secondary.purlins.profile);
  /*
   * ⚠ La lierne TRAVERSE l'âme de chaque panne et s'y bloque par deux écrous :
   * elle dépasse donc de chaque âme de quoi loger écrou, rondelle et deux filets
   * — 2,5 diamètres. Coupée d'axe à axe, elle s'arrêtait au milieu de l'âme,
   * sans un millimètre de filetage pour serrer.
   */
  const saillie = saillieDeLierne(sb.diameter);
  const { yAme, z: zPassage } = passageDesLiernes(panne);

  const rangs = [...lignes].flatMap(([cote, axes]) =>
    axes.slice(1).map((b, k) => {
      const a = axes[k] as PurlinAxis;
      /*
       * Deux liernes voisines passent dans des trous DIFFÉRENTS de la panne qui
       * les sépare, l'un au-dessus de l'axe, l'autre au-dessous : dans un même
       * trou, leurs écrous se rencontreraient.
       */
      // Alternance inversée sur le versant droit : à la faîtière, les liernes
      // des deux versants arrivent dans les deux trous, pas dans le même.
      const z = ((k % 2 === 0) === (cote === 'gauche') ? 1 : -1) * zPassage;
      // ⚠ Dans le repère de CHAQUE panne : la faîtière est d'aplomb quand sa voisine penche.
      // Visée depuis la voisine, la lierne la traversait à 36 mm de l'axe au lieu de 40.
      const passage = (axe: PurlinAxis): Vec3 => add(v3(0, axe.y, axe.z), add(scale(cross(axe.up, EX), yAme), scale(axe.up, z)));
      const [pa, pb] = [passage(a), passage(b)];
      return { cote, k, a, b, pa, pb, portee: distance(pa, pb), entraxe: Math.hypot(b.y - a.y, b.z - a.z) };
    }),
  );

  for (const rang of rangs) {
    const { cote, k, a, b, pa, pb } = rang;
    /*
     * ⚠ Sous un faîtage symétrique, l'une arrive au-dessus de l'axe de la faîtière et l'autre
     * au-dessous : 6 mm les séparent à 10 %. Une seule longueur, la plus grande : le surplus
     * est du filetage, et le chantier n'a pas à distinguer deux ronds presque pareils. Il sort
     * du côté de la panne voisine, le long du versant ; en rive, il irait vers le bardage.
     */
    const jumelle = b.faitiere && k > 0 ? rangs.find((r) => r !== rang && r.b.faitiere && Math.abs(r.entraxe - rang.entraxe) < 0.5) : undefined;
    const surplus = Math.max(0, (jumelle?.portee ?? 0) - rang.portee);
    const u = normalize(sub(pb, pa));
    for (let t = 0; t < stations.length - 1; t++) {
      const x0 = stations[t] as number;
      const travee = (stations[t + 1] as number) - x0;
      for (let f = 1; f <= sb.rows; f++) {
        const x = x0 + (travee * f) / (sb.rows + 1);
        const debut = add(v3(x, pa.y, pa.z), scale(u, -saillie - surplus));
        const fin = add(v3(x, pb.y, pb.z), scale(u, saillie));
        out.push(
          barre(
            `LN-${cote[0]}${k}-${t}-${f}`,
            'lierne',
            profil.id,
            p.secondary.purlins.grade,
            debut,
            fin,
            a.up,
            `lierne entre pannes ${k + 1} et ${k + 2} — versant ${cote}, travée ${t + 1}`,
          ),
        );
      }
    }
  }
}

/**
 * Cornières d'attache (échantignolles) : à chaque croisement panne / traverse, un
 * tronçon de cornière assure la reprise. C'est une pièce à débiter, à repérer et
 * à peser comme les autres — la réduire à ses perçages ferait disparaître de la
 * nomenclature quelques centaines de pièces bien réelles.
 *
 * La cornière est posée le long de la panne, en « Γ » : son aile COUCHÉE en haut,
 * sous la semelle inférieure de la panne qui s'y boulonne ; son aile DRESSÉE
 * descend jusqu'à la traverse, sur laquelle elle est soudée en atelier.
 *
 * ⚠⚠ Elle était posée l'aile couchée EN BAS, centrée comme si son centre de
 * gravité était au milieu de sa hauteur : la cornière flottait 17 mm au-dessus de
 * la traverse, pénétrait la panne de 23 mm, et le boulon traversait 58 mm de vide
 * entre la semelle de la panne et l'aile percée. Chaque trou était « dans le
 * métal » ; c'est l'empilage qui était faux.
 */
function buildCleats(
  p: ProjectParams,
  out: Member[],
  lignes: Map<'gauche' | 'droite', PurlinAxis[]>,
): void {
  const cleat = p.connections.purlinCleat;
  const longueur = longueurDEchantignolle(p);
  const stations = frameStations(p.grid);

  for (const [cote, axes] of lignes) {
    for (const [k, axe] of axes.entries()) {
      if (cote === 'droite' && axe.faitiere) continue;
      const n = axe.up;
      const { centre: place, sens } = corniereSousPanne(p, cote, n);
      const centre = add(v3(0, axe.y, axe.z), place);
      for (const [t, x] of stations.entries()) {
        out.push(
          barre(
            `AT-${cote[0]}${k}-${t}`,
            'attache',
            cleat.profile,
            p.secondary.purlins.grade,
            v3(x - (sens * longueur) / 2, centre.y, centre.z),
            v3(x + (sens * longueur) / 2, centre.y, centre.z),
            scale(n, -1),
            `cornière d’attache — panne ${k + 1} du versant ${cote}, file ${t + 1}`,
          ),
        );
      }
    }
  }
}

