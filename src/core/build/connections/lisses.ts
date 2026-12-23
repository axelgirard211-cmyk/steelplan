import { getProfile } from '../../catalog/index';
import { EN_ATTENTE, hole, type Hole } from '../../geometry/holes';
import { memberFrame, sectionPointAt, type Member, type MemberFrame } from '../../geometry/member';
import { dansSaParoi } from '../../geometry/parois';
import { add, dot, scale, sub, type Vec3 } from '../../math/vec3';
import { entraxeDesBoulons, holeDiameter, minEdgeDistance, rayonDeRondelle, type BoltSpec } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { ailesBoulonnees, type AileBoulonnee } from '../../model/trusquinage';
import { distanceAuSegment, longueurAxe } from './geom';
import { aboutScie } from './liaisons';

/**
 * ATTACHES DE LISSES — chaque lisse boulonnée sur ce qui la porte.
 *
 * ⚠ Les lisses n'avaient AUCUN perçage, et les poteaux aucun trou pour elles :
 * soixante-douze barres parties de l'atelier sans rien pour les fixer, que le
 * monteur aurait percées sur le chantier, à la main, en hauteur.
 *
 * La lisse est plaquée par l'aile tournée vers le bâtiment sur la face qui la
 * porte : semelle extérieure du poteau en long pan, semelle du potelet ou aile
 * de l'équerre d'angle au pignon. Les boulons traversent cette aile et la paroi
 * porteuse, à l'about de la lisse, autant qu'en loge la largeur d'appui.
 *
 * Comme pour les échantignolles, chaque trou est la PROJECTION d'un même point
 * de boulon dans le repère de chaque pièce : les deux perçages ne peuvent pas
 * diverger, quels que soient les repères.
 */
export function attachesDeLisses(
  p: ProjectParams,
  members: readonly Member[],
  ajouter: (memberId: string, h: Hole[]) => void,
): Map<string, string> {
  const porteurs = new Map<string, string>();
  const appuis = members.filter((m) => m.role === 'poteau' || m.role === 'potelet');
  const equerres = members.filter((m) => m.role === 'equerre');
  // Soudée sur son poteau, qu'une lisse s'y boulonne ou non : recopié seul, il part avec elle.
  for (const e of equerres) {
    const po = poteauDe(e, appuis);
    if (po) porteurs.set(e.id, po.id);
  }
  const bolt = p.connections.secondaryBolt;

  for (const li of members.filter((m) => m.role === 'lisse')) {
    const pr = getProfile(li.profileId);
    const ailes = ailesBoulonnees(pr, bolt);
    if (ailes.length === 0) continue;
    const f = memberFrame(li);
    const l = Math.hypot(li.end.x - li.start.x, li.end.y - li.start.y, li.end.z - li.start.z);
    // Aile de la lisse tournée vers l'appui : celle des deux qui en est la plus proche.
    const aileVers = (appui: Member): AileBoulonnee => {
      const eloignement = (a: AileBoulonnee): number => horizontale(sectionPointAt(f, li.start, 0, { y: 0, z: a.z }), appui.start);
      return [...ailes].sort((a, b) => eloignement(a) - eloignement(b))[0] as AileBoulonnee;
    };

    for (const { extremite, s0, sens } of abouts(p, li, f, l, pr.h, appuis)) {
      /*
       * L'appui à cet about : un poteau ou un potelet dont l'axe vertical est au
       * droit de l'about, et qui monte jusqu'à elle — ou, aux angles de pignon,
       * l'équerre qui y est posée. Sciée en deux à la main, c'est la moitié que
       * rencontrent les boulons.
       */
      const equerresAuDroit = equerres.filter((e) => Math.abs(e.start.z - extremite.z) < 400 && horizontale(e.start, extremite) < 260);
      const equerre = equerresAuDroit.find((e) => aileVers(e).ys.every((y) => auNiveauDe(e, sectionPointAt(f, extremite, 0, { y, z: 0 }), 0))) ?? equerresAuDroit[0];
      const auDroit = appuis.filter(
        (a) => Math.abs(dot(sub(a.start, extremite), f.ax)) < 1 && horizontale(a.start, extremite) < getProfile(a.profileId).h / 2 + pr.h + 1,
      );
      // Un poteau coupé en deux à la main : la moitié qui est en face, avant celle dont le bout n'est pas loin.
      const support = equerre ?? auDroit.find((a) => auNiveauDe(a, extremite, 0)) ?? auDroit.find((a) => auNiveauDe(a, extremite));
      if (!support) continue;
      const aile = aileVers(support);

      // Abscisses des boulons depuis l'about : sur l'équerre, dans le plat de son
      // aile ; sur un poteau ou un potelet, autant que la demi-largeur en loge.
      // Un I se boulonne des deux côtés de son âme : une seule abscisse suffit.
      const abscisses = positionsDesBoulons(f.ax, extremite, sens, support, bolt).slice(0, aile.ys.length > 1 ? 1 : 2);
      const trousLisse: Hole[] = [];
      const trousAppui: Hole[] = [];
      const fs = memberFrame(support);
      const paroi = pr.shape === 'I' ? (aile.z > 0 ? 'semelle-sup' : 'semelle-inf') : 'aile';
      for (const [a, y] of abscisses.flatMap((x) => aile.ys.map((q) => [x, q] as const))) {
        const s = s0 + sens * a;
        const point = sectionPointAt(f, li.start, s, { y, z: aile.z });
        trousLisse.push(hole(s, { y, z: aile.z }, bolt, 'z', paroi, support.id));
        const d = sub(point, support.start);
        // L'axe de perçage est la normale à la face de contact : l'axe z de la
        // lisse, qui est selon y ou z dans le repère de l'appui.
        const through: 'y' | 'z' = Math.abs(dot(f.az, fs.az)) > 0.9 ? 'z' : 'y';
        const at = dansSaParoi(getProfile(support.profileId), { at: { y: dot(d, fs.ay), z: dot(d, fs.az) }, through });
        // La semelle percée est celle du côté de la lisse : celle du dessous
        // quand la lisse s'attache sous l'axe — l'étiquette suivait la règle
        // « toujours dessus » et mentait pour un poteau sur deux.
        trousAppui.push(hole(dot(d, fs.ax), at, bolt, through, through === 'z' ? (at.z >= 0 ? 'semelle-sup' : 'semelle-inf') : 'aile', li.id));
      }
      ajouter(li.id, trousLisse);
      ajouter(support.id, trousAppui);
    }
  }
  return porteurs;
}

