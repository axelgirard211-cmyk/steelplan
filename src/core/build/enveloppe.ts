import { getProfile } from '../catalog/index';
import { add, cross, dot, scale, v3, type Vec3 } from '../math/vec3';
import { systemeEnveloppe, type EmploiEnveloppe } from '../model/enveloppe';
import { profilsDuPortique } from '../model/frame';
import { buildingLength, leftSlopeRad, rightSlopeRad, roofNormal, roofZ } from '../model/grid';
import type { FaceOuverture, Ouverture } from '../model/ouvertures';
import type { ProjectParams } from '../model/project';
import { aLaMain } from '../model/retouches3d';
import { appuisDesToles } from './retouches/appuisDesToles';
import { dessusDuPorteur } from './secondaire/commun';
import { appuiDesLisses, tronconsDeLisses } from './secondaire/facades';
import { ouverturesValides } from './secondaire/ouvertures';
import { purlinLines, riveDeToiture } from './secondaire/pannes';
import type { StructuralModel } from './types';

/**
 * GÉOMÉTRIE DE L'ENVELOPPE — les pans de couverture et de bardage.
 *
 * Fonction pure : les paramètres du projet entrent, des pans plans sortent. Ils
 * se posent sur l'ossature telle qu'elle est CONSTRUITE — dessus des pannes,
 * face extérieure des lisses —, jamais sur la trame : une panne plus haute
 * remonte la couverture, et la façade monte jusqu'à elle.
 *
 * Trois lecteurs, une seule écriture : la nomenclature en tire les bacs et les
 * façonnés, la planche de calepinage les dessine, la vue 3D peut les afficher.
 */

/** Rectangle percé dans un pan, en coordonnées du pan (mm). */
export interface TrouDePan {
  readonly s0: number;
  readonly s1: number;
  readonly v0: number;
  readonly v1: number;
  readonly ouverture: Ouverture;
}

export type IdPan =
  | 'versant-gauche'
  | 'versant-droit'
  | FaceOuverture;

export interface PanneauEnveloppe {
  readonly id: IdPan;
  readonly nature: EmploiEnveloppe;
  readonly libelle: string;
  /**
   * Contour extérieur, en points 3D du bâtiment (mm) : coplanaires, tournant
   * dans le sens direct vu DE L'EXTÉRIEUR. Une porte ou un portail, qui
   * descend au pied du bardage, y fait une encoche ; seul un châssis est un trou.
   */
  readonly contour: readonly Vec3[];
  /** Trous intérieurs (châssis), dans le même plan. */
  readonly trous: readonly (readonly Vec3[])[];
  /** Normale unitaire vers l'extérieur du bâtiment. */
  readonly normale: Vec3;
  /** Sens des ondes, unitaire et dans le plan : la pente en toiture, la verticale en façade. */
  readonly ondes: Vec3;
  /** Direction de pose, d'un bac au suivant : unitaire, horizontale. */
  readonly pose: Vec3;
  /** Origine du repère du pan : `point = origine + s·pose + v·ondes`. */
  readonly origine: Vec3;
  /** Étendue suivant la pose : `s` va de 0 à `largeur` (mm). */
  readonly largeur: number;
  /**
   * Bord haut du pan, ligne brisée (s, v) de s = 0 à s = largeur. Le bord bas
   * est v = 0. Constant sur un versant ou un long pan, il suit la pente au pignon.
   */
  readonly haut: readonly (readonly [number, number])[];
  /** Ouvertures qui mordent sur le pan, bornées à lui. */
  readonly percements: readonly TrouDePan[];
  /** Pannes ou lisses qui portent les éléments, du bas vers le haut ; une lisse coupée par une ouverture y est deux fois. */
  readonly appuis: readonly AppuiDePan[];
  /** Surface hors ouvertures déduites (m²), et surface nette. */
  readonly surfaceBrute: number;
  readonly surfaceNette: number;
}

