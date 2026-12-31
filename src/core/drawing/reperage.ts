import { getProfile } from '../catalog/index';
import type { Member } from '../geometry/member';
import { chevauche, seCroisent, segmentCoupeBoite, textesDeLaScene, traitsDeLaScene, Voisinage, type Boite, type Segment } from './encombrement';
import { distanceAuSegment } from './geometrie2d';
import { largeurTexte } from './metriques';
import { pt, type Bbox, type DrawScene, type Pt } from './scene';
import { appliquer, depth, project, type Transform2D, type ViewDir } from './view';
import { Visibilite } from './visibilite';

/**
 * REPÉRAGE DES PIÈCES SUR UNE ÉLÉVATION.
 *
 * ⚠ C'est ce qui fait la différence entre un dessin et un PLAN. Une élévation
 * qui montre des traits sans les nommer oblige à retrouver chaque pièce dans la
 * nomenclature en comptant les travées ; celui qui monte sur la nacelle, lui, a
 * besoin de lire « PO1 · IPE 400 » à côté du poteau qu'il regarde.
 *
 * Chaque étiquette porte le REPÈRE et le PROFIL. Le repère seul renvoie à un
 * document qu'on n'a pas toujours sous la main ; le profil seul ne dit pas quelle
 * pièce commander. Les deux ensemble suffisent à travailler sans rien d'autre.
 *
 * ⚠⚠ LE PROBLÈME RÉEL EST L'ENCOMBREMENT, pas le tracé. Un hangar courant compte
 * trois cent cinquante barres. Chaque repère n'est donc nommé qu'UNE fois : dix
 * pannes identiques portent le même repère précisément pour cela, et dix « PA1 »
 * empilés sur la ligne de pannes cachaient le dessin. Et chaque étiquette cherche
 * la place la moins chère autour de sa pièce, comme les symboles de soudure.
 */

export interface OptionsReperage {
  /** Hauteur du texte du repère (mm papier). */
  readonly hauteur?: number;
  /** Boîtes déjà occupées sur la planche : cotations, titres, cartouche. */
  readonly occupe?: readonly Boite[];
  /** Les pièces qui en cachent d'autres : toutes, sauf sur une coupe, où seul le plan de coupe est devant. */
  readonly cachent?: readonly Member[];
  /** Fenêtre de dessin : aucune étiquette n'en sort. */
  readonly fenetre?: Bbox;
}

/** Marge de respiration entre deux étiquettes voisines, et entre un texte et un trait (mm papier). */
const MARGE = 1.2;
const MARGE_TRAIT = 0.4;

/** Longueurs de ligne de rappel essayées (mm papier). */
const RAPPELS = [6, 9, 12.5, 17, 22, 28, 36] as const;
/** Points essayés sur chacun des exemplaires les plus proches de la place voulue, du milieu vers les abouts. */
const ACCROCHES = [5, 2, 2] as const;

/**
 * Écart à la perpendiculaire de la pièce (degrés), et ce qu'il coûte.
 * ⚠ Jamais couchée le long de la barre : on ne saurait plus laquelle elle désigne.
 */
const DIRECTIONS = [[0, 0], [30, 1.5], [-30, 1.5], [55, 3], [-55, 3]] as const;

/** Ce que coûte, en millimètres de ligne de rappel, chaque gêne à la lecture. */
const COUT = {
  traitSousLeTexte: 14,
  rappelSurUnTexte: 40,
  rappelsCroises: 30,
  rappelSurUnTrait: 1.5,
  /** ⚠ Une ligne de rappel couchée sur l'arête d'une pièce désigne cette pièce-là. */
  rappelLongeUnTrait: 25,
  /** S'accrocher ailleurs qu'au milieu de la barre, ou à un exemplaire plus loin, par essai. */
  accrocheDecalee: 0.8,
  /** Partir du point d'où part déjà une autre étiquette : la lierne et la panne qu'elle croise ne se distinguent plus. */
  accrocheCommune: 60,
  /** Écrire vers l'intérieur du dessin quand l'extérieur est libre. */
  versLInterieur: 1,
} as const;
/** La ligne de rappel sort d'abord de sa propre pièce : ces traits-là ne comptent pas (mm papier). */
const SORTIE = 1.5;
/** Plus près que cela d'un trait et parallèle à lui, elle se confond avec (mm papier). */
const LONGE = 0.9;
/** Deux points de départ plus proches que cela n'en font qu'un à l'œil : leurs cercles se touchent (mm papier). */
const MEME_POINT = 1.2;

