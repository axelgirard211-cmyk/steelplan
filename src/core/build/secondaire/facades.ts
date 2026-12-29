import { getProfile } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import { squareCut, type Member } from '../../geometry/member';
import { normalize, sub, v3, EX, EY, type Vec3 } from '../../math/vec3';
import { buildingLength, frameStations, ridgeHeight, ridgeY, roofNormal, roofZ } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { profilsDuPortique } from '../../model/frame';
import type { FaceOuverture } from '../../model/ouvertures';
import { minEdgeDistance } from '../../model/connections';
import { ailesBoulonnees, ligneDeTrace } from '../../model/trusquinage';
import { tieZ } from '../buildTruss';
import { dimensionsPlatineDeFaitage } from '../connections/platines';
import { releveDuPortique } from '../buildFrame';
import { axeDevantLAppui, barre, hauteurPorteur } from './commun';
import { pasDesLisses } from './niveaux';
import { intervallesInterrompus, lissesDeTravee, profilDeTete, soustraire } from './ouvertures';

/**
 * FAÇADES : lisses de bardage et potelets de pignon.
 *
 * Elles vivent à part des pannes parce qu'elles ne portent pas la même chose et
 * ne se posent pas de la même façon : une lisse est plaquée sur la FACE
 * EXTÉRIEURE du poteau, un potelet monte du sol jusqu'au rampant qu'il vient
 * buter. Les pannes, elles, reposent sur le DESSUS de la traverse.
 */

/** Nom des lisses qui tiennent la tête des montants d'une ouverture : elles portent plus que les autres. */
export const LISSE_DE_TETE = 'lisse de tête d’ouverture';

/** Un morceau de lisse, d'un appui à l'autre ou d'un appui à une ouverture. */
export interface TronconDeLisse {
  /** Travée de façade, et rang de la lisse dans la travée, depuis zéro. */
  readonly travee: number;
  readonly rang: number;
  readonly z: number;
  /** La lisse tient la tête des montants d'une ouverture. */
  readonly deTete: boolean;
  /** Étendue le long de la façade (mm). */
  readonly a: number;
  readonly b: number;
  /** Rang du morceau dans la travée, quand une ouverture l'y coupe en plusieurs ; sinon `null`. */
  readonly morceau: number | null;
}

/**
 * Les lisses d'une façade telles qu'elles se posent : travée par travée, coupées par les ouvertures.
 *
 * Celles du bâtiment, si elles sont demandées, et celles que les ouvertures réclament pour tenir la
 * tête de leurs montants (`lissesDeTravee`).
 *
 * ⚠ La maquette et le bardage la lisent tous les deux : une lisse de plus au pignon est un rang de
 * vis de plus.
 */
export function tronconsDeLisses(p: ProjectParams, face: FaceOuverture): TronconDeLisse[] {
  const appuis = face.startsWith('pignon') ? appuisDePignon(p) : frameStations(p.grid);
  return appuis.slice(1).flatMap((fin, travee) =>
    lissesDeTravee(p, face, appuis[travee] as number, fin).flatMap(({ z, deTete }, rang) =>
      soustraire(appuis[travee] as number, fin, intervallesInterrompus(p, face, z)).map(([a, b], i, bouts) => ({
        travee,
        rang,
        z,
        deTete,
        a,
        b,
        morceau: bouts.length > 1 ? i : null,
      })),
    ),
  );
}