/** Une panne ou une lisse derrière un pan : sa cote `v`, et la part du pan qu'elle porte (mm). */
export interface AppuiDePan {
  readonly v: number;
  readonly s0: number;
  readonly s1: number;
}

/** Le bardage descend sous l'axe de la première lisse, pour couvrir sa semelle et le soubassement (mm). */
const RECOUVREMENT_SOUBASSEMENT = 100;

/** Altitude du pied du bardage (mm). */
export function piedDuBardage(p: ProjectParams): number {
  return Math.max(0, p.secondary.rails.sillHeight - RECOUVREMENT_SOUBASSEMENT);
}

/** Façades réellement bardées : cochées, ET pourvues de lisses où fixer le bac. */
export function facadesBardees(p: ProjectParams): FaceOuverture[] {
  const b = p.enveloppe.bardage;
  const r = p.secondary.rails;
  if (!b.enabled || !r.enabled) return [];
  const out: FaceOuverture[] = [];
  if (b.longPanGauche) out.push('long-pan-gauche');
  if (b.longPanDroit) out.push('long-pan-droit');
  if (r.onGables && b.pignonOuest) out.push('pignon-ouest');
  if (r.onGables && b.pignonEst) out.push('pignon-est');
  return out;
}

/**
 * Distance d'une façade à l'axe de la file qui la porte (mm).
 *
 * Au dos du bardage quand elle a des lisses — bardée ou non, c'est là que
 * s'arrête l'ossature —, sinon à la rive des poteaux.
 */
export function nuDeFacade(p: ProjectParams, face: FaceOuverture): number {
  const pignon = face.startsWith('pignon');
  const r = p.secondary.rails;
  const poteau = getProfile(profilsDuPortique(p, pignon).poteau);
  if (r.enabled && (!pignon || r.onGables)) return appuiDesLisses(p, face) + getProfile(r.profile).h;
  return (pignon ? poteau.b : poteau.h) / 2;
}

/** Distance, suivant la normale au versant, de la ligne de toiture au dessus des pannes (mm). */
function dessusDesPannes(p: ProjectParams): number {
  if (!p.secondary.purlins.enabled) return dessusDuPorteur(p);
  const echantignolle = getProfile(p.connections.purlinCleat.profile).h;
  return dessusDuPorteur(p) + echantignolle + getProfile(p.secondary.purlins.profile).h;
}

/** Le plan d'un versant, au dessus des pannes : z = z0 + pente·y. */
function planDeVersant(p: ProjectParams, cote: 'gauche' | 'droite'): { z: (y: number) => number; pente: number } {
  const g = p.grid;
  const y0 = cote === 'gauche' ? 0 : g.span;
  const n = roofNormal(g, cote === 'gauche' ? 0 : g.roofType === 'monopente' ? 0 : g.span);
  const e = dessusDesPannes(p);
  const pente = cote === 'gauche' ? Math.tan(leftSlopeRad(g)) : -Math.tan(rightSlopeRad(g));
  const y1 = y0 + n.y * e;
  const z1 = roofZ(g, y0) + n.z * e;
  return { z: (y) => z1 + pente * (y - y1), pente };
}

/** Altitude du dessous de la couverture à l'abscisse transversale `y`, prolongée hors du bâtiment. */
export function sousFaceDeCouverture(p: ProjectParams): { z: (y: number) => number; yFaitage: number } {
  const gauche = planDeVersant(p, 'gauche');
  if (p.grid.roofType === 'monopente') return { z: gauche.z, yFaitage: Infinity };
  const droite = planDeVersant(p, 'droite');
  // Les deux plans décalés se coupent au faîtage — à l'aplomb du vrai si la toiture est symétrique.
  const yF = (droite.z(0) - gauche.z(0)) / (gauche.pente - droite.pente);
  return { z: (y) => (y <= yF ? gauche.z(y) : droite.z(y)), yFaitage: yF };
}

