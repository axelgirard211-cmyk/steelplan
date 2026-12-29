import { getProfile } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import { sectionOutline, type Pt2 } from '../../geometry/section';
import { add, cross, dot, EX, scale, v3, type Vec3 } from '../../math/vec3';
import { systemeEnveloppe } from '../../model/enveloppe';
import { profilsEmployes } from '../../model/frame';
import { ridgeY, roofNormal, roofZ } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { versantDePannes, versantsDePannes, type CoteDeVersant } from '../../model/versants';
import { semelleInferieure } from '../connections/attaches';
import { dessusDuPorteur } from './commun';

/**
 * OÙ SONT LES PANNES : leurs lignes sur chaque versant, et celle de rive.
 *
 * Les positions sont ici, les barres dans `buildSecondary`. La couverture, le
 * portique et la ferme les lisent aussi : une seule écriture, sans quoi la
 * console s'arrêterait là où la panne n'est pas.
 */

type Cote = CoteDeVersant;

/**
 * Distance, suivant la normale au versant, de la ligne de toiture à l'axe des pannes (mm).
 *
 * ⚠ L'ÉCHANTIGNOLLE occupe sa propre hauteur entre la traverse et la panne.
 * L'oublier posait la panne à même la semelle supérieure de la traverse, et la
 * cornière d'attache — calée sous la panne — se retrouvait entièrement NOYÉE
 * dans la traverse. Rien ne le signalait : les longueurs, les perçages et les
 * masses restaient justes, seule la vue 3D montrait deux aciers occupant le
 * même volume.
 *
 * ⚠ L'axe d'une panne est son CENTRE DE GRAVITÉ, qui n'est à mi-hauteur que
 * pour une section symétrique. On empile donc depuis la face inférieure de sa
 * semelle — celle qui repose sur l'échantignolle —, et non depuis h/2.
 */
function reculDesPannes(p: ProjectParams): number {
  const panne = getProfile(p.secondary.purlins.profile);
  const dessous = -(semelleInferieure(panne)?.z ?? -panne.h / 2);
  return dessusDuPorteur(p) + getProfile(p.connections.purlinCleat.profile).h + dessous;
}

/**
 * Placement de la cornière d'attache sous une panne : son centre, relatif à
 * l'axe de la panne, et le sens de son axe.
 *
 * Hauteur : le dos de l'aile couchée au contact du dessous de panne.
 * Latéralement : le milieu de la partie plate de l'aile à l'aplomb des deux
 * boulons, qui encadrent l'âme de la panne. Le repère de la cornière est
 * retourné (son « haut » vers la traverse), d'où le signe.
 *
 * ⚠ TALON VERS L'AMONT des deux côtés du faîtage. La cornière n'est pas
 * symétrique : posée dans le même sens sur les deux versants, elle avait son
 * aile dressée vers l'amont à gauche et vers l'aval à droite — et le poteau de
 * gauche, sa sablière soudée en tête, n'était plus celui de droite. Côté droit,
 * elle est donc posée TÊTE-BÊCHE : même pièce, axe inversé.
 */
export function corniereSousPanne(p: ProjectParams, cote: Cote, up: Vec3): { readonly centre: Vec3; readonly sens: 1 | -1 } {
  const profil = getProfile(p.connections.purlinCleat.profile);
  const panne = getProfile(p.secondary.purlins.profile);
  const semelle = semelleInferieure(panne) ?? { z: -panne.h / 2, yCentre: 0 };
  const cz = profil.shape === 'L' ? profil.cz : profil.h / 2;
  const yBoulons = profil.shape === 'L' ? (-profil.cy + profil.t + profil.r + (profil.a2 - profil.cy)) / 2 : 0;
  const sens = cote === 'droite' ? -1 : 1;
  return {
    centre: add(scale(up, semelle.z - cz), scale(cross(up, EX), semelle.yCentre + sens * yBoulons)),
    sens,
  };
}

/**
 * Bout de l'aile dressée d'une échantignolle, dans le repère de sa section : ses deux
 * arêtes. C'est là qu'elle pose sur son porteur, et là que passe son cordon.
 */