/** Lisses de bardage, travée par travée ; rend leur entraxe réel. */
export function buildRails(p: ProjectParams, out: Member[]): number {
  const g = p.grid;
  const r = p.secondary.rails;
  /** Profil, nuance et nom d'un tronçon. */
  const piece = ({ rang, deTete, travee, morceau }: TronconDeLisse, ou: string) => ({
    profil: deTete ? profilDeTete(p) : r.profile,
    nuance: deTete ? p.ouvertures.grade : r.grade,
    position: `${deTete ? LISSE_DE_TETE : `lisse ${rang + 1}`} — ${ou}, travée ${travee + 1}` + (morceau === null ? '' : `, tronçon ${morceau + 1}`),
  });
  const id = (prefixe: string, c: number, t: TronconDeLisse): string => `${prefixe}-${c}${t.rang}-${t.travee}${t.morceau === null ? '' : `-${t.morceau}`}`;

  // Long pans : lisses filant selon X, de part et d'autre du bâtiment.
  // Plaquées sur la face extérieure des poteaux.
  for (const [c, face] of [
    [0, 'long-pan-gauche'],
    [1, 'long-pan-droit'],
  ] as const) {
    for (const t of tronconsDeLisses(p, face)) {
      const { profil, nuance, position } = piece(t, `long pan ${c === 0 ? 'gauche' : 'droit'}`);
      const axe = auTrusquin(profil, t.z, -1);
      const debord = debordDesLisses(p, face, profil);
      const yMur = c === 0 ? -debord : g.span + debord;
      out.push(barre(id('LI', c, t), 'lisse', profil, nuance, v3(t.a, yMur, axe), v3(t.b, yMur, axe), EY, position));
    }
  }

  // Pignons : lisses filant selon Y, arrêtées sous le rampant.
  //
  // ⚠ Elles se découpent sur les POTELETS, exactement comme les lisses de long
  // pan se découpent sur les portiques. Une lisse d'un seul tenant sur toute la
  // portée ne s'achète pas, ne se monte pas, et surtout ne tient pas : sa portée
  // de calcul serait celle du pignon entier au lieu de l'entraxe des potelets.
  /*
   * ⚠ Au pignon, la lisse se plaque sur la semelle des POTELETS, pas sur la
   * face d'un poteau de long pan : en travers du pignon, un poteau ne présente
   * que la demi-largeur de ses semelles. Elle reculait de la demi-hauteur du
   * poteau, comme en long pan, et flottait à 110 mm des poteaux d'angle et
   * à 140 mm des potelets, sans rien pour la tenir.
   */
  const L = buildingLength(g);
  for (const [c, face] of [
    [0, 'pignon-ouest'],
    [1, 'pignon-est'],
  ] as const) {
    for (const t of tronconsDeLisses(p, face)) {
      const { profil, nuance, position } = piece(t, `pignon ${c === 0 ? 'ouest' : 'est'}`);
      const axe = auTrusquin(profil, t.z, 1);
      const debord = debordDesLisses(p, face, profil);
      const xMur = c === 0 ? -debord : L + debord;
      // Aux angles, la lisse de pignon arrive sur un poteau qui ne lui
      // présente que les rives de ses semelles : une équerre la reçoit.
      for (const yAngle of [0, g.span]) {
        if (Math.abs((yAngle === 0 ? t.a : t.b) - yAngle) > 1) continue;
        out.push(equerreDAngle(p, c === 0 ? 0 : L, yAngle, axe, profil, appuiDesLisses(p, face), `ATL-${c}${t.rang}-${yAngle === 0 ? 'g' : 'd'}`));
      }
      out.push(barre(id('LIP', c, t), 'lisse', profil, nuance, v3(xMur, t.a, axe), v3(xMur, t.b, axe), EX, position));
    }
  }

  return r.enabled ? pasDesLisses(p) : 0;
}

/**
 * Altitude de l'axe d'une lisse demandée à `z`, décalée d'un demi-millimètre au plus pour que
 * le dos de son âme, d'où se tracent ses trous, tombe au millimètre : ceux du poteau y
 * tombent aussi. `vers` : +1 si ses ailes montent, −1 si elles descendent.
 */
function auTrusquin(profil: string, z: number, vers: 1 | -1): number {
  const dos = vers * ligneDeTrace(getProfile(profil)).y;
  return Math.round(z + dos) - dos;
}

/** Cornières des équerres d'angle : la plus courante, les plus grandes, puis les petites pour qui l'âme du poteau est tout près. */
const PROFILS_EQUERRE_ANGLE = ['L 80x80x8', 'L 100x100x10', 'L 120x120x12', 'L 150x150x15', 'L 200x200x20', 'L 70x70x7', 'L 60x60x6', 'L 50x50x5'] as const;
/** Ce qu'il faut d'aile sur la semelle du poteau pour y déposer ses cordons (mm). */
const RECOUVREMENT_EQUERRE = 30;

/**
 * La première dont l'aile, partie du nu de la lisse, porte franchement sur la semelle du
 * poteau sans entrer dans le congé de son âme.
 *
 * ⚠ Le nu des lisses de pignon s'éloigne avec la hauteur des potelets. Toujours en 80,
 * l'équerre flottait à côté d'un poteau IPE 400 pour des potelets en IPE 360, et butait
 * dans son âme pour des potelets en IPE 160.
 */
function profilDEquerre(poteau: Profile, appuiPignon: number): string {
  const [ame, tf] = poteau.shape === 'I' || poteau.shape === 'U' ? [poteau.tw / 2 + poteau.r, poteau.tf] : [0, 0];
  const possibles = PROFILS_EQUERRE_ANGLE.map((id) => ({ id, aile: getProfile(id).h }))
    .filter(({ aile }) => appuiPignon - aile >= ame && aile <= poteau.h - 2 * tf)
    .map(({ id, aile }) => ({ id, recouvre: poteau.b / 2 - (appuiPignon - aile) }));
  const mieux = possibles.find((x) => x.recouvre >= RECOUVREMENT_EQUERRE) ?? [...possibles].sort((x, y) => y.recouvre - x.recouvre)[0];
  return mieux?.id ?? 'L 50x50x5';
}