/** Altitude du haut d'un mur à l'abscisse `s` de sa façade : la sous-face de la couverture, au dos du bardage (mm). */
export function hautDeFacade(p: ProjectParams, face: FaceOuverture): (s: number) => number {
  const { z } = sousFaceDeCouverture(p);
  if (face.startsWith('pignon')) return z;
  const nu = nuDeFacade(p, face);
  const haut = z(face === 'long-pan-gauche' ? -nu : p.grid.span + nu);
  return () => haut;
}

/**
 * Tous les pans de l'enveloppe : versants, puis façades bardées.
 *
 * @param model le modèle du projet, pour qui lit les appuis : une fois la main passée, eux seuls savent où sont pannes et lisses
 */
export function buildEnveloppe(p: ProjectParams, model: Pick<StructuralModel, 'members'> | null = null): PanneauEnveloppe[] {
  const pans = [...pansDeCouverture(p), ...facadesBardees(p).map((f) => pansDeFacade(p, f))];
  return model && aLaMain(p) ? pans.map((x) => ({ ...x, appuis: appuisDesToles(p, x, model.members) })) : pans;
}

/* ------------------------------------------------------------------ */

function epaisseurBardage(p: ProjectParams, face: FaceOuverture): number {
  return facadesBardees(p).includes(face) ? systemeEnveloppe(p.enveloppe.bardage.systeme).epaisseur : 0;
}

function pansDeCouverture(p: ProjectParams): PanneauEnveloppe[] {
  const c = p.enveloppe.couverture;
  if (!c.enabled) return [];
  const g = p.grid;
  const L = buildingLength(g);
  // La couverture recouvre les pignons, bardage compris.
  const x0 = -(nuDeFacade(p, 'pignon-ouest') + epaisseurBardage(p, 'pignon-ouest'));
  const x1 = L + nuDeFacade(p, 'pignon-est') + epaisseurBardage(p, 'pignon-est');
  // La panne de rive est couverte en entier, semelle comprise.
  const rive = riveDeToiture(p).bord;
  const bas = (face: 'long-pan-gauche' | 'long-pan-droit'): number =>
    Math.max(rive, nuDeFacade(p, face) + epaisseurBardage(p, face)) + c.saillieEgout;
  const { yFaitage } = sousFaceDeCouverture(p);
  const lignes = purlinLines(p);

  const versant = (cote: 'gauche' | 'droite'): PanneauEnveloppe => {
    const plan = planDeVersant(p, cote);
    const angle = Math.atan(Math.abs(plan.pente));
    const yBas = cote === 'gauche' ? -bas('long-pan-gauche') : g.span + bas('long-pan-droit');
    // En monopente, la rive haute dépasse la façade du même débord que l'égout.
    const yHaut = g.roofType === 'monopente' ? g.span + nuDeFacade(p, 'long-pan-droit') + epaisseurBardage(p, 'long-pan-droit') + c.saillieEgout : yFaitage;
    const rampant = Math.abs(yHaut - yBas) / Math.cos(angle);
    const sens = cote === 'gauche' ? 1 : -1;
    const ondes = v3(0, sens * Math.cos(angle), Math.sin(angle));
    const normale = v3(0, -sens * Math.sin(angle), Math.cos(angle));
    return pan({
      id: cote === 'gauche' ? 'versant-gauche' : 'versant-droit',
      nature: 'couverture',
      libelle: g.roofType === 'monopente' ? 'Couverture' : `Versant ${cote === 'gauche' ? 'gauche' : 'droit'}`,
      origine: v3(x0, yBas, plan.z(yBas)),
      pose: v3(1, 0, 0),
      ondes,
      normale,
      largeur: x1 - x0,
      haut: [
        [0, rampant],
        [x1 - x0, rampant],
      ],
      // Pannes du versant, ramenées à la distance depuis l'égout.
      appuis: p.secondary.purlins.enabled
        ? (lignes.get(cote) ?? []).map((a) => ({ v: (a.y - yBas) * ondes.y + (a.z - plan.z(yBas)) * ondes.z, s0: 0, s1: x1 - x0 }))
        : [],
    });
  };
  return g.roofType === 'monopente' ? [versant('gauche')] : [versant('gauche'), versant('droite')];
}

