import { rect, type Rect } from '../catalog/geom';
import { getProfile } from '../catalog/index';
import type { ColdProfile } from '../catalog/types';
import type { Member } from '../geometry/member';
import { decimal } from '../math/nombre';
import { systemeEnveloppe, type SystemeEnveloppe } from '../model/enveloppe';
import type { ProjectParams } from '../model/project';
import { GAMMA_M1 } from './coefficients';
import { fyDe } from './element';
import { sectionEfficace } from './froid';

/**
 * SEMELLE LIBRE D'UNE PANNE OU D'UNE LISSE FORMÉE À FROID — EN 1993-1-3 § 10.1.4.
 *
 * ⚠⚠ LE CAS QUI DIMENSIONNE SOUVENT UNE PANNE MINCE. Le bac tient l'aile sur
 * laquelle il est vissé, jamais l'autre. Sous dépression, c'est l'autre qui est
 * comprimée, et deux choses lui arrivent à la fois :
 *
 *  1. elle FLAMBE de côté entre ses maintiens. La semelle, sa lèvre et le
 *     cinquième d'âme qui la borde forment une barre comprimée (λfz, χLT) ;
 *  2. elle FLÉCHIT de côté, parce que la charge n'est pas appliquée au centre de
 *     cisaillement : la panne se tord, et la norme remplace cette torsion par
 *     une charge latérale kh·q portée par la semelle seule (moment Mfz).
 *
 * D'où la vérification (10.7) : My/(χLT·Weff) + Mfz/Wfz ≤ fy/γM1.
 *
 * Ce qui retient cette semelle, entre les liernes, c'est la peau elle-même : le
 * bac s'oppose à la rotation de la panne, l'âme transmet, et la semelle libre se
 * comporte comme une poutre sur appui élastique de raideur K. Une panne Z sur
 * 6 m doit l'essentiel de sa résistance à ce ressort.
 *
 * ⚠ On ne l'accorde que si l'on en connaît la valeur. L'EN 1993-1-3 n'en donne
 * aucune pour un panneau sandwich ni pour une tôle de moins de 0,66 mm : dans ce
 * cas K = 0, la semelle n'est tenue que par les liernes, et le rapport le dit.
 *
 * Coefficients des tableaux 10.1 et 10.2b recoupés par éléments finis (barre
 * comprimée par un effort parabolique sur appui élastique) : à 3 % près pour
 * aucune et une lierne, et 5 à 19 % du côté de la sécurité au-delà.
 */

/** Module d'Young (N/mm²) et coefficient de Poisson de l'acier. */
const E = 210_000;
const NU = 0.3;

export type Aile = 'haute' | 'basse';

/* ------------------------------------------------------------------ */
/* Section de la semelle libre                                         */
/* ------------------------------------------------------------------ */

export interface SectionDeSemelle {
  readonly aire: number;
  /** Inertie autour de l'axe parallèle à l'âme (mm⁴). */
  readonly inertie: number;
  /** Module de la fibre la plus éloignée (mm³), le plus petit des deux bords. */
  readonly module: number;
  /** Rayon de giration (mm). */
  readonly ifz: number;
}

/** Semelle, lèvre et cinquième d'âme contigu : la barre fictive du § 10.1.4. */
export function sectionDeSemelle(p: ColdProfile, aile: Aile): SectionDeSemelle {
  const { t, c, h } = p;
  const b = largeurDAile(p, aile);
  // Repère local de la semelle : âme en y ∈ [0, t], semelle vers les y positifs.
  return proprietesLaterales([
    rect(0, t, 0, h / 5), // cinquième d'âme contigu à la semelle
    rect(t, b, 0, t), // semelle
    rect(b - t, b, t, c), // lèvre
  ]);
}

function largeurDAile(p: ColdProfile, aile: Aile): number {
  return aile === 'haute' ? p.aile2 : p.aile;
}

/** Caractéristiques d'un jeu de rectangles autour de l'axe parallèle à l'âme. */
function proprietesLaterales(rects: readonly Rect[]): SectionDeSemelle {
  let aire = 0;
  let sy = 0;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (const r of rects) {
    const a = (r.y1 - r.y0) * (r.z1 - r.z0);
    aire += a;
    sy += a * ((r.y0 + r.y1) / 2);
    yMin = Math.min(yMin, r.y0);
    yMax = Math.max(yMax, r.y1);
  }
  const cy = sy / aire;
  let inertie = 0;
  for (const r of rects) {
    const w = r.y1 - r.y0;
    const hh = r.z1 - r.z0;
    const dy = (r.y0 + r.y1) / 2 - cy;
    inertie += (hh * w ** 3) / 12 + w * hh * dy * dy;
  }
  return { aire, inertie, module: inertie / Math.max(yMax - cy, cy - yMin), ifz: Math.sqrt(inertie / aire) };
}