/** Étiquette les pièces d'une vue ; rend les repères nommés. */
export function etiqueterPieces(s: DrawScene, t: Transform2D, v: ViewDir, membres: readonly Member[], opts: OptionsReperage = {}): readonly string[] {
  /*
   * ⚠ TOUT CE QUI EST DÉJÀ SUR LA PLANCHE est un obstacle, quel que soit son
   * calque : le lire dans la scène plutôt que de le déclarer à chaque appel fait
   * qu'aucun ajout ne pourra l'oublier. L'axe des pièces l'est absolument — une
   * étiquette qui cache la barre qu'elle désigne ne sert à rien —, les autres
   * traits coûtent.
   */
  const place: Place = {
    hauteur: opts.hauteur ?? 2.0,
    boites: [...(opts.occupe ?? []), ...textesDeLaScene(s)],
    axes: new Voisinage(membres.map((m) => [appliquer(t, project(m.start, v)), appliquer(t, project(m.end, v))])),
    traits: new Voisinage(traitsDeLaScene(s)),
    rappels: [],
    centre: centreDe(t, v, membres),
    fenetre: opts.fenetre ?? { min: pt(-Infinity, -Infinity), max: pt(Infinity, Infinity) },
  };
  const poses = candidats(t, v, membres, new Visibilite(opts.cachent ?? membres, v)).filter((c) => poser(s, c, place));
  return poses.map((c) => c.lignes[0] as string);
}

/** Milieu du dessin : on écrit de préférence du côté opposé. */
function centreDe(t: Transform2D, v: ViewDir, membres: readonly Member[]): number {
  const xs = membres.flatMap((m) => [appliquer(t, project(m.start, v)).x, appliquer(t, project(m.end, v)).x]);
  return (Math.min(...xs) + Math.max(...xs)) / 2;
}

interface Candidat {
  /** Repère puis profil. */
  readonly lignes: readonly string[];
  readonly accroches: readonly Accroche[];
}

/** D'où peut partir une ligne de rappel : un point de la pièce, visible et sans ambiguïté. */
interface Accroche {
  readonly p: Pt;
  /** Perpendiculaire à la pièce sur la feuille (rad). */
  readonly perpendiculaire: number;
}

/**
 * Chaque repère visible, et où l'accrocher ; les moins libres d'abord.
 *
 * ⚠ On RÉPARTIT les étiquettes sur la longueur au lieu de prendre le premier
 * exemplaire venu : toutes se groupaient à gauche, où tombe le premier de chaque
 * série, et laissaient nus les quatre cinquièmes de l'élévation. Chaque repère va
 * chercher l'exemplaire le plus proche de la place qui lui est assignée.
 */
function candidats(t: Transform2D, v: ViewDir, membres: readonly Member[], visibilite: Visibilite): Candidat[] {
  /*
   * ⚠ Les pièces sont repérées par leur repère d'ASSEMBLAGE — celui qui est
   * peint dessus et que le monteur cherche sur le plan —, et les pièces soudées
   * sur une autre ne le sont pas : une échantignolle arrive au chantier soudée
   * sur sa traverse, elle n'a pas à être cherchée seule.
   */
  const parRepere = new Map<string, (readonly Member[])[]>();
  for (const pieces of superposees(membres.filter((m) => m.assemblage !== '' && m.porteur === null), v)) {
    const repere = [...new Set(pieces.map((m) => m.assemblage))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true })).join(' / ');
    parRepere.set(repere, [...(parRepere.get(repere) ?? []), pieces]);
  }
  const abscisse = (m: Member): number => (project(m.start, v).x + project(m.end, v).x) / 2;
  const toutes = membres.map(abscisse);
  const [xMin, xMax] = [Math.min(...toutes), Math.max(...toutes)];
  const trouves = [...parRepere].flatMap(([repere, exemplaires], i) => {
    const cible = xMin + ((i + 0.5) / parRepere.size) * (xMax - xMin);
    const ecart = ([m]: readonly Member[]): number => Math.abs(abscisse(m as Member) - cible);
    const visibles: Accroche[][] = [];
    for (const [m] of [...exemplaires].sort((a, b) => ecart(a) - ecart(b))) {
      const points = visibilite.accroches(m as Member).map((p) => appliquer(t, project(p, v)));
      if (points.length > 0) visibles.push(accrochesSur(m as Member, points.slice(0, ACCROCHES[visibles.length]), t, v));
      if (visibles.length === ACCROCHES.length) break;
    }
    // Tous ses exemplaires sont cachés : il n'est pas de cette vue.
    if (visibles.length === 0) return [];
    const [m, jumelle] = exemplaires[0] as readonly Member[];
    const profil = getProfile((m as Member).profileId).id;
    return [{ lignes: [repere, jumelle ? `2 ${profil}` : profil], accroches: visibles.flat(), liberte: visibles.length }];
  });
  return trouves.sort((a, b) => a.liberte - b.liberte);
}