function pansDeFacade(p: ProjectParams, face: FaceOuverture): PanneauEnveloppe {
  const g = p.grid;
  const L = buildingLength(g);
  const pignon = face.startsWith('pignon');
  const nu = nuDeFacade(p, face);
  // Le bardage va d'angle à angle : jusqu'au dos des façades voisines.
  const [voisine0, voisine1]: [FaceOuverture, FaceOuverture] = pignon
    ? ['long-pan-gauche', 'long-pan-droit']
    : ['pignon-ouest', 'pignon-est'];
  const sMin = -nuDeFacade(p, voisine0);
  const sMax = (pignon ? g.span : L) + nuDeFacade(p, voisine1);
  const z0 = piedDuBardage(p);
  const sommet = hautDeFacade(p, face);

  const { yFaitage } = sousFaceDeCouverture(p);
  const sommets = pignon && yFaitage > sMin && yFaitage < sMax ? [sMin, yFaitage, sMax] : [sMin, sMax];
  const haut = sommets.map((s): [number, number] => [s - sMin, sommet(s) - z0]);

  const point: Record<FaceOuverture, Vec3> = {
    'long-pan-gauche': v3(sMin, -nu, z0),
    'long-pan-droit': v3(sMin, g.span + nu, z0),
    'pignon-ouest': v3(-nu, sMin, z0),
    'pignon-est': v3(L + nu, sMin, z0),
  };
  const normale: Record<FaceOuverture, Vec3> = {
    'long-pan-gauche': v3(0, -1, 0),
    'long-pan-droit': v3(0, 1, 0),
    'pignon-ouest': v3(-1, 0, 0),
    'pignon-est': v3(1, 0, 0),
  };
  const libelle: Record<FaceOuverture, string> = {
    'long-pan-gauche': 'Long pan gauche',
    'long-pan-droit': 'Long pan droit',
    'pignon-ouest': 'Pignon ouest',
    'pignon-est': 'Pignon est',
  };
  return pan({
    id: face,
    nature: 'bardage',
    libelle: libelle[face],
    origine: point[face],
    pose: pignon ? v3(0, 1, 0) : v3(1, 0, 0),
    ondes: v3(0, 0, 1),
    normale: normale[face],
    largeur: sMax - sMin,
    haut,
    appuis: appuisDeFacade(p, face, sMin, sMax, z0),
    percements: ouverturesValides(p)
      .filter((o) => o.face === face)
      .map((o) => ({ s0: o.position - sMin, s1: o.position + o.largeur - sMin, v0: o.allege - z0, v1: o.allege + o.hauteur - z0, ouverture: o })),
  });
}

/* ------------------------------------------------------------------ */

/** Les lisses d'une façade, bout à bout tant que rien ne les coupe, et suivies jusqu'aux angles que la tôle recouvre. */
function appuisDeFacade(p: ProjectParams, face: FaceOuverture, sMin: number, sMax: number, z0: number): AppuiDePan[] {
  const longueur = face.startsWith('pignon') ? p.grid.span : buildingLength(p.grid);
  const out: { v: number; s0: number; s1: number }[] = [];
  for (const { z, a, b } of tronconsDeLisses(p, face)) {
    const x = { v: z - z0, s0: a < 1 ? 0 : a - sMin, s1: (b > longueur - 1 ? sMax : b) - sMin };
    const suite = out.find((y) => Math.abs(y.v - x.v) < 1 && Math.abs(y.s1 - x.s0) < 1);
    if (suite) suite.s1 = x.s1;
    else out.push(x);
  }
  return out.sort((x, y) => x.v - y.v || x.s0 - y.s0);
}