/* ------------------------------------------------------------------ */
/* Charge latérale équivalente                                         */
/* ------------------------------------------------------------------ */

/**
 * Distance du centre de cisaillement au DOS DE L'ÂME d'un C à lèvres (mm), du
 * côté opposé aux ailes. Formule des parois minces, sur les lignes moyennes.
 */
export function centreDeCisaillement(p: ColdProfile): number {
  const a = p.h - p.t;
  const b = p.aile - p.t;
  const c = p.c - p.t / 2;
  const num = b * (3 * a * a * b + c * (6 * a * a - 8 * c * c));
  const den = a ** 3 + 6 * a * a * b + c * (8 * c * c - 12 * a * c + 6 * a * a);
  return num / den - p.t / 2;
}

/**
 * Coefficient kh : part de la charge verticale que la semelle libre reçoit DE
 * CÔTÉ (figure 10.3).
 *
 * Le bac tient l'aile vissée. Restent deux effets, qu'il faut additionner avec
 * leur signe :
 *  — la DISSYMÉTRIE d'un Z : ses axes principaux sont inclinés, et une charge
 *    dans le plan de l'âme le pousse de côté de q·Iyz/Iy, dont la moitié revient
 *    à chaque semelle (kh0) ;
 *  — la TORSION : la vis est à la distance f du centre de cisaillement, et le
 *    couple q·f se reprend par deux forces opposées q·f/h sur les semelles.
 *
 * Pour un Z, le centre de cisaillement est dans l'âme (f = a) et les deux effets
 * se COMPENSENT presque, la vis étant au milieu de l'aile. Pour un C, kh0 = 0 et
 * le centre de cisaillement est derrière l'âme : les deux distances s'ajoutent,
 * et la semelle reçoit de 25 à 40 % de la charge. C'est toute la différence de
 * tenue entre un Z et un C de même tôle.
 */
export function chargeLaterale(p: ColdProfile, libre: Aile): number {
  const fixe: Aile = libre === 'haute' ? 'basse' : 'haute';
  const a = largeurDAile(p, fixe) / 2; // vis au milieu de l'aile
  const kh0 = Math.abs(p.Iyz) / (2 * p.Iy);
  const f = p.shape === 'C' ? a + centreDeCisaillement(p) : a;
  return kh0 - f / p.h;
}

/* ------------------------------------------------------------------ */
/* Maintien par la peau                                                */
/* ------------------------------------------------------------------ */

/** Tôle vissée la plus mince pour laquelle la règle « 130·p » vaut (mm). */
const TOLE_MIN = 0.66;
/** Pince minimale de la vis au bord de l'aile pour la même règle (mm). */
const PINCE_MIN = 25;

export interface MaintienPeau {
  /** Raideur en rotation (N·m par mètre de panne et par radian). */
  readonly cd: number;
  /** D'où elle vient, ou pourquoi elle est nulle : pour le rapport. */
  readonly origine: string;
}

/**
 * Raideur en rotation que la peau apporte à la panne, § 10.1.5.2.
 *
 * Une valeur SAISIE (essai ou fiche du fabricant) prime. À défaut, la règle
 * simplifiée de la norme : CD = 130·p, p étant le nombre de vis par mètre de
 * panne, au plus une par nervure, pour une tôle d'au moins 0,66 mm vissée à
 * 25 mm au moins des bords de l'aile.
 */
export function maintienDeLaPeau(
  saisie: number,
  systeme: SystemeEnveloppe | null,
  aileFixee: number,
): MaintienPeau {
  if (saisie > 0) return { cd: saisie, origine: 'valeur saisie' };
  if (!systeme) return { cd: 0, origine: 'peau non définie' };
  if (systeme.tole <= 0) return { cd: 0, origine: `${systeme.court} : la norme n’en donne pas la raideur` };
  if (systeme.tole < TOLE_MIN) return { cd: 0, origine: `${systeme.court} : tôle trop mince pour la règle de la norme` };
  if (aileFixee / 2 < PINCE_MIN) return { cd: 0, origine: 'aile trop étroite pour la règle de la norme' };
  const p = systeme.fixationsParAppui / (systeme.largeurUtile / 1000);
  return { cd: 130 * p, origine: `${systeme.court}, une vis par nervure` };
}

/**
 * Ressort latéral K offert à la semelle libre (N/mm par mm), § 10.1.5.1 :
 * flexion de l'âme et de l'aile en série avec la rotation de la fixation.
 */