function accrochesSur(m: Member, points: readonly Pt[], t: Transform2D, v: ViewDir): Accroche[] {
  const [a, b] = [appliquer(t, project(m.start, v)), appliquer(t, project(m.end, v))];
  // Une pièce vue en bout n'a pas de direction sur le papier : on part en biais, d'un seul point.
  if (Math.hypot(b.x - a.x, b.y - a.y) < 0.5) return points.slice(0, 1).map((p) => ({ p, perpendiculaire: Math.PI / 4 }));
  return points.map((p) => ({ p, perpendiculaire: Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2 }));
}

/**
 * Les pièces, celles qui se superposent exactement dans la vue réunies — la plus
 * proche de l'observateur en tête.
 * ⚠ Les deux cornières d'une paire sont symétriques : deux repères pour un seul
 * trait sur le plan. N'en nommer qu'une laissait l'autre introuvable.
 */
function superposees(membres: readonly Member[], v: ViewDir): (readonly Member[])[] {
  const milieu = (m: Member): number => (depth(m.start, v) + depth(m.end, v)) / 2;
  const parTrace = new Map<string, Member[]>();
  for (const m of membres) {
    const bouts = [project(m.start, v), project(m.end, v)].map((q) => `${Math.round(q.x)},${Math.round(q.y)}`).sort();
    const cle = [m.role, m.profileId, ...bouts].join(' ');
    parTrace.set(cle, [...(parTrace.get(cle) ?? []), m]);
  }
  return [...parTrace.values()].flatMap((l) => {
    const paires: Member[][] = [];
    for (const m of [...l].sort((a, b) => milieu(b) - milieu(a))) {
      const devant = paires[paires.length - 1];
      // Accolées, un gousset au plus entre elles ; plus loin, c'est la file suivante.
      if (devant && milieu(devant[0] as Member) - milieu(m) < 2 * getProfile(m.profileId).b) devant.push(m);
      else paires.push([m]);
    }
    return paires;
  });
}

interface Place {
  readonly hauteur: number;
  readonly boites: Boite[];
  readonly axes: Voisinage;
  readonly traits: Voisinage;
  /** Lignes de rappel déjà tracées, depuis leur pièce. */
  readonly rappels: Segment[];
  readonly centre: number;
  readonly fenetre: Bbox;
}

interface Pose {
  readonly accroche: Pt;
  readonly bout: Pt;
  /** Le texte s'écrit à gauche du bout de la ligne de rappel. */
  readonly gauche: boolean;
  readonly boite: Boite;
}

function poser(s: DrawScene, { lignes, accroches }: Candidat, place: Place): boolean {
  const { hauteur } = place;
  const largeur = Math.max(...lignes.map((x, i) => largeurTexte(x, hauteur, i === 0)));
  const pose = meilleurePose(accroches, { l: largeur, h: lignes.length * hauteur * 1.25 }, place);
  if (!pose) return false;

  const { accroche, bout, gauche, boite } = pose;
  s.ligne(accroche, bout, 'reperage');
  // Point de départ marqué : il désigne la pièce sans ambiguïté.
  s.cercle(accroche, 0.5, 'reperage');
  for (const [i, texte] of lignes.entries()) {
    s.texte(pt(gauche ? bout.x - 1 : bout.x + 1, boite.y1 - (i + 0.8) * hauteur * 1.25), texte, {
      hauteur,
      gras: i === 0,
      ancrage: gauche ? 'droite' : 'gauche',
      ligneDeBase: 'bas',
      layer: 'reperage',
    });
  }
  place.boites.push(boite);
  place.rappels.push([accroche, bout]);
  return true;
}

/** La place la moins chère autour de la pièce, ou `undefined` s'il n'en reste aucune. */
function meilleurePose(accroches: readonly Accroche[], texte: { readonly l: number; readonly h: number }, place: Place): Pose | undefined {
  let meilleure: Pose | undefined;
  let cout = Infinity;
  for (const [i, { p: accroche, perpendiculaire }] of accroches.entries()) {
    const prise = place.rappels.some(([p]) => Math.hypot(p.x - accroche.x, p.y - accroche.y) < MEME_POINT);
    for (const r of RAPPELS) {
      const depart = r + i * COUT.accrocheDecalee + (prise ? COUT.accrocheCommune : 0);
      if (depart >= cout) break;
      const [dx, dy] = [r + texte.l + 1 + MARGE, r + texte.h / 2 + MARGE];
      const zone: Boite = { x0: accroche.x - dx, y0: accroche.y - dy, x1: accroche.x + dx, y1: accroche.y + dy };
      const proches: Proches = { boites: place.boites.filter((b) => chevauche(b, zone, 0)), axes: place.axes, traits: place.traits, rappels: place.rappels };
      for (const [ecart, surcout] of DIRECTIONS) {
        for (const sens of [0, Math.PI]) {
          const angle = perpendiculaire + sens + (ecart * Math.PI) / 180;
          const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
          const bout = pt(accroche.x + r * ux, accroche.y + r * uy);
          // Le texte s'écarte du côté où part la ligne ; verticale, elle laisse le choix.
          for (const gauche of Math.abs(ux) < 0.2 ? [false, true] : [ux < 0]) {
            const x0 = gauche ? bout.x - texte.l - 1 : bout.x + 1;
            const pose: Pose = { accroche, bout, gauche, boite: { x0, y0: bout.y - texte.h / 2, x1: x0 + texte.l, y1: bout.y + texte.h / 2 } };
            const sortie = pt(accroche.x + SORTIE * ux, accroche.y + SORTIE * uy);
            if (!tient(pose.boite, place.fenetre)) continue;
            const vers = Math.abs(bout.x - place.centre) < Math.abs(sortie.x - place.centre) - 0.5 ? COUT.versLInterieur : 0;
            const c = gene(pose, sortie, depart + surcout + vers, cout, proches);
            if (c < cout) {
              cout = c;
              meilleure = pose;
            }
          }
        }
      }
    }
  }
  return meilleure;
}