export function boutDeLAileDressee(profil: Profile): readonly [Pt2, Pt2] {
  const contour = sectionOutline(profil, 1).outer;
  const z = Math.max(...contour.map((q) => q.z));
  const ys = contour.filter((q) => q.z > z - 0.01).map((q) => q.y);
  return [
    { y: Math.min(...ys), z },
    { y: Math.max(...ys), z },
  ];
}

/** Les mêmes arêtes sous une panne, relatives à son axe : `up` est le haut de la panne. */
export function piedSousPanne(p: ProjectParams, cote: Cote, up: Vec3): readonly Vec3[] {
  const { centre, sens } = corniereSousPanne(p, cote, up);
  const largeur = cross(up, EX);
  return boutDeLAileDressee(getProfile(p.connections.purlinCleat.profile)).map((q) =>
    add(centre, add(scale(largeur, -sens * q.y), scale(up, -q.z))),
  );
}

/** Saillie d'une lierne au-delà de l'âme : écrou, rondelle et deux filets (mm). */
export function saillieDeLierne(diametre: number): number {
  return 2.5 * diametre;
}

/** Où les liernes traversent la section d'une panne : plan de l'âme, et distance à l'axe des deux trous. */
export function passageDesLiernes(panne: Profile): { readonly yAme: number; readonly z: number } {
  // Plan de l'âme : au centre pour un I, décalé pour un Z ou un C dont l'âme
  // n'est pas sur le centre de gravité.
  return { yAme: panne.shape === 'Z' || panne.shape === 'C' ? -panne.cy + panne.t / 2 : 0, z: panne.h / 5 };
}

/* ------------------------------------------------------------------ */
/* Panne de rive                                                       */
/* ------------------------------------------------------------------ */

/** Ce qu'il advient du débord demandé, une fois le bardage posé. */
export interface RiveDeToiture {
  /** De l'axe du poteau au point de toiture de la panne de rive, en plan (mm) ; 0 : pas de panne de rive. */
  readonly panne: number;
  /** Jusqu'où va la pièce qui la porte, console ou arbalétrier prolongé, à son axe (mm) ; 0 : la tête du poteau y suffit. */
  readonly porteur: number;
  /** Rive extérieure de la panne et de ses attaches (mm depuis l'axe du poteau) ; 0 sans panne de rive. */
  readonly bord: number;
  /** « logee » : ramenée derrière le bardage ; « serree » : pas de place pour elle. */
  readonly place: 'aucune' | 'demandee' | 'logee' | 'serree' | 'devant';
  /** Débord à partir duquel la panne passerait devant le bardage (mm) ; `null` sans bardage. */
  readonly devantDes: number | null;
}

/** Jeu laissé entre l'acier de rive et le dos du bardage (mm). */
const JEU_BARDAGE = 10;
/** Entre deux échantignolles voisines : le passage de la torche et de la clé (mm). */
const PASSAGE = 50;
/** Ce qu'un cordon d'échantignolle prend de part et d'autre de son aile (mm). */
const CORDON = 8;
/** Plus courte console que l'on puisse souder à sa platine et boulonner (mm). */
const CONSOLE_MINI = 60;

const SANS_RIVE: RiveDeToiture = { panne: 0, porteur: 0, bord: 0, place: 'aucune', devantDes: null };

/**
 * LA PANNE DE RIVE ET CE QUI LA PORTE, face au bardage de long pan.
 *
 * ⚠⚠ Elle se posait au débord demandé sans regarder la façade. Sur le projet
 * livré, le dos du bac est à 360 mm de l'axe : la panne allait à 385, la console
 * à 418. Le bac était percé à chaque portique et sur toute la longueur.
 *
 * La panne reste donc DERRIÈRE le bardage, au plus près de lui, tant que le
 * débord demandé n'est pas assez grand pour la faire passer DEVANT, bardage et
 * jeu compris. Le débord saisi est un maximum : il n'a pas à être repris chaque
 * fois que le poteau ou la lisse change de hauteur.
 *
 * Un seul résultat pour les deux rives, celui de la plus exigeante : mêmes
 * consoles à gauche et à droite.
 */
