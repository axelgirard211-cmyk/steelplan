import { getProfile } from '../../catalog/index';
import { hole, type Hole } from '../../geometry/holes';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { auDixieme } from '../../math/arrondis';
import { add, cross, dot, EZ, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import { sectionOutline, type Pt2 } from '../../geometry/section';
import { entraxeDesBoulons, holeDiameter, minEdgeDistance, type BoltSpec } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { frameStations, roofZ } from '../../model/grid';
import { nodeStations, tieZ } from '../buildTruss';
import type { Plate, PlateHole } from '../types';
import { contourAutourDesTrous, couperDemiPlan, longueurAxe, proche } from './geom';

/**
 * GOUSSETS DE TREILLIS : une tôle par nœud, dans le plan de la ferme, et les
 * perçages correspondants dans les barres de treillis qui y aboutissent.
 *
 * Chaque barre reçoit ses trous à une pince de son about, alignés sur son axe et
 * traversant l'aile plaquée contre le gousset.
 */

/**
 * Position, dans la section, du boulon qui plaque une barre de treillis sur son
 * gousset.
 *
 * ⚠ PAS SUR L'AXE. Sur une cornière, l'axe passe par le centre de gravité — qui
 * se trouve DANS L'ANGLE VIDE, en dehors du métal : un boulon coté là est un
 * boulon qu'aucune perceuse ne peut faire. Le défaut a survécu longtemps parce
 * que l'invariant de perçage comparait le trou au rectangle englobant de la
 * section, et que le centre de gravité y est évidemment contenu.
 *
 * Le décalage se fait selon y, HORS DU PLAN du treillis : il amène le trou à
 * mi-épaisseur de l'aile plaquée contre le gousset, sans rien changer aux
 * coordonnées dans le plan. Les perçages du gousset, eux, restent où ils sont —
 * ils doivent coïncider en projection, ce qu'ils font toujours.
 */
function fibreDeBoulonnage(profil: ReturnType<typeof getProfile>, bolt: BoltSpec): { y: number; z: number } {
  // La grande aile d'une cornière est dressée selon z ; son épaisseur court
  // selon y, depuis le dos situé en y = −cy. Le trou est sur la ligne de
  // trusquinage, comptée depuis le talon (z = −cz).
  if (profil.shape === 'L') return { y: -profil.cy + profil.t / 2, z: -profil.cz + trusquinage(profil, bolt) };
  // Sections dont l'âme contient l'axe : le boulon la traverse en son milieu.
  return { y: 0, z: 0 };
}

/**
 * LIGNE DE TRUSQUINAGE d'une cornière : distance du talon à l'axe des trous.
 *
 * ⚠ Les trous étaient cotés sur la ligne du centre de gravité, à 19,7 mm du
 * talon d'une L 70 : la tête et l'écrou d'un M16 y mordaient l'aile couchée.
 * On perce sur la ligne usuelle (≈ 0,55 a : 40 mm pour une L 70, 55 pour une
 * L 100), bornée par ce que la clé exige près du congé et par la pince du bord.
 */
export function trusquinage(profil: { a: number; t: number; r: number }, bolt: BoltSpec): number {
  const cle = (0.75 * bolt.d) / Math.cos(Math.PI / 6);
  const mini = Math.ceil(profil.t + profil.r + cle);
  const maxi = Math.floor(profil.a - minEdgeDistance(bolt));
  const usuel = Math.round((0.55 * profil.a + 1) / 5) * 5;
  return Math.max(mini, Math.min(maxi, usuel));
}

/**
 * Plan d'une ferme : sa normale, et ses deux axes — horizontal, puis montant.
 *
 * ⚠ Lu sur la BARRE, et non sur la file la plus proche : une ferme avancée à la
 * main de cinquante centimètres laissait ses goussets derrière elle, et une ferme
 * tournée d'équerre n'en avait plus aucun.
 */
interface PlanDeFerme {
  readonly n: Vec3;
  readonly h: Vec3;
  readonly v: Vec3;
}

function planDeLaFerme(b: Member, surSesFiles: (d: Vec3) => Vec3): PlanDeFerme {
  const { ay } = memberFrame(b);
  /*
   * Toujours du même côté : les deux cornières d'une barre double regardent à l'opposé l'une de
   * l'autre. ⚠ Du même côté du BÂTIMENT, où qu'on l'ait mené : après un demi-tour, le gousset se
   * lisait par son autre face, et celui qu'on avait redécoupé à la main débordait de l'autre côté.
   */
  const chezLui = surSesFiles(ay);
  const premier = [chezLui.x, chezLui.y, chezLui.z].find((c) => Math.abs(c) > 1e-6) ?? 1;
  const n = premier > 0 ? ay : scale(ay, -1);
  const monte = sub(EZ, scale(n, n.z));
  const v = Math.hypot(monte.x, monte.y, monte.z) > 1e-3 ? normalize(monte) : memberFrame(b).az;
  return { n, h: cross(v, n), v };
}

/** Un point de l'axe de la barre, ramené contre la face de sa cornière : dans le plan de son gousset. */
function dansLePlan(b: Member, q: Vec3, epaisseur: number): Vec3 {
  const pr = getProfile(b.profileId);
  return pr.shape === 'L' ? sub(q, scale(memberFrame(b).ay, pr.cy + epaisseur / 2)) : q;
}

/**
 * Nom d'un nœud de ferme : sa file, sa membrure et son rang. ⚠ Nommé par ses
 * coordonnées, le gousset changeait de nom avec la portée — et la tôle qu'on
 * avait épaissie à la main redevenait celle du générateur.
 *
 * `null` pour un nœud que l'épure ne connaît pas.
 */
function nomsDesNoeuds(p: ProjectParams): (q: Vec3) => string | null {
  const files = frameStations(p.grid);
  const ys = nodeStations(p.grid, p.truss);
  const pres = (a: number, b: number): boolean => Math.abs(a - b) < 1;
  return (q) => {
    const i = files.findIndex((x) => pres(x, q.x));
    const k = ys.findIndex((y) => pres(y, q.y));
    const membrure = pres(q.z, roofZ(p.grid, q.y)) ? 'S' : pres(q.z, tieZ(p.grid, p.truss, q.y)) ? 'I' : null;
    return i >= 0 && k >= 0 && membrure ? `GOU-${i}-${membrure}${k}` : null;
  };
}

/** Un nœud de ferme : son gousset, et tout ce qui s'y boulonne. */
interface Noeud {
  readonly id: string;
  readonly point: Vec3;
  readonly plan: PlanDeFerme;
  readonly sorties: Sortie[];
  readonly barres: Set<string>;
}

/** Écart admis entre deux abouts d'un même nœud (mm). */
const MEME_NOEUD = 1;

/**
 * Registre des nœuds : les abouts à moins d'un millimètre l'un de l'autre, dans
 * le même plan, n'en font qu'un. Rangés par cases, pour ne comparer que des
 * voisins.
 */
class Noeuds {
  readonly tous: Noeud[] = [];
  private readonly cases = new Map<string, Noeud[]>();
  private readonly pris = new Set<string>();

  auPoint(point: Vec3, plan: PlanDeFerme, nommer: () => readonly string[]): Noeud {
    const [i, j, k] = [point.x, point.y, point.z].map((c) => Math.floor(c / 20)) as [number, number, number];
    for (let a = -1; a <= 1; a++) {
      for (let b = -1; b <= 1; b++) {
        for (let c = -1; c <= 1; c++) {
          const la = this.cases.get(`${i + a}|${j + b}|${k + c}`)?.find((x) => proche(x.point, point, MEME_NOEUD) && dot(x.plan.n, plan.n) > 0.999);
          if (la) return la;
        }
      }
    }
    const id = nommer().find((x) => !this.pris.has(x)) as string;
    const n: Noeud = { id, point, plan, sorties: [], barres: new Set() };
    this.pris.add(id);
    this.tous.push(n);
    const cle = `${i}|${j}|${k}`;
    this.cases.set(cle, [...(this.cases.get(cle) ?? []), n]);
    return n;
  }
}

/** Une barre qui quitte un nœud : sa direction, son ébout, sa ligne de trous. */
interface Sortie {
  readonly u: Vec3;
  readonly recul: number;
  /** Décalage de la ligne de trusquinage par rapport à l'axe, dans le plan. */
  readonly ligne: Vec3;
}

export function goussets(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
  origines: ReadonlyMap<string, Member> = new Map(),
  surSesFiles: (d: Vec3) => Vec3 = (d) => d,
): void {
  const gu = p.connections.gusset;
  const bolt = gu.bolt;
  const dTrou = holeDiameter(bolt);
  const pince = Math.max(gu.edgeMargin, minEdgeDistance(bolt));
  const entraxe = entraxeDesBoulons(bolt);

  const treillis = members.filter(
    (m) => m.role === 'montant' || m.role === 'diagonale',
  );

  /*
   * ⚠ Le nœud est rabattu dans le PLAN DE LA FERME. Les deux cornières d'une
   * barre double sont décalées de part et d'autre de ce plan, et leurs abouts
   * ne coïncident pas : chacune engendrait son propre gousset, noyé dans
   * l'autre cornière. Ce hangar portait 408 goussets au lieu de 204 — près de
   * 2,5 t de tôle commandée pour rien, et pas un gousset entre les deux ailes.
   */
  const connu = nomsDesNoeuds(p);
  const noeuds = new Noeuds();
  /**
   * Le nœud de cet about. Emmené à la main, il garde le nom qu'il avait à
   * l'épure ; ajouté, il prend celui de sa première barre.
   */
  const noeudDe = (b: Member, bout: 'start' | 'end'): Noeud =>
    noeuds.auPoint(dansLePlan(b, b[bout], gu.thickness), planDeLaFerme(b, surSesFiles), () => {
      const o = origines.get(b.id) ?? b;
      return [connu(dansLePlan(o, o[bout], gu.thickness)) ?? '', `GOU-${b.id}-${bout === 'start' ? 0 : 1}`].filter((x) => x !== '');
    });

  // Distances des boulons à l'about, communes à la barre et au gousset. C'est
  // cette liste, et rien d'autre, qui définit l'assemblage.
  const distances = [pince, pince + entraxe];

  /*
   * On mémorise la DIRECTION SORTANTE de chaque barre depuis son nœud : c'est elle
   * qui donne la position des trous du gousset, exactement comme elle donne celle
   * des trous de la barre.
   */
  const noter = (b: Member, bout: 'start' | 'end', sortie: Sortie): string => {
    const n = noeudDe(b, bout);
    n.sorties.push(sortie);
    n.barres.add(b.id);
    return n.id;
  };

  for (const b of treillis) {
    const l = longueurAxe(b);
    const versB = normalize(sub(b.end, b.start));
    /*
     * ⚠ Les pinces se mesurent depuis la COUPE, pas depuis le point de travail.
     * Une barre de treillis est éboutée : son métal commence en retrait de son
     * about, et coter les boulons depuis l'épure les plaçait dans le vide, à
     * l'extérieur de la pièce. Le gousset reçoit le même retrait, sans quoi les
     * deux perçages ne coïncideraient plus.
     */
    const f = memberFrame(b);
    const axe = { y: 0, z: 0 };
    const sDebut = fibreAbscissa(f, b.start, b.cutStart, axe);
    const sFin = fibreAbscissa(f, b.start, b.cutEnd, axe);

    // Deux boulons par about, à la même distance de la coupe que les trous du
    // gousset correspondant — et sur la même ligne de trusquinage.
    const fibre = fibreDeBoulonnage(getProfile(b.profileId), bolt);
    const ligne = scale(f.az, fibre.z);
    const debut = noter(b, 'start', { u: versB, recul: sDebut, ligne });
    const fin = noter(b, 'end', { u: scale(versB, -1), recul: l - sFin, ligne });

    ajouter(
      b.id,
      distances.flatMap((d) => [hole(sDebut + d, fibre, bolt, 'y', 'aile', debut), hole(sFin - d, fibre, bolt, 'y', 'aile', fin)]),
    );
  }

  const membrures = members.filter((m) => m.role === 'membrure-sup' || m.role === 'membrure-inf');

  for (const n of noeuds.tous) {
    // Dans le plan de la ferme : à l'horizontale, puis en montant.
    const { h, v } = n.plan;
    const aPlat = (d: Vec3): Pt2 => ({ y: dot(d, h), z: dot(d, v) });
    // ⚠ Le gousset porte les trous de TOUTES les barres qui aboutissent au nœud,
    // calculés depuis les mêmes directions et les mêmes distances que les trous
    // des barres. Un gousset non percé partirait en atelier inutilisable, et une
    // grille recalculée à part pourrait ne pas coïncider.
    const brut: PlateHole[] = n.sorties.flatMap(({ u, recul, ligne }) => {
      const [du, dl] = [aPlat(u), aPlat(ligne)];
      // La distance part du nœud et inclut l'ébout de la barre.
      return distances.map((d) => ({ at: { y: du.y * (recul + d) + dl.y, z: du.z * (recul + d) + dl.z }, d: dTrou }));
    });

    /*
     * ⚠ LA MEMBRURE SE BOULONNE SUR SON GOUSSET. Elle passait entre les deux
     * faces du gousset sans rien qui la tienne : les barres de treillis étaient
     * boulonnées sur une tôle libre, et la ferme ne formait pas un ensemble.
     * Deux boulons par tronçon, sur la ligne de trusquinage de la membrure.
     */
    const rognures: { n: Pt2; c: number }[] = [];
    const vers = n.sorties.map((x) => aPlat(x.u));
    for (const c of membrures) {
      // La membrure de CETTE ferme : toutes les fermes ont la même épure.
      const ecartDePlan = dot(sub(c.start, n.point), n.plan.n);
      if (Math.abs(ecartDePlan) > 200) continue;
      const f = memberFrame(c);
      if (Math.abs(dot(f.ay, n.plan.n)) < 0.999) continue;
      const q = sub(add(n.point, scale(n.plan.n, ecartDePlan)), c.start);
      const sNoeud = dot(q, f.ax);
      const ecart = sub(q, scale(f.ax, sNoeud));
      if (Math.hypot(ecart.x, ecart.y, ecart.z) > 1) continue;
      /** Où commence et où finit le métal de la membrure, à cette hauteur de sa section. */
      const etendue = (q: { y: number; z: number }): [number, number] => {
        const [a, b] = [fibreAbscissa(f, c.start, c.cutStart, q), fibreAbscissa(f, c.start, c.cutEnd, q)];
        return [Math.min(a, b), Math.max(a, b)];
      };
      /*
       * ⚠ Le nœud est sur l'AXE : c'est là qu'on lit si la membrure y va. À hauteur des
       * trous, sous un arbalétrier talon en haut, la coupe d'aplomb du faîtage arrête
       * le métal avant le nœud : les deux moitiés de la ferme n'y étaient plus boulonnées.
       */
      const [debut, fin] = etendue({ y: 0, z: 0 });
      if (sNoeud < debut - 1 || sNoeud > fin + 1) continue;
      const fibre = fibreDeBoulonnage(getProfile(c.profileId), bolt);
      const [sMin, sMax] = etendue(fibre);
      let abscisses = [sNoeud - entraxe / 2, sNoeud + entraxe / 2];
      if ((abscisses[0] as number) < sMin + pince) abscisses = [sMin + pince, sMin + pince + entraxe];
      if ((abscisses[1] as number) > sMax - pince) abscisses = [sMax - pince - entraxe, sMax - pince];
      ajouter(c.id, abscisses.map((sb) => hole(sb, fibre, bolt, 'y', 'aile', n.id)));
      for (const sb of abscisses) {
        brut.push({ at: aPlat(add(scale(f.ax, sb - sNoeud), scale(f.az, fibre.z))), d: dTrou });
      }
      // Le gousset ne dépasse pas la membrure du côté opposé au treillis : en retrait de
      // l'arbalétrier, sur lequel les pannes se posent, à fleur sous l'entrait.
      const haut = aPlat(f.az);
      const cote = Math.sign(vers.reduce((t, u) => t + u.y * haut.y + u.z * haut.z, 0)) || -1;
      const hauteurs = sectionOutline(getProfile(c.profileId), 1).outer.map((x) => -cote * x.z);
      rognures.push({ n: { y: -cote * haut.y, z: -cote * haut.z }, c: Math.max(...hauteurs) - (c.role === 'membrure-sup' ? 5 : 0) });
    }

    // Les deux cornières d'une barre double percent le MÊME trou du gousset :
    // un trou, un boulon qui serre les trois pièces.
    const trous = [
      ...new Map(brut.map((t) => [`${t.at.y.toFixed(1)}|${t.at.z.toFixed(1)}`, t])).values(),
    ];

    // La tôle se découpe autour de ses trous, pince comprise.
    let contour = contourAutourDesTrous(trous.map((t) => t.at), pince);
    for (const r of rognures) contour = couperDemiPlan(contour, r.n, r.c);

    plates.push({
      id: n.id,
      kind: 'gousset',
      grade: p.truss.grade,
      thickness: gu.thickness,
      outline: contour.map((q) => ({ y: auDixieme(q.y), z: auDixieme(q.z) })),
      holes: trous,
      pairedWith: null,
      // Les barres de treillis s'y boulonnent toutes : aucune ne la porte.
      porteur: null,
      origin: n.point,
      u: h,
      v,
      mark: '',
      position: `gousset de treillis — ${n.barres.size} barres`,
    });
  }
}
