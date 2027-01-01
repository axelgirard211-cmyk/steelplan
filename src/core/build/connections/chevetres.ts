import { getProfile } from '../../catalog/index';
import { hole, type Hole } from '../../geometry/holes';
import { memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { auDessus, enDessous } from '../../math/arrondis';
import { auMillimetre } from '../../math/nombre';
import { add, dot, normalize, scale, sub, v3, EZ, type Vec3 } from '../../math/vec3';
import { entraxeDesBoulons, holeDiameter, minEdgeDistance, tigeDAncrage, type BoltSpec } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { ailesBoulonnees } from '../../model/trusquinage';
import type { Plate } from '../types';
import { rectangle } from './geom';
import { EPAISSEUR_PIED_POTELET } from './platines';

/**
 * ATTACHES DES CHEVÊTRES D'OUVERTURE.
 *
 * ⚠ Montants, linteau et traverse basse étaient posés dans le plan des lisses
 * sans rien qui les tienne : ni pied, ni boulon, ni soudure. Le monteur recevait
 * un portail encadré de barres libres.
 *
 * Détail retenu, celui des ossatures de bardage :
 *  - le MONTANT repose sur une platine de pied à deux tiges d'ancrage, comme un
 *    potelet — même gabarit de scellement ;
 *  - chaque about de lisse, de linteau ou de traverse basse qui arrive sur un
 *    montant se boulonne sur un PLAT soudé en atelier contre la semelle
 *    intérieure du montant, côté bâtiment, à fleur des semelles intérieures ;
 *  - la tête du montant, arrêtée sous la lisse continue qui la tient, s'y
 *    boulonne par un plat de même nature.
 * Les plats ne demandent aucun perçage du montant : tout l'atelier est soudé, tout
 * le chantier est boulonné.
 */

/** Jeu entre une tôle et ce qu'elle longe (mm). */
const JEU = 10;
/** Deux plats plus proches que cela sur une même semelle n'en font qu'un : il faut passer la torche (mm). */
const ENTRE_DEUX_PLATS = 20;
/** Débord d'une platine de pied sous le dos du montant, côté vide : la place de son cordon (mm). */
const DEBORD_AU_VIDE = 10;
/** Recouvrement du plat de tête sur le montant, pour ses cordons (mm). */
const RECOUVREMENT = 60;

interface Facade {
  /** Normale au plan de façade, tournée vers l'intérieur du bâtiment. */
  readonly interieur: Vec3;
}

export function attachesDeChevetres(
  p: ProjectParams,
  members: readonly Member[],
  plates: Plate[],
  ajouter: (memberId: string, h: Hole[]) => void,
): void {
  const montants = members.filter((m) => m.role === 'chevetre' && Math.abs(memberFrame(m).ax.z) > 0.99);
  if (montants.length === 0) return;
  const horizontales = members.filter(
    (m) => (m.role === 'lisse' || m.role === 'chevetre') && Math.abs(memberFrame(m).ax.z) < 0.01,
  );
  const poteaux = members.filter((m) => m.role === 'poteau');
  const arrivees = arriveesDe(montants, horizontales);
  const bolt = p.connections.secondaryBolt;
  const d0 = holeDiameter(bolt);
  const pince = Math.max(2 * d0, minEdgeDistance(bolt));
  const entraxe = entraxeDesBoulons(bolt);
  const t = p.connections.gusset.thickness;

  for (const mo of montants) {
    const f = memberFrame(mo);
    const signe = versLInterieur(mo, poteaux);
    const facade: Facade = { interieur: scale(f.az, signe) };
    const ext = etendue(mo.profileId);
    const faceInterieure = signe > 0 ? ext.zMax : -ext.zMin;

    plates.push(piedDeMontant(p, mo));

    let hautDesPlats = -Infinity;
    for (const groupe of parPlat(arrivees.get(mo) ?? [])) {
      const pl = platLateral(mo, groupe, facade, faceInterieure, { pince, entraxe, d0, t, bolt });
      if (!pl) continue;
      plates.push(pl.plat);
      for (const [id, trous] of pl.trous) ajouter(id, trous);
      hautDesPlats = Math.max(hautDesPlats, pl.plat.origin.z + Math.max(...pl.plat.outline.map((q) => q.z)));
    }

    // Tête : la lisse continue juste au-dessus, qui passe au droit du montant.
    const tete = mo.end.z;
    for (const r of horizontales.filter((x) => x.role === 'lisse')) {
      if (!memePlan(r, mo, facade.interieur)) continue;
      const fr = memberFrame(r);
      const er = etendue(r.profileId);
      const vert = (y: number): number => r.start.z + fr.ay.z * y;
      const bas = Math.min(vert(er.yMin), vert(er.yMax));
      // Au-dessus de la tête, au jeu près — un U de pignon est retourné : sa rive
      // basse n'est pas toujours sa plus grande demi-largeur.
      if (bas < tete + JEU - 2 || bas > tete + JEU + 40) continue;
      const s = dot(sub(mo.start, r.start), fr.ax);
      const l = Math.hypot(r.end.x - r.start.x, r.end.y - r.start.y);
      if (s < 0 || s > l) continue;
      // Le plat de tête s'arrête au-dessus des plats latéraux : un linteau juste
      // sous la tête du montant a le sien à quelques centimètres.
      const pied = Math.max(mo.end.z - RECOUVREMENT, hautDesPlats + 5);
      const pl = platDeTete(mo, r, pied, facade, faceInterieure, { pince, entraxe, d0, t, bolt });
      plates.push(pl.plat);
      ajouter(r.id, pl.trous);
      break;
    }
  }
}

/** Un poteau à plus que cela du plan d'une façade n'en est pas (mm). */
const HORS_FACADE = 1000;

/**
 * De quel côté du montant est le bâtiment, selon sa hauteur de section : celui du poteau le plus
 * proche qui n'est pas dans sa façade.
 *
 * ⚠ Compté depuis le milieu de la trame, ce côté s'inversait dès que la main menait le bâtiment
 * ailleurs : les plats des lisses passaient devant le montant, là où se pose le bardage.
 */
function versLInterieur(mo: Member, poteaux: readonly Member[]): 1 | -1 {
  const { az } = memberFrame(mo);
  let cote: 1 | -1 = 1;
  let dMin = Infinity;
  for (const po of poteaux) {
    const d = sub(po.start, mo.start);
    const devant = dot(d, az);
    const loin = Math.hypot(d.x, d.y);
    if (Math.abs(devant) > HORS_FACADE && loin < dMin) [cote, dMin] = [devant > 0 ? 1 : -1, loin];
  }
  return cote;
}

/**
 * Même façade : leurs axes sont dans le même plan, à l'écart près entre les centres de gravité
 * d'un Z et d'un U de même hauteur.
 */
const memePlan = (h: Member, mo: Member, normale: Vec3): boolean => Math.abs(dot(sub(h.start, mo.start), normale)) <= 10;

/**
 * Les abouts de lisses, de linteau et de traverse basse qui arrivent sur chaque montant.
 *
 * ⚠ Un about n'est reçu que par UN montant, le plus proche. Copié à la main à quelques centimètres
 * du sien, un montant en recevait une seconde attache, du même nom, et la lisse quatre trous pour
 * deux boulons.
 */
function arriveesDe(montants: readonly Member[], horizontales: readonly Member[]): ReadonlyMap<Member, readonly Arrivee[]> {
  const portees = montants.map((mo) => {
    const ext = etendue(mo.profileId);
    return { mo, f: memberFrame(mo), portee: Math.max(-ext.yMin, ext.yMax) + JEU + 15 };
  });
  const out = new Map<Member, Arrivee[]>();
  for (const h of horizontales) {
    for (const bout of ['start', 'end'] as const) {
      const e = h[bout];
      let recu: { readonly mo: Member; readonly le: number } | null = null;
      for (const { mo, f, portee } of portees) {
        if (!memePlan(h, mo, f.az) || e.z < mo.start.z || e.z > mo.end.z) continue;
        const le = dot(sub(e, mo.start), f.ay);
        if (Math.abs(le) <= Math.min(portee, recu ? Math.abs(recu.le) - 1e-6 : Infinity)) recu = { mo, le };
      }
      if (!recu) continue;
      // Hauteur : celle de la semelle de la pièce, entre ses rives.
      const eh = etendue(h.profileId);
      const rives = [eh.yMin, eh.yMax].map((y) => e.z + memberFrame(h).ay.z * y);
      const a: Arrivee = { h, bout, cote: recu.le >= 0 ? 1 : -1, zBas: Math.min(...rives), zHaut: Math.max(...rives) };
      out.set(recu.mo, [...(out.get(recu.mo) ?? []), a]);
    }
  }
  return out;
}

/** Étendue d'une section dans son repère (mm). */
function etendue(profil: string): { yMin: number; yMax: number; zMin: number; zMax: number } {
  const o = sectionOutline(getProfile(profil), 1).outer;
  return {
    yMin: Math.min(...o.map((q) => q.y)),
    yMax: Math.max(...o.map((q) => q.y)),
    zMin: Math.min(...o.map((q) => q.z)),
    zMax: Math.max(...o.map((q) => q.z)),
  };
}

/** Milieu de l'aile tournée vers l'intérieur, dans sa section : là où passe le boulon. */
function aileInterieure(m: Member, facade: Facade, bolt: BoltSpec): { y: number; z: number } {
  const pr = getProfile(m.profileId);
  const f = memberFrame(m);
  const s = Math.sign(dot(f.az, facade.interieur)) || 1;
  const aile = ailesBoulonnees(pr, bolt)[s > 0 ? 0 : 1];
  return aile ? { y: aile.ys[0] as number, z: aile.z } : { y: 0, z: (s * pr.h) / 2 };
}

/** Un about de pièce horizontale qui arrive sur le montant. */
interface Arrivee {
  readonly h: Member;
  readonly bout: 'start' | 'end';
  /** Côté du montant, selon son axe y. */
  readonly cote: 1 | -1;
  readonly zBas: number;
  readonly zHaut: number;
}

/**
 * Regroupe les abouts qu'un même plat reçoit.
 *
 * ⚠ Une lisse coupée autour du montant y arrive DES DEUX CÔTÉS à la même hauteur, et
 * une lisse voisine d'un linteau à quelques centimètres de lui : deux plats auraient
 * occupé la même semelle. Un seul plat de continuité les reçoit.
 */
function parPlat(arrivees: readonly Arrivee[]): Arrivee[][] {
  const groupes: Arrivee[][] = [];
  let haut = -Infinity;
  for (const a of [...arrivees].sort((x, y) => x.zBas - y.zBas)) {
    const dernier = groupes[groupes.length - 1];
    if (dernier && a.zBas < haut + ENTRE_DEUX_PLATS) dernier.push(a);
    else groupes.push([a]);
    haut = Math.max(haut, a.zHaut);
  }
  return groupes;
}

function platLateral(
  mo: Member,
  arrivees: readonly Arrivee[],
  facade: Facade,
  faceInterieure: number,
  c: { pince: number; entraxe: number; d0: number; t: number; bolt: ProjectParams['connections']['secondaryBolt'] },
): { plat: Plate; trous: Map<string, Hole[]> } | null {
  const f = memberFrame(mo);
  const ext = etendue(mo.profileId);
  const premiere = arrivees[0] as Arrivee;
  const zBas = Math.min(...arrivees.map((a) => a.zBas));
  // Au millimètre depuis sa rive basse.
  const hauteur = auDessus(Math.max(...arrivees.map((a) => a.zHaut)) - zBas);
  // Un seul côté : le plat part de la rive opposée de la semelle du montant.
  const dUnCote = arrivees.every((a) => a.cote === premiere.cote);
  const u = scale(f.ay, dUnCote ? premiere.cote : 1);
  let uMin = dUnCote ? (premiere.cote > 0 ? ext.yMin : -ext.yMax) : Infinity;
  let uMax = -Infinity;
  const id =
    arrivees.length === 1
      ? `${premiere.h.id}-AL${premiere.bout === 'start' ? 0 : 1}`
      : `${mo.id}-ALC${auMillimetre(zBas - mo.start.z)}`; // depuis son pied : relevé avec tout le bâtiment, il garde son nom
  const trous = new Map<string, Hole[]>();
  const boulonsDuPlat: { u: number; z: number }[] = [];
  for (const a of arrivees) {
    const fh = memberFrame(a.h);
    const e = a.bout === 'start' ? a.h.start : a.h.end;
    const l = Math.hypot(a.h.end.x - a.h.start.x, a.h.end.y - a.h.start.y);
    const sens = dot(u, f.ay) * a.cote; // +1 si la pièce est du côté des u croissants
    const uE = dot(sub(e, mo.start), u);
    const us = [uE + sens * c.pince, uE + sens * (c.pince + c.entraxe)];
    if (l < c.pince + c.entraxe + c.pince + 10) return null;
    for (const ub of us) {
      uMin = Math.min(uMin, ub - c.pince);
      uMax = Math.max(uMax, ub + c.pince);
    }
    const aile = aileInterieure(a.h, facade, c.bolt);
    const zBoulon = e.z + fh.ay.z * aile.y;
    const versInterieur = a.bout === 'start' ? 1 : -1;
    trous.set(
      a.h.id,
      us.map((ub) => hole((a.bout === 'start' ? 0 : l) + versInterieur * Math.abs(ub - uE), aile, c.bolt, 'z', 'aile', id)),
    );
    for (const ub of us) boulonsDuPlat.push({ u: ub, z: zBoulon });
  }
  // Compté depuis sa rive, posée sur celle du montant : le plat et ses trous se tracent
  // au millimètre. Arrondi à 5 mm et recentré, il débordait la semelle de 1,2 mm.
  const longueur = auDessus(uMax - uMin);
  const uMil = uMin + longueur / 2;
  const zMil = zBas + hauteur / 2;
  const plan = add(v3(mo.start.x, mo.start.y, 0), scale(facade.interieur, faceInterieure + c.t / 2));
  const premierRole = premiere.h.role === 'lisse' ? 'lisse' : 'chevêtre';
  return {
    plat: {
      id,
      kind: 'attache-lisse',
      grade: mo.grade,
      thickness: c.t,
      outline: contourDuPlat(arrivees, dot(u, f.ay) * ext.yMin - uMil, dot(u, f.ay) > 0 ? -1 : 1, { zMil, longueur, hauteur }),
      holes: boulonsDuPlat.map((b) => ({ at: { y: b.u - uMil, z: b.z - zMil }, d: c.d0 })),
      pairedWith: null,
      porteur: mo.id,
      origin: add(add(plan, scale(u, uMil)), scale(EZ, zMil)),
      u,
      v: EZ,
      mark: '',
      position:
        arrivees.length > 1
          ? `plat de continuité de ${premierRole}, soudé sur le montant — ${mo.position}`
          : `plat d’attache de ${premierRole}, soudé sur le montant — ${mo.position}`,
    },
    trous,
  };
}

/**
 * Contour du plat, dans son repère : un rectangle, entaillé là où il dépasserait dans le vide.
 *
 * ⚠ Une lisse à la hauteur du linteau descend plus bas que lui. Le plat qui les reçoit tous
 * deux, laissé rectangulaire, entrait de 47 mm dans l'angle du passage. Au-delà du dos du
 * montant, il n'a que la hauteur de ce qui arrive de ce côté-là.
 */
function contourDuPlat(
  arrivees: readonly Arrivee[],
  dos: number,
  versLeVide: 1 | -1,
  c: { zMil: number; longueur: number; hauteur: number },
): { y: number; z: number }[] {
  const [b, h] = [c.longueur / 2, c.hauteur / 2];
  const duVide = arrivees.filter((a) => a.h.role === 'chevetre');
  if (duVide.length === 0) return rectangle(c.longueur, c.hauteur);
  /** Altitude ramenée au plat, à un nombre entier de millimètres de sa rive basse. */
  const cale = (z: number): number => Math.min(h, Math.max(-h, auMillimetre(z - c.zMil + h) - h));
  const bas = cale(Math.min(...duVide.map((a) => a.zBas)));
  const haut = cale(Math.max(...duVide.map((a) => a.zHaut)));
  if (haut - bas > c.hauteur - 1) return rectangle(c.longueur, c.hauteur);
  const bout = versLeVide * b;
  const tour = (
    [
      [-bout, -h],
      [dos, -h],
      [dos, bas],
      [bout, bas],
      [bout, haut],
      [dos, haut],
      [dos, h],
      [-bout, h],
    ] as const
  ).map(([y, z]) => ({ y, z }));
  // Le chevêtre affleure en haut ou en bas : l'entaille n'y a pas de côté.
  const voisin = (k: number): { y: number; z: number } => tour[(k + tour.length) % tour.length] as { y: number; z: number };
  const pts = tour.filter((q, k) => {
    const [a, d] = [voisin(k - 1), voisin(k + 1)];
    return Math.abs((q.y - a.y) * (d.z - a.z) - (q.z - a.z) * (d.y - a.y)) > 0.5;
  });
  return versLeVide > 0 ? pts : pts.reverse();
}

function platDeTete(
  mo: Member,
  r: Member,
  pied: number,
  facade: Facade,
  faceInterieure: number,
  c: { pince: number; entraxe: number; d0: number; t: number; bolt: ProjectParams['connections']['secondaryBolt'] },
): { plat: Plate; trous: Hole[] } {
  const f = memberFrame(mo);
  const fr = memberFrame(r);
  const ext = etendue(mo.profileId);
  const er = etendue(r.profileId);
  // Centré sur la semelle du montant, assez large pour deux boulons côte à côte.
  const milieu = (ext.yMin + ext.yMax) / 2;
  const largeur = Math.ceil(Math.max(ext.yMax - ext.yMin, c.entraxe + 2 * c.pince) / 10) * 10;
  const zs = [er.yMin, er.yMax].map((y) => r.start.z + fr.ay.z * y);
  const zHaut = Math.max(...zs);
  const hauteur = enDessous(zHaut - pied);
  const zMil = zHaut - hauteur / 2;
  const aile = aileInterieure(r, facade, c.bolt);
  const zBoulon = r.start.z + fr.ay.z * aile.y;
  const plan = add(v3(mo.start.x, mo.start.y, 0), scale(facade.interieur, faceInterieure + c.t / 2));
  const origine = add(add(plan, scale(f.ay, milieu)), scale(EZ, zMil));
  const id = `${mo.id}-ALT`;
  const sCentre = dot(sub(add(mo.start, scale(f.ay, milieu)), r.start), fr.ax);
  const signe = Math.sign(dot(fr.ax, f.ay)) || 1;
  const decalages = [-c.entraxe / 2, c.entraxe / 2];
  return {
    plat: {
      id,
      kind: 'attache-lisse',
      grade: mo.grade,
      thickness: c.t,
      outline: rectangle(largeur, hauteur),
      holes: decalages.map((dy) => ({ at: { y: dy, z: zBoulon - zMil }, d: c.d0 })),
      pairedWith: null,
      porteur: mo.id,
      origin: origine,
      u: f.ay,
      v: EZ,
      mark: '',
      position: `plat de tête de montant, soudé sur le montant, boulonné sur la lisse — ${mo.position}`,
    },
    trous: decalages.map((dy) => hole(sCentre + signe * dy, aile, c.bolt, 'z', 'aile', id)),
  };
}

/**
 * Platine de pied d'un montant : deux tiges d'ancrage le long de la façade, du
 * diamètre des tiges de poteaux, TOUTES DEUX du côté du bardage.
 *
 * ⚠ Elles encadraient la section : au pied d'un portail, l'une sortait du sol à 61 mm
 * dans le passage. La première se loge contre l'âme, entre les semelles.
 */
function piedDeMontant(p: ProjectParams, mo: Member): Plate {
  const f = memberFrame(mo);
  const ext = etendue(mo.profileId);
  const { bolt, dTrou } = tigeDAncrage(p.connections.columnBase);
  const pince = Math.max(1.5 * dTrou, minEdgeDistance(bolt));
  // Depuis la face tournée vers le vide, au millimètre : c'est d'elle que l'assembleur la pose.
  const premiere = Math.ceil(matiereAMiHauteur(mo.profileId) + 1.25 * bolt.d + 5);
  // Même pince aux deux bouts : montants de gauche et de droite se scellent pareil.
  const bord = Math.max(premiere + DEBORD_AU_VIDE, Math.ceil(pince));
  const longueur = Math.ceil((2 * bord + 3 * dTrou) / 10) * 10;
  const centre = longueur / 2 - DEBORD_AU_VIDE;
  const ep = EPAISSEUR_PIED_POTELET;
  return {
    id: `${mo.id}-PLP`,
    kind: 'platine-pied',
    grade: mo.grade,
    thickness: ep,
    outline: rectangle(longueur, Math.ceil((ext.zMax - ext.zMin + 30) / 10) * 10),
    holes: [-1, 1].map((cote) => ({ at: { y: cote * (longueur / 2 - bord), z: 0 }, d: dTrou })),
    pairedWith: null,
    porteur: mo.id,
    origin: add(add(mo.start, scale(f.ax, -ep / 2)), scale(f.ay, ext.yMin + centre)),
    u: f.ay,
    v: f.az,
    mark: '',
    position: `pied de montant de chevêtre — ${mo.position}`,
  };
}

/** Jusqu'où va l'acier à mi-hauteur de la section, depuis sa face tournée vers le vide : l'âme (mm). */
function matiereAMiHauteur(profil: string): number {
  const pr = getProfile(profil);
  if (pr.shape === 'I') return (pr.b + pr.tw) / 2;
  if (pr.shape === 'U') return pr.tw;
  return pr.shape === 'C' ? pr.t : pr.b;
}

/**
 * Cordons d'un plat d'attache sur son montant : le long des bords de la zone où
 * il recouvre la semelle — ses bords haut et bas pour un plat d'about de lisse,
 * les rives de la semelle pour un plat de tête.
 */
export function cordonsDAttache(
  pl: Plate,
  mo: Member,
): { longueur: number; aretes: { a: Vec3; b: Vec3; dehors: Vec3 }[] } {
  const f = memberFrame(mo);
  const ext = etendue(mo.profileId);
  const u = normalize(pl.u);
  const ys = pl.outline.map((q) => q.y);
  const zs = pl.outline.map((q) => q.z);
  // Semelle du montant dans le repère du plat.
  const centre = dot(sub(add(mo.start, scale(f.ay, 0)), pl.origin), u);
  const k = dot(f.ay, u);
  const [a, b] = [centre + k * ext.yMin, centre + k * ext.yMax].sort((x, y) => x - y) as [number, number];
  const y0 = Math.max(Math.min(...ys), a);
  const y1 = Math.min(Math.max(...ys), b);
  const zMoBas = mo.start.z - pl.origin.z;
  const zMoHaut = mo.end.z - pl.origin.z;
  const z0 = Math.max(Math.min(...zs), zMoBas);
  const z1 = Math.min(Math.max(...zs), zMoHaut);
  // Face arrière du plat : celle qui est plaquée sur la semelle du montant.
  const n = crossDir(pl);
  const dos = scale(n, (Math.sign(dot(n, sub(mo.start, pl.origin))) || 1) * (pl.thickness / 2));
  const point = (y: number, z: number): Vec3 => add(add(add(pl.origin, scale(u, y)), scale(EZ, z)), dos);
  if (z0 <= Math.min(...zs) + 0.5 && z1 >= Math.max(...zs) - 0.5) {
    // Plat entièrement dans la hauteur du montant : ses bords haut et bas.
    return {
      longueur: y1 - y0,
      aretes: [
        { a: point(y0, z1), b: point(y1, z1), dehors: EZ },
        { a: point(y0, z0), b: point(y1, z0), dehors: scale(EZ, -1) },
      ],
    };
  }
  return {
    longueur: z1 - z0,
    aretes: [
      { a: point(a, z0), b: point(a, z1), dehors: scale(u, -1) },
      { a: point(b, z0), b: point(b, z1), dehors: u },
    ],
  };
}

/** Normale du plat, u × v. */
function crossDir(pl: Plate): Vec3 {
  const u = normalize(pl.u);
  const v = normalize(pl.v);
  return v3(u.y * v.z - u.z * v.y, u.z * v.x - u.x * v.z, u.x * v.y - u.y * v.x);
}