export function riveDeToiture(p: ProjectParams): RiveDeToiture {
  const pu = p.secondary.purlins;
  if (!pu.enabled || !pu.eavePurlin || pu.eaveOverhang <= 0) return SANS_RIVE;
  const corniere = p.connections.purlinCleat;
  // ⚠ Plus loin que la panne, de la largeur de son échantignolle : arrêtée sous
  // l'axe, la console laissait en l'air la moitié de l'attache à souder.
  const appui = corniere.enabled ? getProfile(corniere.profile).b : 0;
  const { dedans, dehors } = emprisesEnRive(p);
  const ecartMini = (corniere.enabled ? getProfile(corniere.profile).b : getProfile(pu.profile).b) + PASSAGE;

  const poser = (voulue: number, jusque: (panne: number) => number, place: RiveDeToiture['place'], devantDes: number | null): RiveDeToiture => {
    const { panne, surLaTete } = horsDuJoint(p, voulue);
    const porteur = surLaTete ? 0 : jusque(panne);
    const console = p.frame.enabled && !surLaTete ? porteur - getProfile(p.frame.columnProfile).h / 2 - p.connections.rafterToColumn.thickness : Infinity;
    // Trop près de la panne posée sur le poteau, ou sans longueur pour sa console :
    // la couverture dépasse seule, ce que quelques décimètres de bac savent faire.
    return panne < ecartMini || console < CONSOLE_MINI
      ? { ...SANS_RIVE, place: 'serree', devantDes }
      : { panne, porteur, bord: panne + dehors, place, devantDes };
  };

  const b = p.enveloppe.bardage;
  const barde = b.enabled && p.secondary.rails.enabled && (b.longPanGauche || b.longPanDroit);
  const auBoutDeLAttache = (panne: number): number => panne + appui;
  if (!barde) return poser(pu.eaveOverhang, auBoutDeLAttache, 'demandee', null);

  const dos = dosDuBardageDeLongPan(p);
  const devantDes = auCinqSuperieur(dos + systemeEnveloppe(b.systeme).epaisseur + JEU_BARDAGE - dedans);
  if (pu.eaveOverhang >= devantDes) return poser(pu.eaveOverhang, auBoutDeLAttache, 'devant', devantDes);

  const loge = auCinqInferieur(dos - JEU_BARDAGE - dehors);
  // La coupe d'équerre avance la fibre haute de la console plus loin que son axe.
  const auBardage = auCinqInferieur(dos - JEU_BARDAGE - dessusDuPorteur(p) * penteMaximale(p));
  return poser(Math.min(pu.eaveOverhang, loge), (panne) => Math.min(auBoutDeLAttache(panne), auBardage), pu.eaveOverhang <= loge ? 'demandee' : 'logee', devantDes);
}

/**
 * La panne de rive, écartée du JOINT qui sépare le poteau de sa console : l'aile dressée de
 * son échantignolle, cordon compris, pose tout entière d'un côté ou de l'autre.
 *
 * ⚠ Les deux pièces voyagent séparément et se boulonnent au chantier. Soudée à cheval, la
 * cornière les liait à l'atelier ; soudée au bord, son cordon dépassait du joint et la console
 * ne plaquait plus. La panne recule donc jusqu'à la tête du poteau, qui la porte seule : la
 * console, dès lors, n'a plus rien à tenir.
 */
function horsDuJoint(p: ProjectParams, voulue: number): { panne: number; surLaTete: boolean } {
  if (!p.frame.enabled || !p.connections.purlinCleat.enabled) return { panne: voulue, surLaTete: false };
  const joints = profilsEmployes(p, 'poteau').map((id) => getProfile(id).h / 2);
  // Les deux arêtes de l'aile, vers l'extérieur, depuis le point de toiture de la panne.
  const pieds = rives(p).map((cote) => {
    const up = normaleEnRive(p, cote);
    const ys = piedSousPanne(p, cote, up).map((q) => (cote === 'gauche' ? -1 : 1) * (up.y * reculDesPannes(p) + q.y));
    return [Math.min(...ys) - CORDON, Math.max(...ys) + CORDON] as const;
  });
  let panne = voulue;
  for (;;) {
    const reculs = joints.flatMap((j) => pieds.filter(([a, b]) => panne + a < j && panne + b > j).map(([, b]) => j - b));
    if (reculs.length === 0) break;
    panne = auCinqInferieur(Math.min(...reculs));
  }
  return { panne, surLaTete: pieds.every(([, b]) => joints.every((j) => panne + b <= j)) };
}