export function ressortLateral(h: number, t: number, bmod: number, cd: number): number {
  if (cd <= 0) return 0;
  // cd en N·m/m/rad vaut autant de N·mm/mm/rad.
  return 1 / ((4 * (1 - NU * NU) * h * h * (h + bmod)) / (E * t ** 3) + (h * h) / cd);
}

/* ------------------------------------------------------------------ */
/* Flambement et flexion latérale                                      */
/* ------------------------------------------------------------------ */

/** Longueur de flambement lfz/La sous soulèvement, travée isostatique (tableau 10.2b). */
const ETA: readonly (readonly [number, number, number, number])[] = [
  [0.694, 5.45, 1.27, -0.168], // aucune lierne
  [0.8, 6.75, 1.49, -0.155], // une file
  [0.902, 8.55, 2.18, -0.111], // deux files et plus
];

/** Moment latéral [M0/(qh·La²), et κR = (1 + r·R)/(1 + s·R)], tableau 10.1. */
type Moment = readonly [number, number, number];
const MOMENTS: readonly (readonly Moment[])[] = [
  [[1 / 8, -0.0225, 1.013]],
  // En travée, puis au droit de la lierne.
  [[9 / 128, -0.0141, 0.416], [1 / 8, 0.0314, 0.396]],
  [[1 / 24, -0.0125, 0.198], [1 / 12, 0.0178, 0.191]],
];

/** R = K·La⁴/(π⁴·E·Ifz), borné au domaine des tableaux. */
function rapportDeRaideur(k: number, la: number, inertie: number): number {
  return Math.min(200, (k * la ** 4) / (Math.PI ** 4 * E * inertie));
}

export function longueurDeFlambement(la: number, liernes: number, r: number): number {
  const [e1, e2, e3, e4] = ETA[Math.min(2, Math.max(0, liernes))] as (typeof ETA)[number];
  return e1 * la * (1 + e2 * r ** e3) ** e4;
}

/** Plus grand moment latéral de la semelle libre (N·mm), en travée ou à la lierne. */
export function momentLateral(qh: number, la: number, liernes: number, r: number): number {
  const cas = MOMENTS[Math.min(2, Math.max(0, liernes))] as readonly Moment[];
  return Math.max(...cas.map(([m, a, b]) => Math.abs(qh) * la * la * m * Math.max(0, (1 + a * r) / (1 + b * r))));
}

/**
 * Réduction pour le flambement de la semelle libre : EN 1993-1-1 § 6.3.2.3,
 * courbe b, avec le palier 0,4 et β = 0,75 que l'EN 1993-1-3 § 10.1.4.2 fixe
 * pour ce cas précis.
 */
export function chiSemelle(lambda: number): number {
  if (lambda <= 0.4) return 1;
  const phi = 0.5 * (1 + 0.34 * (lambda - 0.4) + 0.75 * lambda * lambda);
  return Math.min(1, 1 / (lambda * lambda), 1 / (phi + Math.sqrt(phi * phi - 0.75 * lambda * lambda)));
}

/* ------------------------------------------------------------------ */
/* Vérification                                                        */
/* ------------------------------------------------------------------ */

export interface DonneesSemelle {
  readonly profil: ColdProfile;
  readonly fy: number;
  /** L'aile que rien ne tient, et qui est comprimée. */
  readonly libre: Aile;
  /** Portée de la panne (mm) et files de liernes tenant la semelle libre. */
  readonly portee: number;
  readonly liernes: number;
  /** Charge d'axe fort (N/mm) et moment (N·mm), en valeur absolue. */
  readonly q: number;
  readonly my: number;
  /** Raideur en rotation de la peau (N·m/m/rad), 0 si on n'en attribue aucune. */
  readonly cd: number;
}

export interface VerificationSemelle {
  readonly ratio: number;
  /** Distance entre maintiens, et longueur de flambement qui en résulte (mm). */
  readonly la: number;
  readonly lfz: number;
  readonly lambda: number;
  readonly chi: number;
  readonly kh: number;
  /** Moment latéral retenu (N·mm) et part du taux qui lui revient. */
  readonly mfz: number;
  readonly partLaterale: number;
}