/**
 * Poteaux PERCÉS À L'IDENTIQUE pour les lisses : chaque trou de lisse reçoit son
 * symétrique de l'autre côté de l'axe du poteau, en attente s'il ne sert pas.
 *
 * ⚠ Un poteau d'angle ne reçoit de lisse que d'un côté. Percé au plus juste, il
 * prenait un repère à lui — et la file entière de poteaux se scindait en deux
 * repères pour deux trous. On les perce tous comme les poteaux courants.
 */
export function percerPoteauxEnSymetrie(members: readonly Member[], trous: Map<string, Hole[]>): void {
  const lisses = new Set(members.filter((m) => m.role === 'lisse').map((m) => m.id));
  for (const po of members.filter((m) => m.role === 'poteau')) {
    const l = trous.get(po.id);
    if (!l) continue;
    const manquants = l
      .filter((h) => lisses.has(h.from))
      .filter((h) => !l.some((k) => Math.abs(k.s - h.s) < 0.5 && Math.abs(k.at.y + h.at.y) < 0.5 && Math.abs(k.at.z - h.at.z) < 0.5))
      .map((h) => ({ ...h, at: { y: -h.at.y, z: h.at.z }, from: EN_ATTENTE }));
    l.push(...manquants);
  }
}

/** Un bout de lisse à boulonner : où il est, à quelle abscisse, et vers où va la lisse. */
interface About {
  readonly extremite: Vec3;
  readonly s0: number;
  readonly sens: 1 | -1;
}

/**
 * Les deux bouts d'une lisse. ⚠ Et, si la main l'a jointe à sa voisine, le poteau
 * du milieu : elle y passe d'un trait, et s'y boulonne des deux côtés de l'axe,
 * dans les trous qui y étaient déjà.
 */
function abouts(p: ProjectParams, li: Member, f: MemberFrame, l: number, h: number, appuis: readonly Member[]): About[] {
  const passages = appuis
    .map((a) => ({ a, s: dot(sub(a.start, li.start), f.ax) }))
    .filter(({ a, s }) => {
      const q = add(li.start, scale(f.ax, s));
      return s > AU_BOUT && s < l - AU_BOUT && horizontale(a.start, q) < getProfile(a.profileId).h / 2 + h + 1 && auNiveauDe(a, q);
    })
    .map(({ s }) => s);
  const debut: About = { extremite: li.start, s0: 0, sens: 1 };
  const fin: About = { extremite: li.end, s0: l, sens: -1 };
  return [
    ...(aboutScie(p, li.id, 'start') ? [] : [debut]),
    ...passages.flatMap((s): About[] => ([-1, 1] as const).map((sens) => ({ extremite: add(li.start, scale(f.ax, s)), s0: s, sens }))),
    ...(aboutScie(p, li.id, 'end') ? [] : [fin]),
  ];
}