/** Dos du bardage de long pan, depuis l'axe des poteaux : la semelle, puis la lisse (mm). */
function dosDuBardageDeLongPan(p: ProjectParams): number {
  return getProfile(p.frame.columnProfile).h / 2 + getProfile(p.secondary.rails.profile).h;
}

const auCinqInferieur = (x: number): number => Math.floor(x / 5) * 5;
const auCinqSuperieur = (x: number): number => Math.ceil(x / 5) * 5;

const rives = (p: ProjectParams): Cote[] => (p.grid.roofType === 'monopente' ? ['gauche'] : ['gauche', 'droite']);
const normaleEnRive = (p: ProjectParams, cote: Cote): Vec3 => {
  const n = roofNormal(p.grid, cote === 'gauche' ? 0 : p.grid.span);
  return v3(0, n.y, n.z);
};

/** Sinus de la pente la plus raide. */
const penteMaximale = (p: ProjectParams): number => Math.max(...rives(p).map((c) => Math.abs(normaleEnRive(p, c).y)));

/**
 * Emprise en plan de la panne de rive, de son échantignolle et de ses liernes :
 * la moindre et la plus grande distance vers l'extérieur, comptées depuis leur
 * point de toiture (mm). La pente les pousse dehors : elles sont posées au-dessus
 * de la traverse, suivant la normale au versant.
 */
function emprisesEnRive(p: ProjectParams): { dedans: number; dehors: number } {
  const y: number[] = [];
  const panne = getProfile(p.secondary.purlins.profile);
  const { enabled, profile } = p.connections.purlinCleat;
  const liernes = p.secondary.purlins.sagBars;
  for (const cote of rives(p)) {
    const vers = cote === 'gauche' ? -1 : 1;
    const up = normaleEnRive(p, cote);
    const largeur = cross(up, EX);
    const axe = scale(up, reculDesPannes(p));
    const poser = (profil: Profile, centre: Vec3, ay: Vec3, az: Vec3): void => {
      for (const q of sectionOutline(profil, 1).outer) y.push(vers * (centre.y + ay.y * q.y + az.y * q.z));
    };
    poser(panne, axe, largeur, up);
    if (enabled) {
      const c = corniereSousPanne(p, cote, up);
      poser(getProfile(profile), add(axe, c.centre), scale(largeur, -c.sens), scale(up, -1));
    }
    if (liernes.enabled) {
      const { yAme, z } = passageDesLiernes(panne);
      for (const s of [z, -z]) {
        const trou = axe.y + largeur.y * yAme + up.y * s;
        y.push(vers * trou + saillieDeLierne(liernes.diameter) * Math.abs(largeur.y) + (liernes.diameter / 2) * Math.abs(up.y));
      }
    }
  }
  return { dedans: Math.min(...y), dehors: Math.max(...y) };
}

/* ------------------------------------------------------------------ */
/* Lignes de pannes                                                    */
/* ------------------------------------------------------------------ */

/**
 * Abscisses transversales des pannes sur un versant, de la panne de rive au sommet.
 *
 * PANNE DE RIVE : quand la toiture déborde, la traverse est prolongée en
 * porte-à-faux et porte une panne à son extrémité, sinon le débord n'aurait
 * rien pour tenir.
 */
export function purlinStations(p: ProjectParams, cote: Cote): number[] {
  const rive = riveDeToiture(p).panne;
  const ys = versantDePannes(p, cote).pannes.map((l) => l.y);
  return rive > 0 ? [cote === 'gauche' ? -rive : p.grid.span + rive, ...ys] : ys;
}

/** Entraxe réel des pannes suivant le rampant (mm) ; sans préciser le versant, le plus grand des deux. */
export function purlinSpacing(p: ProjectParams, cote?: Cote): number {
  return cote ? versantDePannes(p, cote).entraxe : Math.max(...versantsDePannes(p).map((v) => v.entraxe));
}