type Ebauche = Pick<PanneauEnveloppe, 'id' | 'nature' | 'libelle' | 'origine' | 'pose' | 'ondes' | 'normale' | 'largeur' | 'haut' | 'appuis'> & {
  readonly percements?: readonly TrouDePan[];
};

/** Termine un pan : percements bornés, contour encoché, trous, surfaces. */
function pan(e: Ebauche): PanneauEnveloppe {
  const percements = (e.percements ?? [])
    .map((t) => ({ ...t, s0: Math.max(0, t.s0), s1: Math.min(e.largeur, t.s1), v0: Math.max(0, t.v0) }))
    .filter((t) => t.s1 - t.s0 > 1 && t.v1 - t.v0 > 1)
    .sort((a, b) => a.s0 - b.s0);
  const versPoint = (s: number, v: number): Vec3 => add(e.origine, add(scale(e.pose, s), scale(e.ondes, v)));

  // Bord bas de gauche à droite, avec l'encoche de chaque porte ; puis le bord haut, au retour.
  const bas: [number, number][] = [[0, 0]];
  for (const t of percements) if (t.v0 <= 1) bas.push([t.s0, 0], [t.s0, t.v1], [t.s1, t.v1], [t.s1, 0]);
  bas.push([e.largeur, 0]);
  const tour = [...bas, ...[...e.haut].reverse().map(([s, v]) => [s, v] as [number, number])];
  const plan = sansDoublons(tour);

  // Sens direct vu de l'extérieur : (pose × ondes) regarde ou non du côté de la normale.
  const direct = dot(cross(e.pose, e.ondes), e.normale) > 0;
  const oriente = (pts: readonly (readonly [number, number])[]): Vec3[] => {
    const l = pts.map(([s, v]) => versPoint(s, v));
    return direct ? l : l.reverse();
  };
  const trous = percements
    .filter((t) => t.v0 > 1)
    .map((t) =>
      oriente([
        [t.s0, t.v0],
        [t.s1, t.v0],
        [t.s1, t.v1],
        [t.s0, t.v1],
      ]),
    );

  const brute = aireSous(e.haut);
  const percee = percements.reduce((s, t) => s + (t.s1 - t.s0) * (t.v1 - t.v0), 0);
  return {
    ...e,
    percements,
    contour: oriente(plan),
    trous,
    surfaceBrute: brute / 1e6,
    surfaceNette: Math.max(0, brute - percee) / 1e6,
  };
}

function sansDoublons(pts: readonly (readonly [number, number])[]): (readonly [number, number])[] {
  return pts.filter((q, i) => {
    const avant = pts[(i + pts.length - 1) % pts.length] as readonly [number, number];
    return Math.hypot(q[0] - avant[0], q[1] - avant[1]) > 0.5;
  });
}

/** Aire sous une ligne brisée (mm²). */
function aireSous(l: readonly (readonly [number, number])[]): number {
  let a = 0;
  for (let i = 1; i < l.length; i++) {
    const [s0, v0] = l[i - 1] as readonly [number, number];
    const [s1, v1] = l[i] as readonly [number, number];
    a += ((s1 - s0) * (v0 + v1)) / 2;
  }
  return a;
}

/** Hauteur du bord haut d'un pan à l'abscisse `s`. */
export function hauteurDuPan(p: Pick<PanneauEnveloppe, 'haut'>, s: number): number {
  const l = p.haut;
  for (let i = 1; i < l.length; i++) {
    const [s0, v0] = l[i - 1] as readonly [number, number];
    const [s1, v1] = l[i] as readonly [number, number];
    if (s <= s1 + 1e-6) return s1 - s0 < 1e-9 ? v1 : v0 + ((v1 - v0) * (s - s0)) / (s1 - s0);
  }
  return (l[l.length - 1] as readonly [number, number])[1];
}
