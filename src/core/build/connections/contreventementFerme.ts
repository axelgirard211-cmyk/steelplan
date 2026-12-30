import { getProfile } from '../../catalog/index';
import type { LProfile } from '../../catalog/types';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { gorgeUsuelle } from '../../geometry/weld';
import { cross, dot, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import { entraxeDesBoulons, holeDiameter, minEdgeDistance } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { hauteurDuDessus } from '../sensDesSections';
import type { Plate } from '../types';
import { longueurDeFente, type Disposition } from './contreventement';
import { trusquinage } from './goussets';

/**
 * POUTRE AU VENT SUR FERMES EN CORNIÈRES DOUBLES.
 *
 * ⚠ Sur une ferme, les tubes ne s'attachaient à rien : faute d'âme où souder un
 * gousset, ils s'arrêtaient sous l'arbalétrier, dans le treillis, leurs abouts
 * plantés dans les diagonales.
 *
 * Les deux brins d'une croix se croisent au milieu de la travée : ils doivent
 * passer l'un au-dessus de l'autre, d'un diamètre au moins. L'arbalétrier leur offre deux niveaux :
 *  - en HAUT, un gousset soudé à plat sous l'aile couchée, par le bout de l'aile et par le fond ;
 *  - en BAS, un gousset soudé debout contre l'aile dressée, qui descend le long des goussets de
 *    nœud, entre leurs écrous et son bout.
 *
 * ⚠ Un gousset debout juste sous l'aile couchée a un de ses cordons au fond d'une fente de deux
 * centimètres : la torche n'y entre pas. Et le brin du bas pendait à une tôle de 15 à 40 mm
 * boulonnée sous l'aile : il fallait percer l'arbalétrier pour elle, et couper le treillis plus
 * court pour ses écrous.
 *
 * Tout se compte depuis le TALON, qui est en haut, vers le bas : c'est de là que l'atelier trace.
 */

/** Un brin de la croix et le gousset qui le reçoit : distances du talon à leurs plans moyens (mm). */
interface Niveau {
  readonly tube: number;
  readonly gousset: number;
  readonly epaisseur: number;
}

/** Jeu entre une tôle et ce qu'elle longe sans y être fixée (mm). */
const JEU = 10;
/** Jeu mini entre les deux tubes, là où ils se croisent (mm) ; `JEU` quand il y a la place. */
const JEU_AU_CROISEMENT = 1;
/** Gousset le plus épais qu'on soude sous une aile (mm). */
const EPAISSEUR_MAXI = 30;

/** Jambe des cordons d'un gousset sur la cornière (mm). */
const jambe = (pr: LProfile, epaisseur: number): number => Math.SQRT2 * gorgeUsuelle(epaisseur, pr.t);

/**
 * Ce qu'un gousset soudé à plat recouvre de l'aile couchée (mm) : quatre épaisseurs au moins, en
 * laissant au cordon du fond une aile encore plate. Zéro s'il n'y a pas la place.
 */
function recouvrement(pr: LProfile, epaisseur: number): number {
  const mini = 4 * Math.min(epaisseur, pr.t);
  const place = pr.a2 - pr.t - pr.r - jambe(pr, epaisseur);
  const r = Math.min(5 * Math.floor(place / 5), Math.max(50, 5 * Math.ceil(mini / 5)));
  return r >= mini ? r : 0;
}

function niveaux(p: ProjectParams): { readonly haut: Niveau; readonly bas: Niveau | null } | null {
  if (!p.truss.enabled || !p.truss.doubleAngles || !p.bracing.roof.enabled) return null;
  const pr = getProfile(p.truss.topChordProfile);
  if (pr.shape !== 'L') return null;
  const { thickness: t, bolt } = p.connections.gusset;
  const D = getProfile(p.bracing.roof.profile).h;
  const cle = (0.75 * bolt.d) / Math.cos(Math.PI / 6) + 2;
  const ligne = trusquinage(pr, bolt);

  // Le brin du haut reste sous les pannes : au-dessus de l'arbalétrier, il n'a que la hauteur des échantignolles.
  const { purlins } = p.secondary;
  const { purlinCleat } = p.connections;
  const libre = !purlins.enabled ? Infinity : purlinCleat.enabled ? getProfile(purlinCleat.profile).h : 0;
  const plafond = 5 + D / 2 - libre;

  /*
   * En haut, le plat du tube se boulonne sous son gousset. Dessus, s'il faut écarter davantage les
   * deux brins : il s'arrête alors avant le bout de l'aile. Et quand les pannes posent à même
   * l'aile, un gousset plus épais descend le tube.
   */
  const epais = Math.max(t, 5 * Math.ceil((plafond - pr.t - t / 2) / 5));
  const hauts: readonly Niveau[] = [
    { tube: pr.t + epais + t / 2, gousset: pr.t + epais / 2, epaisseur: epais },
    { tube: pr.t - t / 2, gousset: pr.t + t / 2, epaisseur: t },
  ].filter((x) => x.epaisseur <= EPAISSEUR_MAXI && x.tube >= plafond && recouvrement(pr, x.epaisseur) > 0);

  // En bas : au plus près des écrous, au plus loin au bord de l'aile, son cordon compris.
  const auPlusBas = Math.floor(pr.a - jambe(pr, t) - t + 1e-6);
  const sous = (haut: Niveau): Niveau | null => {
    const face = Math.min(auPlusBas, Math.ceil(Math.max(ligne + cle, haut.tube + D + JEU - 1.5 * t)));
    const tube = face + 1.5 * t;
    return face < ligne + cle || tube - haut.tube < D + JEU_AU_CROISEMENT ? null : { tube, gousset: face + t / 2, epaisseur: t };
  };

  for (const haut of hauts) {
    const bas = p.bracing.roof.shape === 'croix' ? sous(haut) : null;
    if (bas || p.bracing.roof.shape !== 'croix') return { haut, bas };
  }
  return null;
}

/** Écart des deux brins de la croix à l'axe de l'arbalétrier (mm), selon la normale au versant. */
export function niveauxSurFerme(p: ProjectParams): { readonly dessus: number; readonly dessous: number | null } | null {
  const n = niveaux(p);
  const pr = getProfile(p.truss.topChordProfile);
  if (!n || pr.shape !== 'L') return null;
  return { dessus: pr.cz - n.haut.tube, dessous: n.bas && pr.cz - n.bas.tube };
}

/** Du plan de la ferme au bout de la plus large de ses ailes (mm). */
function demiLargeurDeFerme(p: ProjectParams): number {
  const { topChordProfile, diagonalProfile, postProfile } = p.truss;
  const largeurs = [topChordProfile, diagonalProfile, postProfile].map((id) => {
    const pr = getProfile(id);
    // Une cornière se plaque sur le gousset de nœud ; les autres profils sont centrés sur lui.
    return pr.shape === 'L' ? p.connections.gusset.thickness / 2 + pr.a2 : Math.max(...sectionOutline(pr, 1).outer.map((q) => Math.abs(q.y)));
  });
  return Math.max(...largeurs);
}

/**
 * Où passe un tube que l'arbalétrier ne peut pas recevoir : sous lui, et arrêté avant le treillis.
 *
 * ⚠ C'est le milieu de la croix qui passait dessous : son brin du haut, écarté d'un demi-diamètre,
 * rentrait dans la membrure. Et le tube s'arrêtait dans les ailes des montants.
 */
export function tubeSansAttache(p: ProjectParams, diagonale: Vec3): { readonly decalage: number; readonly recul: number } {
  const pr = getProfile(p.truss.topChordProfile);
  const D = getProfile(p.bracing.roof.profile).h;
  const a = normalize(diagonale);
  return {
    decalage: hauteurDuDessus('membrure-sup', pr) - pr.h - D - JEU - 5,
    recul: (demiLargeurDeFerme(p) + JEU + (D / 2) * Math.hypot(a.y, a.z)) / Math.abs(a.x),
  };
}

/**
 * Disposition d'une attache sur la cornière d'arbalétrier du côté du tube, ou
 * `null` si elle ne peut pas la recevoir.
 *
 * @param travail point de l'AXE de la cornière au droit du nœud
 */
export function dispositionSurCorniere(
  p: ProjectParams,
  appui: Member,
  travail: Vec3,
  a: Vec3,
  n: Vec3,
  decalage: number,
  diametreTube: number,
): Disposition | null {
  const pr = getProfile(appui.profileId);
  const lesDeux = niveaux(p);
  if (pr.shape !== 'L' || !lesDeux) return null;
  const f = memberFrame(appui);
  const versLeBas = dot(n, f.az);
  if (Math.abs(versLeBas) < 0.999) return null;
  const niveau = [lesDeux.haut, lesDeux.bas].find((x) => x && Math.abs(x.tube - pr.cz - Math.sign(versLeBas) * decalage) < 1);
  if (!niveau) return null;
  const e1 = f.ax;
  let e2 = normalize(cross(n, e1));
  if (dot(a, e2) < 0) e2 = scale(e2, -1);
  // La cornière du côté du tube : son aile couchée s'étend vers lui.
  if (dot(e2, f.ay) < 0.9) return null;
  const c1 = dot(a, e1);
  const c2 = dot(a, e2);
  if (c2 < 0.2 || Math.abs(dot(a, n)) > 1e-6) return null;

  const t = p.connections.gusset.thickness;
  const bolt = p.connections.gusset.bolt;
  const d0 = holeDiameter(bolt);
  const pince = Math.max(1.5 * d0, minEdgeDistance(bolt));
  const entraxe = entraxeDesBoulons(bolt);
  const largeurPlat = Math.ceil((diametreTube + 20) / 10) * 10;

  // Cotes selon e2 depuis l'axe de la cornière : l'aile dressée a son dos en −cy.
  const aPlat = niveau === lesDeux.haut;
  const obstacle = pr.a2 - pr.cy;
  const face = aPlat ? obstacle - recouvrement(pr, niveau.epaisseur) : pr.t - pr.cy;
  // À hauteur de l'aile couchée, le plat du tube s'arrête avant elle, et avant le cordon de son bout.
  const butee = niveau.tube < pr.t ? obstacle + jambe(pr, niveau.epaisseur) : face;
  // Le tube passe aussi à hauteur du treillis : il dégage les ailes des barres.
  const encombrement = demiLargeurDeFerme(p) - p.connections.gusset.thickness / 2 - pr.cy;

  const sTravail = dot(sub(travail, appui.start), e1);
  const axe = { y: 0, z: 0 };
  const s0 = fibreAbscissa(f, appui.start, appui.cutStart, axe);
  const s1 = fibreAbscissa(f, appui.start, appui.cutEnd, axe);
  const haut = Math.max(s0, s1) - sTravail - JEU;
  const bas = Math.min(s0, s1) - sTravail + JEU;

  const demiPlat = largeurPlat / 2;
  const mini = [0, (obstacle + 2 * d0) / c2, (butee + 5 + demiPlat * Math.abs(c1)) / c2 + pince];
  const maxi: number[] = [];
  if (Math.abs(c1) > 1e-6) {
    const vers = c1 > 0 ? haut : bas;
    const depuis = c1 > 0 ? bas : haut;
    const signe = Math.sign(c1);
    mini.push((depuis + signe * pince) / c1);
    mini.push(pince + (depuis + signe * demiPlat * c2) / c1);
    maxi.push((vers - signe * pince) / c1 - entraxe);
  }
  const lambda1 = arrondi5(Math.max(...mini));
  if (maxi.some((m) => lambda1 > m + 1e-6)) return null;
  const lambda2 = lambda1 + entraxe;
  const about = arrondi5(
    Math.max(lambda2 + Math.max(1.1 * pince + 5, 0.9 * bolt.d + 10), (encombrement + 5 + (diametreTube / 2) * Math.abs(c1)) / c2),
  );

  return {
    appui: appui.id,
    type: aPlat ? 'aile-couchee' : 'aile-dressee',
    travail,
    a,
    n,
    e1,
    e2,
    decalage,
    gousset: Math.sign(versLeBas) * (niveau.gousset - pr.cz),
    face,
    boulons: [lambda1, lambda2],
    about,
    fond: about + longueurDeFente(diametreTube),
    bout: lambda1 - pince,
    largeurPlat,
    epaisseur: t,
    epaisseurGousset: niveau.epaisseur,
    bolt,
    limites: [bas, haut],
  };
}

/** Le bout de l'aile couchée sous laquelle un gousset est soudé à plat, dans son repère (mm) ; `null` s'il est soudé par son bord. */
export function boutDeLAileSur(pl: Plate, appui: Member): number | null {
  const pr = getProfile(appui.profileId);
  if (pr.shape !== 'L') return null;
  const f = memberFrame(appui);
  const d = sub(pl.origin, appui.start);
  if (Math.abs(dot(d, f.az) + pr.cz - pr.t - pl.thickness / 2) > 0.5) return null;
  return pr.a2 - pr.cy - dot(d, f.ay);
}

function arrondi5(v: number): number {
  return Math.ceil(v / 5 - 1e-9) * 5;
}