/** Axe d'une panne : sa position transversale et son orientation de section. */
export interface PurlinAxis {
  /** Abscisse transversale du point de toiture correspondant (mm). */
  readonly station: number;
  /** Position de l'axe de la panne (mm). */
  readonly y: number;
  readonly z: number;
  /** Direction « haut de section » (normale au versant). */
  readonly up: Vec3;
  /** Vrai pour la panne faîtière, partagée par les deux versants. */
  readonly faitiere: boolean;
}

/**
 * Positions des axes de pannes, versant par versant. UNIQUE source de vérité :
 * les pannes et les liernes la consomment toutes les deux, ce qui garantit
 * qu'une lierne aboutit exactement sur l'axe de la panne qu'elle relie.
 *
 * La panne faîtière est décalée suivant la BISSECTRICE des deux versants — donc
 * à l'aplomb du faîtage sur une toiture symétrique — et non suivant la normale
 * d'un seul versant : sinon les dernières liernes des deux rampants ne feraient
 * pas la même longueur alors que la toiture est symétrique. Et son décalage est le
 * sien : voir `reculDeLaFaitiere`.
 */
export function purlinLines(p: ProjectParams): Map<'gauche' | 'droite', PurlinAxis[]> {
  const g = p.grid;
  const courant = reculDesPannes(p);
  const yFaitage = g.roofType === 'monopente' ? g.span : ridgeY(g);
  const cotes: ('gauche' | 'droite')[] =
    g.roofType === 'monopente' ? ['gauche'] : ['gauche', 'droite'];

  const out = new Map<'gauche' | 'droite', PurlinAxis[]>();
  for (const cote of cotes) {
    const lignes: PurlinAxis[] = [];
    for (const station of purlinStations(p, cote)) {
      const faitiere = g.roofType === 'bipente' && Math.abs(station - yFaitage) < 1;
      const nrm = faitiere ? normaleFaitage(p) : roofNormal(g, station);
      const recul = faitiere ? reculDeLaFaitiere(p) : courant;
      lignes.push({
        station,
        y: station + nrm.y * recul,
        z: roofZ(g, station) + nrm.z * recul,
        up: v3(0, nrm.y, nrm.z),
        faitiere,
      });
    }
    out.set(cote, lignes);
  }
  return out;
}

/**
 * Distance, suivant la bissectrice, du faîtage à l'axe de la panne faîtière (mm).
 *
 * ⚠ Ce n'est pas celle des autres pannes. L'aile dressée de l'échantignolle n'est pas à
 * l'aplomb du faîtage : elle tombe cinq centimètres plus loin, sur le versant qui
 * redescend. Au recul courant, elle restait en l'air — 4 mm à 10 %, un cordon
 * qu'aucun soudeur ne ferme — et, sur un toit raide, elle entrait dans la traverse.
 * La faîtière se pose donc là où la première arête de cette aile touche l'acier : le
 * plus haut des deux versants à son aplomb.
 */
function reculDeLaFaitiere(p: ProjectParams): number {
  const g = p.grid;
  const b = normaleFaitage(p);
  const versants = [roofNormal(g, ridgeY(g) - 1), roofNormal(g, ridgeY(g) + 1)].map((n) => v3(0, n.y, n.z));
  const [n0] = versants as [Vec3, Vec3];
  const pied = piedSousPanne(p, 'gauche', v3(0, b.y, b.z));
  const jusquauPied = Math.min(...pied.map((q) => Math.max(...versants.map((n) => dot(q, n)))));
  return (dessusDuPorteur(p) - jusquauPied) / (b.y * n0.y + b.z * n0.z);
}

/** Bissectrice des normales des deux versants, au faîtage. */
function normaleFaitage(p: ProjectParams): { y: number; z: number } {
  const g = p.grid;
  const yr = ridgeY(g);
  const a = roofNormal(g, yr - 1);
  const b = roofNormal(g, yr + 1);
  const s = { y: a.y + b.y, z: a.z + b.z };
  const n = Math.hypot(s.y, s.z);
  return { y: s.y / n, z: s.z / n };
}
