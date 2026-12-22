import { getProfile } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import { sectionOutline } from '../../geometry/section';
import { add, cross, EX, scale, v3, type Vec3 } from '../../math/vec3';
import { systemeEnveloppe } from '../../model/enveloppe';
import { rafterLength, ridgeY, roofNormal, roofZ } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { distribute } from '../../model/secondary';
import { semelleInferieure } from '../connections/attaches';
import { dessusDuPorteur } from './commun';

/**
 * OÙ SONT LES PANNES : leurs lignes sur chaque versant, et celle de rive.
 *
 * Les positions sont ici, les barres dans `buildSecondary`. La couverture, le
 * portique et la ferme les lisent aussi : une seule écriture, sans quoi la
 * console s'arrêterait là où la panne n'est pas.
 */

type Cote = 'gauche' | 'droite';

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
  /** Jusqu'où va la pièce qui la porte, console ou arbalétrier prolongé, à son axe (mm). */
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

  const poser = (panne: number, porteur: number, place: RiveDeToiture['place'], devantDes: number | null): RiveDeToiture => {
    const console = p.frame.enabled ? porteur - getProfile(p.frame.columnProfile).h / 2 - p.connections.rafterToColumn.thickness : Infinity;
    // Trop près de la panne posée sur le poteau, ou sans longueur pour sa console :
    // la couverture dépasse seule, ce que quelques décimètres de bac savent faire.
    return panne < ecartMini || console < CONSOLE_MINI
      ? { ...SANS_RIVE, place: 'serree', devantDes }
      : { panne, porteur, bord: panne + dehors, place, devantDes };
  };

  const b = p.enveloppe.bardage;
  const barde = b.enabled && p.secondary.rails.enabled && (b.longPanGauche || b.longPanDroit);
  if (!barde) return poser(pu.eaveOverhang, pu.eaveOverhang + appui, 'demandee', null);

  const dos = dosDuBardageDeLongPan(p);
  const devantDes = auCinqSuperieur(dos + systemeEnveloppe(b.systeme).epaisseur + JEU_BARDAGE - dedans);
  if (pu.eaveOverhang >= devantDes) return poser(pu.eaveOverhang, pu.eaveOverhang + appui, 'devant', devantDes);

  const loge = auCinqInferieur(dos - JEU_BARDAGE - dehors);
  const panne = Math.min(pu.eaveOverhang, loge);
  // La coupe d'équerre avance la fibre haute de la console plus loin que son axe.
  const porteur = Math.min(panne + appui, auCinqInferieur(dos - JEU_BARDAGE - dessusDuPorteur(p) * penteMaximale(p)));
  return poser(panne, porteur, pu.eaveOverhang <= loge ? 'demandee' : 'logee', devantDes);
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
 * Abscisses transversales des pannes sur un versant, de l'égout au faîtage.
 * Le calcul se fait sur la longueur DÉVELOPPÉE du rampant : c'est l'entraxe
 * suivant la pente qui est imposé par la portée admissible du bac, pas sa
 * projection horizontale.
 */
export function purlinStations(p: ProjectParams, cote: 'gauche' | 'droite'): number[] {
  const g = p.grid;
  const pu = p.secondary.purlins;
  const dev = rafterLength(g, cote);
  const { intervals } = distribute(dev, pu.mode, pu.spacing, pu.count);

  const yEgout = cote === 'gauche' ? 0 : g.span;
  const ySommet = g.roofType === 'monopente' ? g.span : ridgeY(g);
  const yHaut = cote === 'gauche' ? ySommet : ySommet;

  const out: number[] = [];
  // PANNE DE RIVE : quand la toiture déborde, la traverse est prolongée en
  // porte-à-faux et porte une panne à son extrémité, sinon le débord n'aurait
  // rien pour tenir.
  const rive = riveDeToiture(p).panne;
  if (rive > 0) out.push(yEgout + (yEgout < yHaut ? -rive : rive));
  const premier = pu.eavePurlin ? 0 : 1;
  const dernier = pu.ridgePurlin ? intervals : intervals - 1;
  for (let k = premier; k <= dernier; k++) {
    out.push(yEgout + ((yHaut - yEgout) * k) / intervals);
  }
  return out;
}

/** Entraxe réel des pannes suivant le rampant (mm). */
export function purlinSpacing(p: ProjectParams): number {
  const g = p.grid;
  const pu = p.secondary.purlins;
  const dev = rafterLength(g, 'gauche');
  return distribute(dev, pu.mode, pu.spacing, pu.count).actualSpacing;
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
 * pas la même longueur alors que la toiture est symétrique.
 */
export function purlinLines(p: ProjectParams): Map<'gauche' | 'droite', PurlinAxis[]> {
  const g = p.grid;
  const recul = reculDesPannes(p);
  const yFaitage = g.roofType === 'monopente' ? g.span : ridgeY(g);
  const cotes: ('gauche' | 'droite')[] =
    g.roofType === 'monopente' ? ['gauche'] : ['gauche', 'droite'];

  const out = new Map<'gauche' | 'droite', PurlinAxis[]>();
  for (const cote of cotes) {
    const lignes: PurlinAxis[] = [];
    for (const station of purlinStations(p, cote)) {
      const faitiere = g.roofType === 'bipente' && Math.abs(station - yFaitage) < 1;
      const nrm = faitiere ? normaleFaitage(p) : roofNormal(g, station);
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