/**
 * Hauteur de l'équerre qui reçoit une lisse au pignon ouest (0) ou est (1), et son milieu
 * au-dessus de l'axe de la lisse (mm) : elle se centre sur les files de boulons de l'aile
 * plaquée, une, ou deux de part et d'autre de l'âme d'un I.
 */
export function equerreDeLisse(p: ProjectParams, profilLisse: string, pignon: 0 | 1): { readonly longueur: number; readonly milieu: number } {
  const bolt = p.connections.secondaryBolt;
  const files = ailesBoulonnees(getProfile(profilLisse), bolt)[pignon]?.ys ?? [0];
  const ecart = Math.max(...files) - Math.min(...files);
  return {
    longueur: Math.max(p.connections.purlinCleat.length, Math.ceil((ecart + 2 * minEdgeDistance(bolt)) / 10) * 10),
    milieu: files.reduce((a, y) => a + y, 0) / files.length,
  };
}

/**
 * ÉQUERRE DE LISSE D'ANGLE — soudée à l'intérieur de la semelle du poteau
 * d'angle, côté pignon, elle offre à la lisse de pignon une face où se boulonner.
 *
 * ⚠ La lisse de pignon arrive sur le poteau d'angle par le côté : elle ne voit
 * que les rives de ses deux semelles, sur lesquelles rien ne se boulonne. Sans
 * pièce entre les deux, la lisse ne tenait à rien à chaque angle du bâtiment.
 *
 * Disposition : le talon de la cornière au nu de la lisse, une aile plaquée
 * contre la lisse — on y boulonne —, l'autre contre la face intérieure de la
 * semelle intérieure du poteau — on l'y soude.
 */
function equerreDAngle(
  p: ProjectParams,
  xPignon: number,
  yAngle: number,
  zLisse: number,
  profilLisse: string,
  appuiPignon: number,
  id: string,
): Member {
  const prPoteau = getProfile(profilsDuPortique(p, true).poteau);
  const profil = profilDEquerre(prPoteau, appuiPignon);
  const pr = getProfile(profil);
  const { longueur, milieu } = equerreDeLisse(p, profilLisse, xPignon === 0 ? 0 : 1);
  const sx = xPignon === 0 ? -1 : 1; // côté extérieur du pignon
  const sy = yAngle === 0 ? 1 : -1; // vers l'intérieur du bâtiment
  const tf = prPoteau.shape === 'I' || prPoteau.shape === 'U' ? prPoteau.tf : 10;
  const cyL = pr.shape === 'L' ? pr.cy : pr.h / 2;
  const czL = pr.shape === 'L' ? pr.cz : pr.h / 2;
  // Talon : au nu de la lisse, contre la face intérieure de la semelle.
  const talon = v3(xPignon + sx * appuiPignon, yAngle + sy * (prPoteau.h / 2 - tf), 0);
  // Section : +z le long de l'aile boulonnée (vers l'axe du poteau, −sy·Y),
  // +y le long de l'aile soudée (vers l'âme, −sx·X).
  const axe = v3(talon.x - sx * cyL, talon.y - sy * czL, 0);
  // Hauteur : centrée sur les boulons.
  const zMilieu = zLisse + milieu;
  // Sens de l'axe choisi pour que (−sy·Y) × axe = −sx·X : le repère direct qui
  // pose les ailes de ce côté-là.
  const sz = sx * sy;
  return barre(
    id,
    'equerre',
    profil,
    p.secondary.rails.grade,
    v3(axe.x, axe.y, zMilieu - (sz * longueur) / 2),
    v3(axe.x, axe.y, zMilieu + (sz * longueur) / 2),
    v3(0, -sy, 0),
    `équerre de lisse d’angle — pignon ${xPignon === 0 ? 'ouest' : 'est'}, ${yAngle === 0 ? 'long pan gauche' : 'long pan droit'}`,
  );
}

/**
 * Abscisses transversales des potelets, réparties entre les deux poteaux.
 *
 * ⚠ En mode « nombre », `count` désigne le nombre de POTELETS et non le nombre
 * d'intervalles : demander 3 potelets doit en produire 3, répartis en 4 travées
 * de bardage. C'est pourquoi la répartition n'utilise pas `distribute` ici.
 */