/** Plus près que cela de son bout, un poteau reçoit la lisse par ce bout (mm). */
const AU_BOUT = 300;

/** Ce point est-il entre le pied et la tête de cette pièce ? */
function auNiveauDe(a: Member, q: Vec3, marge = MARGE): boolean {
  const s = dot(sub(q, a.start), memberFrame(a).ax);
  return s > -marge && s < longueurAxe(a) + marge;
}

/** Une lisse peut passer un peu sous un pied ou au-dessus d'une tête de poteau (mm). */
const MARGE = 200;

/** Distance horizontale entre deux points. */
function horizontale(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Abscisses des boulons depuis l'about de la lisse.
 *
 * ⚠ Sur un poteau, la largeur d'appui est la DEMI-semelle : la lisse voisine
 * s'appuie sur l'autre moitié. Deux boulons à 26 et 65 mm tiennent dans les
 * 90 mm d'un IPE 400, pas dans les 60 d'un IPE 240 — on n'en pose alors qu'un.
 */
function positionsDesBoulons(
  axe: Vec3,
  extremite: Vec3,
  sens: 1 | -1,
  support: Member,
  bolt: BoltSpec,
): number[] {
  const d0 = holeDiameter(bolt);
  const entraxe = entraxeDesBoulons(bolt);
  const pr = getProfile(support.profileId);
  if (support.role === 'equerre' && pr.shape === 'L') {
    // L'aile boulonnée de l'équerre : de son talon, sur la longueur de l'aile.
    const fs = memberFrame(support);
    const talon = sectionPointAt(fs, support.start, 0, { y: -pr.cy, z: -pr.cz });
    const duTalon = dot(sub(talon, extremite), axe) * sens;
    /*
     * ⚠ Dans la partie PLATE de l'aile, rondelle comprise : à 20 mm du talon
     * d'une L 80, le trou mordait le congé et la rondelle montait dessus.
     */
    const debut = Math.ceil(pr.t + pr.r + rayonDeRondelle(bolt));
    const fin = Math.floor(pr.a - minEdgeDistance(bolt));
    const traits = fin - debut >= 2.2 * d0 ? [debut, Math.min(fin, debut + entraxe)] : [(debut + fin) / 2];
    return traits.map((x) => Math.abs(duTalon - x * Math.sign(duTalon || 1)));
  }
  const demi = pr.b / 2;
  /*
   * ⚠ L'about de la lisse est sur l'axe du poteau : à 26 mm de lui, la tête du
   * boulon tombait dans le congé de l'âme — 4,3 + 21 mm sur un IPE 400 —, ni
   * posable ni serrable. Le premier boulon s'écarte de l'âme du congé, plus le
   * rayon de l'écrou, plus un jeu.
   */
  const ame = pr.shape === 'I' || pr.shape === 'U' ? pr.tw / 2 + pr.r : 0;
  const premier = Math.ceil(Math.max(2 * d0, ame + rayonDeCle(bolt) + 2));
  const out = [premier];
  // Second boulon à 3 d0 si la demi-semelle le loge, jusqu'à l'entraxe mini de 2,2 d0.
  const second = premier + Math.max(2.2 * d0, Math.min(entraxe, demi - 1.2 * d0 - premier));
  if (second + 1.2 * d0 <= demi) out.push(Math.round(second));
  return out;
}

/** Demi-diagonale d'un écrou hexagonal : 0,87 × le diamètre nominal. */
function rayonDeCle(bolt: BoltSpec): number {
  return 0.87 * bolt.d;
}

/** Le poteau d'angle sur lequel une équerre est soudée : le plus proche, s'il est à sa portée. */
function poteauDe(e: Member, appuis: readonly Member[]): Member | undefined {
  const milieu = scale(add(e.start, e.end), 0.5);
  return appuis
    .filter((a) => a.role === 'poteau')
    .map((a) => ({ a, d: distanceAuSegment(milieu, a) }))
    .filter(({ a, d }) => d < getProfile(a.profileId).h + getProfile(e.profileId).h)
    .sort((x, y) => x.d - y.d)[0]?.a;
}
