import { getProfile } from '../../catalog/index';
import { grilleDePlatine, hole, semellesDerrierePlatine, type Hole } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline, type Pt2 } from '../../geometry/section';
import { auDessus, enDessous } from '../../math/arrondis';
import { add, distance, dot, length, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import { holeDiameter, minEdgeDistance, positionsDesAncrages, tigeDAncrage, type BoltSpec } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { premiereRangeeSousLePlat } from '../../model/teteDePoteau';
import type { Plate, PlateHole } from '../types';
import { consoleDeDebord, genou, type Genou } from '../genou';
import { ridgeAngle } from '../../model/grid';
import { platineEnRegard, type AssemblageEnRegard } from './enRegard';
import { ecartALAxe, longueurAxe, rectangle, surLAxe } from './geom';
import { trusquinage } from './goussets';
import { epaisseurDeTole, lelongDe, reglagesDuGenou, sousJarretAuBout, traverseDEnFace, traverseDuPoteau, type JarretsParTraverse } from './liaisons';

/**
 * Platines : pieds de poteaux, genoux traverse-poteau, faîtages.
 *
 * Une platine est SOUDÉE sur la pièce qu'elle termine et BOULONNÉE sur ce qui
 * lui fait face. C'est ce partage qui décide, pour chaque assemblage, laquelle
 * des deux pièces part percée en atelier — et cette décision est prise ici, une
 * seule fois, pour la tôle et pour la barre.
 */

/* ------------------------------------------------------------------ */
/* Pieds de poteaux                                                    */
/* ------------------------------------------------------------------ */

/**
 * Platine de pied soudée sous le poteau, avec ses tiges d'ancrage.
 * Le poteau lui-même n'est pas percé : la platine est soudée.
 */
export function piedsDePoteaux(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
): void {
  const cb = p.connections.columnBase;
  const { dTrou } = tigeDAncrage(cb);
  const trous: PlateHole[] = positionsDesAncrages(cb).map((at) => ({ at, d: dTrou }));

  for (const po of posesAuSol(members, 'poteau')) {
    const f = memberFrame(po);
    const epaisseur = epaisseurDeTole(p, `${po.id}-PLP`, cb.thickness);
    // Repère de la tôle : elle est horizontale, sous le pied du poteau.
    // u suit la largeur de platine (X), v sa longueur (Y).
    const u = f.ay;
    const vAxe = f.az;

    plates.push({
      id: `${po.id}-PLP`,
      kind: 'platine-pied',
      grade: po.grade,
      thickness: epaisseur,
      outline: rectangle(cb.width, cb.length),
      holes: trous,
      pairedWith: null,
      porteur: po.id,
      // La platine est sous le pied, sa face supérieure au contact de l'about.
      origin: add(po.start, scale(f.ax, -epaisseur / 2)),
      u,
      v: vAxe,
      mark: '',
      position: `pied de poteau — ${po.position}`,
    });
  }
}

/** Sans ceux qui continuent un poteau : la moitié haute d'un poteau coupé en deux à la main ne se scelle pas. */
function posesAuSol(members: readonly Member[], role: 'poteau' | 'potelet'): Member[] {
  const poteaux = members.filter((m) => m.role === role);
  return poteaux.filter((po) => {
    const { ax } = memberFrame(po);
    return !poteaux.some((x) => {
      const d = sub(po.start, x.start);
      const s = dot(d, ax);
      return x !== po && s > 1 && length(sub(d, scale(ax, s))) < 1 && dot(memberFrame(x).ax, ax) > 0.9999;
    });
  });
}

/* ------------------------------------------------------------------ */
/* Têtes de poteaux sous ferme                                          */
/* ------------------------------------------------------------------ */

/** Épaisseur de la platine de tête d'un poteau qui reçoit une ferme (mm). */
export const EPAISSEUR_PLATINE_DE_TETE = 15;

/**
 * Distance de l'axe de l'entrait au dessus du poteau qui le porte : le dessous
 * de l'entrait, puis la platine de tête.
 *
 * ⚠ Le poteau montait jusqu'à l'axe de l'entrait, à travers son aile couchée.
 */
export function sousLEntrait(p: ProjectParams, profilEntrait = p.truss.bottomChordProfile): number {
  const dessous = -Math.min(...sectionOutline(getProfile(profilEntrait), 1).outer.map((q) => q.z));
  return dessous + EPAISSEUR_PLATINE_DE_TETE;
}

/**
 * Platine de tête soudée sur le poteau, boulonnée sous les ailes couchées des
 * cornières d'entrait — quatre boulons, deux par cornière, entre les semelles
 * du poteau où se serrent les écrous.
 */
export function tetesDePoteauxSousFerme(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  const bolt = p.connections.gusset.bolt;
  const d0 = holeDiameter(bolt);
  const cle = (0.75 * bolt.d) / Math.cos(Math.PI / 6);
  const entraits = members.filter((m) => m.role === 'membrure-inf');
  for (const po of members.filter((m) => m.role === 'poteau')) {
    const pr = getProfile(po.profileId);
    if (pr.shape !== 'I') continue;
    const f = memberFrame(po);
    // Les cornières de l'entrait, de part et d'autre du plan de la ferme, celui de l'âme du poteau.
    const auDroit = entraits.filter((c) => Math.abs(dot(memberFrame(c).ay, f.ay)) > 0.999 && Math.abs(dot(sub(c.start, po.end), f.ay)) <= pr.b / 2);
    const tete = add(po.end, scale(f.ax, -(sousLEntrait(p, auDroit[0]?.profileId) - EPAISSEUR_PLATINE_DE_TETE / 2)));
    // Entre les semelles, l'écrou dégagé de la semelle et de son congé.
    const yb = Math.floor((pr.h / 2 - pr.tf - cle - 5) / 5) * 5;
    const trous: PlateHole[] = [];
    for (const c of auDroit) {
      const fc = memberFrame(c);
      const prc = getProfile(c.profileId);
      if (prc.shape !== 'L') continue;
      const q = sub(add(po.end, scale(f.ay, dot(sub(c.start, po.end), f.ay))), c.start);
      const sNoeud = dot(q, fc.ax);
      const ecart = sub(q, scale(fc.ax, sNoeud));
      // Sur la cornière, et non sur le prolongement de son axe : une ferme voisine peut y être.
      if (Math.hypot(ecart.x, ecart.y, ecart.z) > 1 || sNoeud < -pr.h || sNoeud > longueurAxe(c) + pr.h) continue;
      // Ligne de trusquinage de l'aile couchée, comptée depuis le dos de la grande aile.
      const fibre = { y: -prc.cy + trusquinage({ a: prc.a2, t: prc.t, r: prc.r }, bolt), z: -prc.cz + prc.t / 2 };
      const pas = yb / Math.abs(dot(fc.ax, f.az) || 1);
      const abscisses = [sNoeud - pas, sNoeud + pas];
      ajouter(c.id, abscisses.map((s) => hole(s, fibre, bolt, 'z', 'semelle-inf', `${po.id}-PLT`)));
      for (const s of abscisses) {
        const r = sub(add(c.start, add(scale(fc.ax, s), scale(fc.ay, fibre.y))), tete);
        trous.push({ at: { y: dot(r, f.ay), z: dot(r, f.az) }, d: d0 });
      }
    }
    if (trous.length === 0) continue;
    // ⚠ Aussi large qu'il le faut aux boulons : au nu d'un IPE 240, ceux d'un entrait en L 100
    // étaient sur la rive même de la platine.
    const largeur = Math.max(pr.b, 10 * Math.ceil((Math.max(...trous.map((t) => Math.abs(t.at.y))) + minEdgeDistance(bolt)) / 5));
    plates.push({
      id: `${po.id}-PLT`,
      kind: 'platine-about',
      grade: po.grade,
      thickness: EPAISSEUR_PLATINE_DE_TETE,
      outline: rectangle(largeur, pr.h),
      holes: trous,
      pairedWith: null,
      porteur: po.id,
      origin: tete,
      u: f.ay,
      v: f.az,
      mark: '',
      position: `platine de tête — appui de ferme — ${po.position}`,
    });
  }
}

/** Épaisseur d'une platine de pied de potelet (mm) : articulée, elle ne fléchit pas. */
export const EPAISSEUR_PIED_POTELET = 15;

/**
 * Pied de potelet : platine soudée, deux tiges d'ancrage.
 *
 * ⚠ Les potelets partaient sans pied : ni platine, ni tige, ni trace sur le plan
 * d'implantation. Le maçon coulait la longrine du pignon sans une réservation,
 * et le monteur recevait des poteaux à poser sur rien.
 *
 * Le pied est ARTICULÉ, comme le calcul le suppose : deux tiges sur l'axe
 * neutre de flexion forte, de part et d'autre de l'âme — le vent qui fléchit le
 * potelet ne les met pas en bras de levier. Elles ont le DIAMÈTRE des tiges de
 * poteaux — un seul gabarit de scellement sur le chantier —, leur longueur
 * suivant la platine plus mince qu'elles traversent. L'écartement loge la rondelle d'ancrage (2,5 d) entre l'âme et sa
 * soudure ; la platine déborde la section de 15 mm pour le cordon.
 */
export function piedsDePotelets(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
): void {
  const cb = p.connections.columnBase;
  const { bolt, dTrou } = tigeDAncrage(cb);
  const pince = Math.max(1.5 * dTrou, minEdgeDistance(bolt));
  const arrondi = (v: number): number => Math.ceil(v / 10) * 10;

  for (const po of posesAuSol(members, 'potelet')) {
    const pr = getProfile(po.profileId);
    if (pr.shape !== 'I') continue;
    const f = memberFrame(po);
    const ep = epaisseurDeTole(p, `${po.id}-PLP`, EPAISSEUR_PIED_POTELET);
    const ecart = Math.ceil(pr.tw / 2 + 6 + 1.25 * bolt.d + 5);
    const largeur = arrondi(2 * Math.max(ecart + pince, pr.b / 2 + 15));
    const longueur = arrondi(pr.h + 30);
    plates.push({
      id: `${po.id}-PLP`,
      kind: 'platine-pied',
      grade: po.grade,
      thickness: ep,
      outline: rectangle(largeur, longueur),
      holes: [-1, 1].map((sy) => ({ at: { y: sy * ecart, z: 0 }, d: dTrou })),
      pairedWith: null,
      porteur: po.id,
      origin: add(po.start, scale(f.ax, -ep / 2)),
      u: f.ay,
      v: f.az,
      mark: '',
      position: `pied de potelet — ${po.position}`,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Genoux : platine d'about traverse-poteau                            */
/* ------------------------------------------------------------------ */

/**
 * Assemblage traverse-poteau.
 *
 * La traverse (renforcée par son jarret) se termine sur une platine d'about
 * verticale, SOUDÉE sur elle et boulonnée à travers la SEMELLE INTÉRIEURE du
 * poteau. La géométrie entière vient de `genou` — la même fonction qui a donné
 * au poteau sa coupe de tête et à la traverse sa coupe d'about.
 *
 * Conséquence sur le débit : la traverse n'est PAS percée — sa platine est
 * soudée — mais le poteau l'est, sur toute la hauteur de la platine.
 */
export function genoux(
  p: ProjectParams,
  members: readonly Member[],
  jarrets: JarretsParTraverse,
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  const ep = p.connections.rafterToColumn;
  const traverses = members.filter((m) => m.role === 'traverse');

  for (const po of members.filter((m) => m.role === 'poteau')) {
    const profilPoteau = getProfile(po.profileId);
    if (profilPoteau.shape !== 'I') continue;
    // La traverse assemblée sur ce poteau est celle dont un about est au point
    // de travail de sa tête.
    const t = traverseDuPoteau(po, traverses);
    if (!t) continue;
    const id = `${po.id}-PLA`;
    const sousJarret = sousJarretAuBout(jarrets, t.traverse, po.end);
    const reglages = reglagesDuGenou(p, po);
    const g = genou(p, po.end, t.vers, po.profileId, t.traverse.profileId, sousJarret, reglages);
    const tr = getProfile(t.traverse.profileId);
    const grille = grilleDePlatine({
      ...ep,
      hauteurUtile: g.platine.hauteurUtile,
      semelles:
        tr.shape === 'I' ? semellesDerrierePlatine(tr.h, tr.tf, Math.max(0.2, dot(t.vers, g.vers)), g.platine.hauteurUtile) : [],
      premiere: premiereRangeeSousLePlat(p, profilPoteau, montee(t.vers, po, g), reglages),
    });
    ajouter(po.id, percerLaSemelle(po, g, grille, ep.bolt, id));
    plates.push({
      ...toleDuNoeud(po, g, grille, ep.bolt),
      id,
      grade: t.traverse.grade,
      /*
       * ⚠ SOUDÉE SUR LA TRAVERSE, boulonnée sur le poteau. Son identifiant est
       * tiré du poteau — c'est lui qui la localise et que citent ses perçages —
       * et la règle de rattachement par préfixe la soudait donc au poteau : le
       * plan du poteau montrait une platine à souder sur sa semelle, celui de la
       * traverse un about nu. Le porteur se déclare, il ne se devine pas.
       */
      porteur: t.traverse.id,
      position: `platine d’about traverse-poteau — ${po.position}`,
    });
  }
}

/** Pente d'une barre qui part du poteau, comptée sur lui (tangente) : positive quand elle monte. */
const montee = (d: Vec3, po: Member, { vers }: Pick<Genou, 'vers'>): number => dot(d, memberFrame(po).ax) / Math.max(1e-9, dot(d, vers));

/**
 * Trous de la semelle du poteau en face d'une platine. L'abscisse se compte
 * depuis le pied, le long du poteau ; la grille est centrée sur la bande utile,
 * pas sur la tôle, qui déborde en bas.
 */
function percerLaSemelle(po: Member, n: Pick<Genou, 'vers' | 'platine'>, grille: readonly Pt2[], bolt: BoltSpec, id: string): Hole[] {
  const f = memberFrame(po);
  const signe = dot(n.vers, f.az) >= 0 ? 1 : -1;
  const s = lelongDe(n.platine.grille, po.start, f.ax);
  const z = (signe * getProfile(po.profileId).h) / 2;
  // Provenance : la platine avec laquelle ces trous font paire.
  return grille.map((q) => hole(s + q.z, { y: q.y, z }, bolt, 'z', signe > 0 ? 'semelle-sup' : 'semelle-inf', id));
}

/** La tôle boulonnée à plat sur la semelle d'un poteau, percée en face de lui. */
function toleDuNoeud(po: Member, n: Pick<Genou, 'platine'>, grille: readonly Pt2[], bolt: BoltSpec): Omit<Plate, 'id' | 'grade' | 'porteur' | 'position'> {
  const f = memberFrame(po);
  const decalage = lelongDe(n.platine.grille, n.platine.centre, f.ax);
  return {
    kind: 'platine-about',
    thickness: n.platine.epaisseur,
    outline: rectangle(n.platine.largeur, n.platine.hauteur),
    holes: grille.map((q) => ({ at: { y: q.y, z: q.z + decalage }, d: holeDiameter(bolt) })),
    // Elle se boulonne sur la SEMELLE du poteau, pas sur une autre tôle : ses
    // boulons sont déjà comptés côté poteau.
    pairedWith: null,
    origin: n.platine.centre,
    u: f.ay,
    v: f.ax,
    mark: '',
  };
}

/**
 * Platine de CONSOLE DE DÉBORD, boulonnée sur la semelle EXTÉRIEURE du poteau :
 * deux rangées, aux fibres hautes et basses, suffisent à reprendre le moment
 * d'un porte-à-faux de quelques décimètres.
 */
export function consoles(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  const ep = p.connections.rafterToColumn;
  const poteaux = members.filter((m) => m.role === 'poteau' && getProfile(m.profileId).shape === 'I');
  for (const co of members.filter((m) => m.role === 'console')) {
    /*
     * Le poteau dont l'axe passe par la racine de la console : à sa tête, ou
     * juste à côté quand la main lui a donné une autre hauteur qu'à la traverse —
     * les deux s'alignent par le dessus.
     */
    const portee = getProfile(co.profileId).h;
    const po = poteaux.find((m) => surLAxe(co.start, m, 2) || (distance(m.end, co.start) < portee && ecartALAxe(co.start, m) < 2));
    const profilPoteau = getProfile(po?.profileId ?? co.profileId);
    if (!po || profilPoteau.shape !== 'I') continue;
    const id = `${co.id}-PLC`;
    const dir = normalize(sub(co.end, co.start));
    const reglages = reglagesDuGenou(p, po, id);
    const c = consoleDeDebord(p, co.start, dir, po.profileId, co.profileId, reglages);
    const premiere = premiereRangeeSousLePlat(p, profilPoteau, montee(dir, po, c), reglages);
    const grille = grilleDePlatine({ ...ep, rows: 2, hauteurUtile: c.platine.hauteurUtile, premiere });
    ajouter(po.id, percerLaSemelle(po, c, grille, ep.bolt, id));
    plates.push({
      ...toleDuNoeud(po, c, grille, ep.bolt),
      id,
      grade: co.grade,
      porteur: co.id,
      position: `platine de console — ${co.position}`,
    });
  }
}

/* ------------------------------------------------------------------ */
/* Faîtage                                                             */
/* ------------------------------------------------------------------ */

/**
 * Assemblage de faîtage : les deux traverses se terminent chacune sur une
 * platine, les deux platines étant boulonnées l'une contre l'autre. Aucune des
 * traverses n'est percée. Les platines sont dans le plan bissecteur des deux
 * versants : d'aplomb quand ils sont égaux, penchées sinon.
 */
/**
 * Dimensions de la platine de faîtage — largeur selon la semelle, hauteur selon
 * l'âme —, affleurant le dessus de traverse ; `dessous` est sa profondeur sous
 * le point de travail du faîtage, mesurée le long d'elle.
 *
 * ⚠ Exportée parce que le potelet placé sous le faîtage doit s'arrêter sous
 * elle : la platine déborde la traverse de `overhang` vers le bas, et le potelet,
 * arrêté sous la semelle de la traverse, la traversait de quarante millimètres.
 */
export function dimensionsPlatineDeFaitage(
  p: ProjectParams,
  profilTraverse: string,
): { largeur: number; hauteur: number; hauteurUtile: number; dessus: number; dessous: number } {
  const ep = p.connections.ridge;
  const h = getProfile(profilTraverse).h;
  const sousJarret = p.frame.ridgeHaunch.enabled ? Math.max(0, p.frame.ridgeHaunch.depth - h) : 0;
  /*
   * Le joint suit la BISSECTRICE des deux versants : ils le rencontrent sous le même
   * angle, quelle que soit la différence de leurs pentes, et la même tôle sert des deux
   * côtés — boulonnées l'une contre l'autre, leurs trous se font face. ⚠ Réglée sur le
   * versant le plus raide, elle laissait dépasser les semelles en haut et descendait trop bas.
   */
  const angle = ridgeAngle(p.grid);
  const aplomb = h / 2 / Math.cos(angle);
  const retrait = ep.thickness * Math.tan(angle);
  const dessous = auDessus(retrait + aplomb + sousJarret + ep.overhang);
  const dessus = enDessous(aplomb - retrait);
  return { largeur: getProfile(profilTraverse).b + 2 * ep.overhang, hauteur: dessus + dessous, hauteurUtile: h + sousJarret, dessus, dessous };
}

/** Semelles derrière la platine de faîtage : le calcul de l'assemblage lit les mêmes. */
export function semellesDuFaitage(
  p: ProjectParams,
  hauteur: number,
  profilTraverse = p.frame.rafterProfile,
): [number, number][] {
  const tr = getProfile(profilTraverse);
  if (tr.shape !== 'I') return [];
  return semellesDerrierePlatine(tr.h, tr.tf, Math.cos(ridgeAngle(p.grid)), hauteur);
}

export function faitages(p: ProjectParams, members: readonly Member[], jarrets: JarretsParTraverse, plates: Plate[]): void {
  const faitage: AssemblageEnRegard = { suffixe: '-PLF', nom: 'platine de faîtage', reglages: p.connections.ridge, grille: (profil, sousJarret) => grilleDeFaitage(p, profil, sousJarret) };
  const traverses = members.filter((m) => m.role === 'traverse');
  /*
   * ⚠ Le faîtage est l'about le plus haut de la traverse, à condition qu'une
   * autre lui fasse FACE. Sur une traverse en deux tronçons, l'about le plus haut
   * de celui du bas est leur joint : il recevait une platine de faîtage
   * boulonnée sur rien — que la boulonnerie comptait, faute de mieux, en tiges
   * d'ancrage. L'altitude du faîtage ne suffit pas à le dire : la main peut la
   * changer sur une seule file.
   */
  for (const traverse of traverses) {
    if (Math.abs(traverse.end.z - traverse.start.z) < 1e-6) continue;
    const bout = traverse.end.z > traverse.start.z ? 'end' : 'start';
    const enFace = traverseDEnFace(traverse, traverse[bout], traverses);
    if (enFace) plates.push(platineEnRegard(p, faitage, { traverse, bout }, enFace, jarrets));
  }
}

/**
 * Boulons d'une platine de faîtage. ⚠ Par traverse : celle d'un portique de
 * pignon distinct n'a pas la hauteur des autres.
 */
function grilleDeFaitage(p: ProjectParams, profil: string, sousJarret: number): Pt2[] {
  const hauteurUtile = getProfile(profil).h + sousJarret;
  return grilleDePlatine({ ...p.connections.ridge, hauteurUtile, semelles: semellesDuFaitage(p, hauteurUtile, profil) });
}