export function gablePostStations(p: ProjectParams): number[] {
  const g = p.grid;
  const gp = p.secondary.gablePosts;
  const intervals =
    gp.mode === 'entraxe'
      ? Math.max(1, Math.ceil(g.span / Math.max(1, gp.spacing)))
      : Math.max(1, gp.count) + 1;
  return Array.from({ length: intervals - 1 }, (_, k) => ((k + 1) * g.span) / intervals);
}

/**
 * Ce sur quoi portent les lisses d'un pignon : ses poteaux d'angle, et les potelets POSÉS (mm).
 *
 * ⚠ Elles restaient coupées au droit de potelets qu'on n'avait pas demandés : les tronçons du
 * milieu ne tenaient à rien, et se vérifiaient sur un quart de leur vraie portée.
 */
export function appuisDePignon(p: ProjectParams): number[] {
  return [0, ...(p.secondary.gablePosts.enabled ? gablePostStations(p) : []), p.grid.span];
}

/**
 * Largeur de pignon que porte un potelet (mm) ; un poteau d'angle en porte la moitié.
 *
 * ⚠ Lue sur les potelets POSÉS, pas sur le seul champ « nombre » : en mode
 * entraxe, ce champ ne sert pas, et le calcul chargeait des potelets fictifs —
 * 3 par défaut — quand le pignon en portait 4 ou 5.
 */
export function entraxePotelets(p: ProjectParams): number {
  return p.grid.span / (appuisDePignon(p).length - 1);
}

/** Altitude de l'axe d'un potelet à sa tête, au pignon ouest (0) ou est (1) : sous la pièce qui porte la toiture. */
export function teteDePotelet(p: ProjectParams, y: number, pignon: 0 | 1): number {
  // Sous la traverse du PIGNON, qui peut être d'un autre profil que les courantes.
  const hPorteur = p.frame.enabled ? getProfile(profilsDuPortique(p, true).traverse).h : hauteurPorteur(p);
  // Le portique de pignon peut être relevé pour aligner le dessus de sa traverse.
  return plafondPignon(p, y, hPorteur) + releveDuPortique(p, pignon === 0 ? 0 : p.grid.nBays);
}

/**
 * De combien les potelets sortent de la file du pignon, pour présenter leur semelle aux lisses (mm).
 *
 * ⚠ Centrés sur la file, ils restaient en retrait des poteaux d'angle dès que ceux-ci ont les
 * semelles larges : 150 mm de la file à la rive d'un HEA 300, 120 à la semelle d'un IPE 240. Les
 * lisses passaient devant eux à 30 mm, sans un boulon pour les y tenir.
 */
export function deportDesPotelets(p: ProjectParams): number {
  return Math.max(0, appuiDesLisses(p, 'pignon-ouest') - getProfile(p.secondary.gablePosts.profile).h / 2);
}

export function buildGablePosts(p: ProjectParams, out: Member[]): void {
  const L = buildingLength(p.grid);
  const deport = deportDesPotelets(p);

  for (const [c, x] of [
    [0, 0 - deport],
    [1, L + deport],
  ] as const) {
    for (const [k, y] of gablePostStations(p).entries()) {
      const zHaut = teteDePotelet(p, y, c);
      if (zHaut <= 0) continue;
      out.push(
        potelet(p, `PT-${c}${k}`, v3(x, y, 0), v3(x, y, zHaut), y, `potelet ${k + 1} — pignon ${c === 0 ? 'ouest' : 'est'}`),
      );
    }
  }
}

/**
 * Potelet de pignon.
 *
 * Sa tête ne peut pas être sciée d'équerre : elle vient buter sous une traverse
 * INCLINÉE. On la coupe donc en biais, parallèlement au rampant, et on grugue
 * ses deux semelles sur la longueur du biais — seule l'âme porte, car une
 * semelle biseautée ne se soude pas proprement contre une semelle en pente.
 * Sous une ferme, l'entrait est horizontal et la coupe redevient droite.
 */
