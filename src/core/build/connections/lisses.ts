import { getProfile } from '../../catalog/index';
import { EN_ATTENTE, hole, type Hole } from '../../geometry/holes';
import { memberFrame, sectionPointAt, type Member, type MemberFrame } from '../../geometry/member';
import { dot, sub, type Vec3 } from '../../math/vec3';
import { entraxeDesBoulons, holeDiameter, minEdgeDistance, rayonDeRondelle, type BoltSpec } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { ailesBoulonnees, type AileBoulonnee } from '../../model/trusquinage';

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
  const bolt = p.connections.secondaryBolt;

  const appuis = members.filter((m) => m.role === 'poteau' || m.role === 'potelet');
  const equerres = members.filter((m) => m.role === 'equerre').map((e) => ({ e, poteau: poteauDe(e, appuis) }));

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

    for (const bout of ['start', 'end'] as const) {
      const extremite = bout === 'start' ? li.start : li.end;
      const auDroit = (a: Member): boolean => Math.abs(dot(sub(a.start, extremite), f.ax)) < 1;

      /*
       * L'appui à cet about : un poteau ou un potelet dont l'axe vertical est au
       * droit de l'about — ou, aux angles de pignon, l'équerre soudée à ce poteau
       * pour recevoir la lisse.
       */
      const equerre = equerres.find(({ e, poteau }) => poteau && auDroit(poteau) && recoitLaLisse(e, f, extremite, aileVers(e)))?.e;
      const support =
        equerre ?? appuis.find((a) => auDroit(a) && horizontale(a.start, extremite) < getProfile(a.profileId).h / 2 + pr.h + 1);
      if (!support) continue;
      const aile = aileVers(support);

      // Abscisses des boulons depuis l'about : sur l'équerre, dans le plat de son
      // aile ; sur un poteau ou un potelet, autant que la demi-largeur en loge.
      // Un I se boulonne des deux côtés de son âme : une seule abscisse suffit.
      const abscisses = positionsDesBoulons(li, bout, support, bolt).slice(0, aile.ys.length > 1 ? 1 : 2);
      const trousLisse: Hole[] = [];
      const trousAppui: Hole[] = [];
      const fs = memberFrame(support);
      const paroi = pr.shape === 'I' ? (aile.z > 0 ? 'semelle-sup' : 'semelle-inf') : 'aile';
      for (const [a, y] of abscisses.flatMap((x) => aile.ys.map((q) => [x, q] as const))) {
        const s = bout === 'start' ? a : l - a;
        const point = sectionPointAt(f, li.start, s, { y, z: aile.z });
        trousLisse.push(hole(s, { y, z: aile.z }, bolt, 'z', paroi, support.id));
        const d = sub(point, support.start);
        // L'axe de perçage est la normale à la face de contact : l'axe z de la
        // lisse, qui est selon y ou z dans le repère de l'appui.
        const through: 'y' | 'z' = Math.abs(dot(f.az, fs.az)) > 0.9 ? 'z' : 'y';
        const at = { y: dot(d, fs.ay), z: dot(d, fs.az) };
        // La semelle percée est celle du côté de la lisse : celle du dessous
        // quand la lisse s'attache sous l'axe — l'étiquette suivait la règle
        // « toujours dessus » et mentait pour un poteau sur deux.
        trousAppui.push(hole(dot(d, fs.ax), at, bolt, through, through === 'z' ? (at.z >= 0 ? 'semelle-sup' : 'semelle-inf') : 'aile', li.id));
      }
      ajouter(li.id, trousLisse);
      ajouter(support.id, trousAppui);
      const poteau = equerres.find(({ e }) => e === equerre)?.poteau;
      if (equerre && poteau) porteurs.set(equerre.id, poteau.id);
    }
  }
  return porteurs;
}

/**
 * Cette équerre reçoit-elle la lisse ? Son aile à boulonner est plaquée contre celle de la
 * lisse, à la hauteur de ses boulons.
 *
 * ⚠ C'était « la première à moins de 26 cm ». Sur un poteau peu profond, HEA 140 à 200, la
 * lisse de long pan se perçait en face de l'équerre du pignon, dans le vide, et le poteau
 * partait sans trou. Sur un poteau de 600, la lisse de pignon ne trouvait plus la sienne ;
 * et deux lisses à moins de 40 cm l'une de l'autre se partageaient la même.
 */
function recoitLaLisse(equerre: Member, lisse: MemberFrame, extremite: Vec3, aile: AileBoulonnee): boolean {
  const pr = getProfile(equerre.profileId);
  if (pr.shape !== 'L') return false;
  const f = memberFrame(equerre);
  const longueur = dot(sub(equerre.end, equerre.start), f.ax);
  return aile.ys.every((y) => {
    const d = sub(sectionPointAt(lisse, extremite, 0, { y, z: aile.z }), equerre.start);
    const s = dot(d, f.ax);
    // Le dos de l'aile à boulonner est à −cy de l'axe de la cornière.
    return s > 0 && s < longueur && Math.abs(dot(d, f.ay) + pr.cy) < EPAISSEUR_D_AILE;
  });
}

/** Plus près que cela du dos de l'équerre, l'axe de l'aile d'une lisse est contre lui (mm). */
const EPAISSEUR_D_AILE = 15;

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
  li: Member,
  bout: 'start' | 'end',
  support: Member,
  bolt: BoltSpec,
): number[] {
  const d0 = holeDiameter(bolt);
  const entraxe = entraxeDesBoulons(bolt);
  const f = memberFrame(li);
  const extremite = bout === 'start' ? li.start : li.end;
  const sens = bout === 'start' ? 1 : -1;
  const pr = getProfile(support.profileId);
  if (support.role === 'equerre' && pr.shape === 'L') {
    // L'aile boulonnée de l'équerre : de son talon, sur la longueur de l'aile.
    const fs = memberFrame(support);
    const talon = sectionPointAt(fs, support.start, 0, { y: -pr.cy, z: -pr.cz });
    const duTalon = dot(sub(talon, extremite), f.ax) * sens;
    /*
     * ⚠ Dans la partie PLATE de l'aile, rondelle comprise : à 20 mm du talon
     * d'une L 80, le trou mordait le congé et la rondelle montait dessus.
     *
     * ⚠ Et là où la LISSE passe : sur un HEA 140, l'aile dépasse son bout. Le second
     * boulon, qui tombait au-delà, se reportait à 6 mm du bord et à 22 du premier.
     */
    const debut = Math.ceil(pr.t + pr.r + rayonDeRondelle(bolt));
    const fin = Math.floor(Math.min(pr.a, duTalon) - minEdgeDistance(bolt));
    const traits = fin - debut >= 2.2 * d0 ? [debut, Math.min(fin, debut + entraxe)] : [Math.round((debut + fin) / 2)];
    return traits.map((x) => duTalon - x);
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

/** Le poteau d'angle sur lequel une équerre est soudée : le plus proche. */
function poteauDe(e: Member, appuis: readonly Member[]): Member | undefined {
  return appuis
    .filter((a) => a.role === 'poteau')
    .sort((a, b) => horizontale(a.start, e.start) - horizontale(b.start, e.start))[0];
}