const tient = (b: Boite, f: Bbox): boolean => b.x0 >= f.min.x && b.x1 <= f.max.x && b.y0 >= f.min.y && b.y1 <= f.max.y;

/** Ce qu'une ligne de rappel de cette longueur peut rencontrer : le reste de la planche ne gêne pas. */
interface Proches {
  readonly boites: readonly Boite[];
  /** Axes des pièces et traits de toute la planche, lus par carreaux autour de chaque place. */
  readonly axes: Voisinage;
  readonly traits: Voisinage;
  readonly rappels: readonly Segment[];
}

/** Ce que coûte une place, à partir de `c` ; au-delà de `plafond`, elle a perdu et on n'achève pas le compte. */
function gene({ bout, boite }: Pose, sortie: Pt, c: number, plafond: number, { boites, axes, traits, rappels }: Proches): number {
  if (c >= plafond) return Infinity;
  // Une planche en évalue des dizaines de milliers : les segments se lisent par indice,
  // l'itérateur d'une paire coûtait plus que le calcul.
  if (boites.some((q) => chevauche(boite, q, MARGE)) || axes.dans(boite).some((x) => segmentCoupeBoite(x[0], x[1], boite))) return Infinity;
  for (const q of boites) if (segmentCoupeBoite(sortie, bout, q)) c += COUT.rappelSurUnTexte;
  for (const x of rappels) {
    if (segmentCoupeBoite(x[0], x[1], boite)) c += COUT.rappelSurUnTexte;
    if (seCroisent(sortie, bout, x[0], x[1])) c += COUT.rappelsCroises;
  }
  const large: Boite = { x0: boite.x0 - MARGE_TRAIT, y0: boite.y0 - MARGE_TRAIT, x1: boite.x1 + MARGE_TRAIT, y1: boite.y1 + MARGE_TRAIT };
  for (const x of traits.dans(large)) {
    if (segmentCoupeBoite(x[0], x[1], large)) c += COUT.traitSousLeTexte;
    if (c >= plafond) return Infinity;
  }
  const milieu = pt((sortie.x + bout.x) / 2, (sortie.y + bout.y) / 2);
  const rappel: Boite = { x0: Math.min(sortie.x, bout.x) - LONGE, y0: Math.min(sortie.y, bout.y) - LONGE, x1: Math.max(sortie.x, bout.x) + LONGE, y1: Math.max(sortie.y, bout.y) + LONGE };
  for (const x of traits.dans(rappel)) {
    if (c >= plafond) break;
    const p = x[0];
    const q = x[1];
    if (!segmentCoupeBoite(p, q, rappel)) continue;
    if (distanceAuSegment(bout, p, q) < LONGE && distanceAuSegment(milieu, p, q) < LONGE) c += COUT.rappelLongeUnTrait;
    else if (seCroisent(sortie, bout, p, q)) c += COUT.rappelSurUnTrait;
  }
  return c;
}

/**
 * Bulle de file : le cercle repéré au pied d'une élévation.
 *
 * ⚠ C'est par elles que le chantier situe une pièce — « le poteau de la file 3 »
 * — et non par une abscisse en millimètres. Une élévation sans bulles oblige à
 * compter les travées depuis le bord pour savoir de quoi on parle. Les files
 * transversales portent des chiffres, les longitudinales des lettres : « B3 »
 * désigne un poteau sans jamais confondre les deux sens.
 */
export function bulleDeFile(s: DrawScene, at: Pt, libelle: string, rayon = 4): void {
  s.cercle(at, rayon, 'reperage');
  s.texte(at, libelle, {
    hauteur: rayon * 0.8,
    gras: true,
    ancrage: 'centre',
    ligneDeBase: 'milieu',
    layer: 'reperage',
  });
}