function potelet(
  p: ProjectParams,
  id: string,
  pied: Vec3,
  tete: Vec3,
  y: number,
  position: string,
): Member {
  const gpp = p.secondary.gablePosts;
  const axe = normalize(sub(tete, pied));
  /*
   * ⚠ INERTIE FORTE PERPENDICULAIRE AU PIGNON : l'âme est orientée selon X, de
   * sorte que le vent qui frappe le pignon fléchit le potelet autour de son axe
   * fort. Il était posé l'âme dans le plan du pignon — selon Y —, donc fléchi par
   * le vent autour de son axe FAIBLE, quand la vérification, elle, le comptait
   * sur son axe fort. Le calcul et le plan décrivaient deux pièces différentes,
   * et c'est celle du plan qui se serait montée : un IPE 240 travaillant sur une
   * inertie quinze fois plus petite que celle annoncée.
   */
  const base = barre(id, 'potelet', gpp.profile, gpp.grade, pied, tete, EX, position);
  if (p.truss.enabled) return base;
  // Sous les platines de faîtage, dont le bas est horizontal : tête d'équerre.
  if (sousLeFaitage(p, y)) return base;

  // Tête coupée suivant le rampant, sous la traverse : c'est sur la LARGEUR de
  // la semelle, désormais selon Y, que court la pente.
  const nrm = roofNormal(p.grid, y);
  return {
    ...base,
    cutEnd: { point: tete, normal: v3(0, nrm.y, nrm.z) },
    cutStart: squareCut(pied, axe, -1),
  };
}

/** Course verticale permise par les oblongs de l'attache de tête, de part et d'autre (mm). */
export function courseDeTete(p: ProjectParams): number {
  return p.secondary.gablePosts.courseTete;
}

/**
 * Jeu entre la tête d'un potelet et la traverse qui le coiffe (mm) : la course
 * de ses oblongs, plus 5 mm.
 *
 * ⚠ Le potelet ne PORTE pas la traverse : il lui transmet le vent, et la laisse
 * fléchir. Arrêté au contact, il reprenait la toiture du pignon dès la première
 * neige — et la vérification, qui ne lui donne que son poids propre, ne le savait
 * pas. Un jeu plus court que la course la rendrait inutile : la traverse
 * toucherait le potelet avant le bout des oblongs.
 */
export function jeuSousTraverse(p: ProjectParams): number {
  return courseDeTete(p) + 5;
}

/**
 * Face où se plaquent les lisses d'une façade, depuis l'axe de ce qui les porte
 * (mm) : la semelle extérieure des poteaux en long pan ; au pignon, la semelle
 * des potelets, ou la rive des poteaux d'angle.
 */
export function appuiDesLisses(p: ProjectParams, face: FaceOuverture): number {
  if (!face.startsWith('pignon')) return getProfile(p.frame.columnProfile).h / 2;
  return Math.max(
    p.secondary.gablePosts.enabled && gablePostStations(p).length > 0
      ? getProfile(p.secondary.gablePosts.profile).h / 2
      : 0,
    getProfile(profilsDuPortique(p, true).poteau).b / 2,
  );
}

/**
 * Distance de l'axe des lisses à celui des poteaux (long pan) ou des potelets
 * (pignon). ⚠ Une seule écriture : les chevêtres d'ouverture, donnés par leur
 * `profil`, se plaquent sur la même face, et le dessin des façades l'y retrouve.
 */
export function debordDesLisses(p: ProjectParams, face: FaceOuverture, profil = p.secondary.rails.profile, retourne = false): number {
  const versZ = (face === 'long-pan-gauche' || face === 'pignon-ouest') !== retourne;
  return appuiDesLisses(p, face) + axeDevantLAppui(profil, versZ ? 'avant' : 'arriere');
}

/**
 * Altitude sous laquelle un potelet doit s'arrêter : sous la traverse en âme
 * pleine, au jeu près, ou sous les platines de faîtage s'il est à leur aplomb ;
 * sous l'entrait de la ferme si c'est une ferme qui coiffe le pignon.
 */
function plafondPignon(p: ProjectParams, y: number, hPorteur: number): number {
  if (p.truss.enabled) {
    return tieZ(p.grid, p.truss, y) - getProfile(p.truss.bottomChordProfile).h / 2;
  }
  const nrm = roofNormal(p.grid, y);
  const sousTraverse = roofZ(p.grid, y) - (hPorteur / 2) / Math.max(0.1, nrm.z) - jeuSousTraverse(p);
  if (!sousLeFaitage(p, y)) return sousTraverse;
  const platine = dimensionsPlatineDeFaitage(p, profilsDuPortique(p, true).traverse);
  return Math.min(sousTraverse, ridgeHeight(p.grid) - platine.dessous - jeuSousTraverse(p));
}

/**
 * Le potelet est-il à l'aplomb des platines de faîtage ? Sa semelle, large de b,
 * les rencontre dès que son axe en est à moins de b/2 plus leur épaisseur.
 */
function sousLeFaitage(p: ProjectParams, y: number): boolean {
  if (!p.frame.enabled || p.grid.roofType === 'monopente') return false;
  const b = getProfile(p.secondary.gablePosts.profile).b;
  return Math.abs(y - ridgeY(p.grid)) < b / 2 + p.connections.ridge.thickness + jeuSousTraverse(p);
}