/** Semelle libre comprimée d'une travée isostatique : formule (10.7). */
export function verifierSemelleLibre(d: DonneesSemelle): VerificationSemelle {
  const { profil: p, fy, libre } = d;
  const s = sectionDeSemelle(p, libre);
  const la = d.portee / (d.liernes + 1);
  const bFixe = largeurDAile(p, libre === 'haute' ? 'basse' : 'haute');
  // Des deux points de contact possibles avec le bac, le plus SOUPLE : l'aile
  // appuyée par sa pointe (bmod = 2a + b, avec a = b/2).
  const k = ressortLateral(p.h, p.t, 2 * bFixe, d.cd);
  const r = rapportDeRaideur(k, la, s.inertie);

  const lfz = longueurDeFlambement(la, d.liernes, r);
  const lambda = lfz / s.ifz / (Math.PI * Math.sqrt(E / fy));
  const chi = chiSemelle(lambda);
  const kh = chargeLaterale(p, libre);
  const mfz = momentLateral(kh * d.q, la, d.liernes, r);

  const fyd = fy / GAMMA_M1;
  const weff = sectionEfficace(p, fy, libre).Weff;
  const partLaterale = mfz / (s.module * fyd);
  return { ratio: Math.abs(d.my) / (chi * weff * fyd) + partLaterale, la, lfz, lambda, chi, kh, mfz, partLaterale };
}

/* ------------------------------------------------------------------ */
/* Dans le rapport                                                     */
/* ------------------------------------------------------------------ */

/**
 * Semelle libre comprimée d'une panne ou d'une lisse formée à froid.
 *
 * QUAND elle est comprimée :
 *  — PANNE : sous SOULÈVEMENT seulement, quand le moment s'inverse. Sous la
 *    gravité, c'est l'aile haute qui est comprimée, et le bac la tient ;
 *  — LISSE : toujours en jeu, car le vent la charge dans les deux sens et le
 *    calcul ne retient que l'intensité. Sous dépression, l'aile intérieure —
 *    celle qui ne porte pas le bardage — est comprimée et libre.
 *
 * Les LIERNES sont comptées comme maintiens latéraux de la semelle libre d'une
 * panne : c'est l'hypothèse de l'EN 1993-1-3 pour des liernes attachées près de
 * cette semelle. Des liernes fixées sur l'aile haute seule ne la tiendraient
 * pas : le rapport le rappelle.
 */
export function semelleLibreComprimee(
  p: ProjectParams,
  m: Member,
  qFort: number,
  myEd: number,
  L: number,
): { ratio: number; message: string } | null {
  const profil = getProfile(m.profileId);
  if (profil.shape !== 'Z' && profil.shape !== 'C') return null;
  if (m.role !== 'panne' && m.role !== 'lisse') return null;
  const panne = m.role === 'panne';
  if (panne ? myEd >= 0 : myEd === 0) return null;

  const { purlins, rails } = p.secondary;
  const liernes = panne && purlins.sagBars.enabled ? purlins.sagBars.rows : 0;
  const peau = panne ? p.enveloppe.couverture : p.enveloppe.bardage;
  const systeme = peau.enabled ? systemeEnveloppe(peau.systeme) : null;
  // Lisse : la semelle libre peut être l'une ou l'autre, on retient la pire.
  const ailes: Aile[] = panne ? ['basse'] : ['haute', 'basse'];
  const cas = ailes.map((libre) => {
    const maintien = maintienDeLaPeau(
      panne ? purlins.raideurPeau : rails.raideurPeau,
      systeme,
      libre === 'basse' ? profil.aile2 : profil.aile,
    );
    const v = verifierSemelleLibre({
      profil,
      fy: fyDe(profil, m.grade),
      libre,
      portee: L,
      liernes,
      q: Math.abs(qFort),
      my: Math.abs(myEd),
      cd: maintien.cd,
    });
    return { v, maintien };
  });
  const { v, maintien } = cas.reduce((a, b) => (b.v.ratio > a.v.ratio ? b : a));

  const tenue =
    maintien.cd > 0
      ? `maintien par la peau ${decimal(maintien.cd, 0)} N·m/m/rad (${maintien.origine})`
      : `aucun maintien attribué à la peau (${maintien.origine})`;
  const conseil =
    liernes > 0
      ? ' Les liernes sont comptées comme maintiens de cette semelle : elles doivent lui être attachées.'
      : '';
  return {
    ratio: v.ratio,
    message:
      `Semelle libre comprimée sous dépression (EN 1993-1-3 § 10.1.4) : ${decimal(v.la / 1000, 2)} m entre ` +
      `maintiens, lfz = ${decimal(v.lfz / 1000, 2)} m, λfz = ${decimal(v.lambda, 2)}, χLT = ${decimal(v.chi, 2)} ; ` +
      `flexion latérale Mfz = ${decimal(v.mfz / 1e6, 2)} kN·m (kh = ${decimal(v.kh, 2)}), soit ` +
      `${decimal(100 * v.partLaterale, 0)} % de la résistance ; ${tenue}.` +
      conseil,
  };
}
