import { decimal } from '../math/nombre';
import { fyForThickness, getGrade, getProfile } from '../catalog/index';
import type { Profile, SteelGradeId } from '../catalog/types';
import type { MemberRole } from '../geometry/member';
import { chi, chiLT, courbes, inertieFaible, mbRd, nbRd } from './buckling';
import { chiLTFroid } from './deversementFroid';
import { elancement } from './elancement';
import {
  CM_UNIFORME,
  interactionAnnexeB,
  type FacteursCm,
  type ResultatInteraction,
} from './interaction';
import {
  GAMMA_M0,
  classer,
  mcRd,
  mczRd,
  mnRd,
  nRd,
  reductionCisaillement,
  vplRd,
  type SectionClass,
} from './section';
import type { Ratios } from './types';

/**
 * VÉRIFICATION D'UN ÉLÉMENT sous un jeu de sollicitations donné.
 *
 * Cœur commun à tous les éléments, portique comme ossature secondaire : ce qui
 * change d'un rôle à l'autre, ce sont les sollicitations et les longueurs de
 * flambement — pas les formules. Les factoriser ici garantit qu'une panne et une
 * traverse sont vérifiées avec la même rigueur.
 *
 * Unités d'entrée : N et N·mm. Les taux sont sans dimension.
 */

export interface Sollicitations {
  /** Effort normal (N), positif en traction. */
  readonly nEd: number;
  /** Moment d'axe fort (N·mm). */
  readonly myEd: number;
  /** Moment d'axe faible (N·mm), pannes et lisses fléchies dans les deux plans. */
  readonly mzEd: number;
  readonly vEd: number;
  /**
   * Coefficients de moment uniforme équivalent (EN 1993-1-1 tableau B.3).
   * Absents : Cm = 1, borne supérieure du tableau, donc du côté sûr.
   */
  readonly cm?: FacteursCm;
}

export interface LongueursFlambement {
  /** Dans le plan de l'âme (axe fort). */
  readonly lcrY: number;
  /** Hors plan (axe faible) : distance entre maintiens latéraux. */
  readonly lcrZ: number;
  /** Longueur de déversement : distance entre maintiens de la semelle comprimée. */
  readonly lLT: number;
}

export interface ElementCheck {
  readonly cls: SectionClass;
  readonly ratios: Ratios;
  /** Élancement constaté et limite retenue : le rapport les affiche tous deux. */
  readonly elancement: { readonly valeur: number; readonly limite: number };
  readonly avertissements: readonly string[];
  /** Facteurs kij et taux des équations 6.61 et 6.62, pour le rapport. */
  readonly interaction: ResultatInteraction;
}

/** Limite d'élasticité tenant compte de l'épaisseur de la paroi la plus épaisse. */
export function fyDe(p: Profile, grade: SteelGradeId): number {
  /*
   * ⚠ Épaisseur de la paroi la plus épaisse : c'est elle qui fixe fy. Un profil
   * formé à froid, absent de ces branches, retombait sur la HAUTEUR — 200 mm
   * pour une tôle de 2 — et recevait la limite réduite d'une tôle épaisse :
   * 215 MPa au lieu de 235 en S235, sur tous les Z et C du catalogue. Seule la
   * barre ronde pleine prend légitimement son diamètre.
   */
  const t =
    p.shape === 'I' || p.shape === 'U'
      ? Math.max(p.tw, p.tf)
      : p.shape === 'L' ||
          p.shape === 'CHS' ||
          p.shape === 'BOX' ||
          p.shape === 'RECT' ||
          p.shape === 'Z' ||
          p.shape === 'C'
        ? p.t
        : p.h;
  return fyForThickness(getGrade(grade), t);
}

export function verifierElement(
  profileId: string,
  grade: SteelGradeId,
  role: MemberRole,
  s: Sollicitations,
  l: LongueursFlambement,
  flecheRatio = 0,
): ElementCheck {
  const p = getProfile(profileId);
  const fy = fyDe(p, grade);
  const c = classer(p, fy, s.nEd);
  const avertissements: string[] = [];
  /*
   * ⚠ PAS pour un profil formé à froid. Ce message vaut pour un LAMINÉ de classe
   * 4, dont SteelPlan ne calcule pas la section efficace. Pour un Z ou un C, il
   * disait le contraire du vrai — le voilement local est précisément ce que la
   * section efficace de l'EN 1993-1-3 prend en compte — et affichait un
   * « 99,0 > 0,0 » dénué de sens, la classification de ces profils n'ayant pas
   * de limite d'élancement.
   */
  const froid = p.shape === 'Z' || p.shape === 'C';
  if (c.cls === 4 && !froid) {
    avertissements.push(
      `Section de classe 4 (${c.gouverne} : ${decimal(c.rapport, 1)} > ${decimal(c.limite, 1)}) : ` +
        'le voilement local n’est pas couvert, résultat indicatif uniquement.',
    );
  }

  /* --- Cisaillement, et son effet sur le moment --- */
  const vpl = vplRd(p, fy);
  const ratioV = vpl > 0 ? Math.abs(s.vEd) / vpl : 0;
  const reduc = reductionCisaillement(s.vEd, vpl);
  if (reduc < 1) {
    avertissements.push(
      `Effort tranchant supérieur à la moitié de la résistance plastique : ` +
        `limite d’élasticité réduite de ${decimal((1 - reduc) * 100, 0)} % dans l’âme.`,
    );
  }
  const fyRed = fy * reduc;

  /* --- Résistance de section : interaction N + M --- */
  let ratioSection: number;
  if (c.cls <= 2) {
    const mn = mnRd(p, fyRed, c.cls, s.nEd);
    const mz = mczRd(p, fyRed, c.cls);
    ratioSection =
      (mn > 0 ? Math.abs(s.myEd) / mn : 0) + (mz > 0 ? Math.abs(s.mzEd) / mz : 0);
    // Effort normal seul, sans moment : la formule ci-dessus le masquerait.
    ratioSection = Math.max(ratioSection, Math.abs(s.nEd) / nRd(p, fyRed));
  } else {
    // Classes 3 et 4 : sommation élastique des contraintes.
    const my = mcRd(p, fyRed, 3);
    const mz = mczRd(p, fyRed, 3);
    ratioSection =
      Math.abs(s.nEd) / nRd(p, fyRed) +
      (my > 0 ? Math.abs(s.myEd) / my : 0) +
      (mz > 0 ? Math.abs(s.mzEd) / mz : 0);
  }

  /* --- Flambement et déversement --- */
  const comprime = s.nEd < 0;
  const cu = courbes(p);
  const xy = chi(p, fy, p.Iy, l.lcrY, cu.y);
  const xz = chi(p, fy, inertieFaible(p), l.lcrZ, cu.z);
  const xMin = Math.min(xy.chi, xz.chi);
  const nb = nbRd(p, fy, xMin);

  /**
   * ⚠ Le déversement se vérifie dès qu'il y a un moment d'axe fort, QUEL QUE
   * SOIT le signe de N (EN 1993-1-1 § 6.3.2, qui ne l'exclut pas). Il était
   * sauté dès que la barre était tendue — or sous « 1,0 G + 1,5 W » une traverse
   * est tendue ET fléchie en sens inverse : c'est sa semelle INFÉRIEURE qui est
   * comprimée, celle que les pannes ne tiennent pas. Le cas qui fait déverser
   * les traverses était précisément celui qu'on ne regardait pas.
   *
   * La traction réduit la contrainte de la semelle comprimée (ENV 1993-1-1
   * § 5.5.3 en tirait un moment efficace) ; on n'en compte PAS le bénéfice, et
   * on ne l'ajoute pas non plus comme un terme défavorable : Mb,Rd seul. C'est
   * du côté sûr. Les taux absurdes qui avaient fait exclure les barres tendues
   * venaient des CORNIÈRES de treillis, que `sujetAuDeversement` écarte
   * désormais (χLT = 1).
   */
  // Une panne ou une lisse à froid est tenue par son bac (`semelleLibre.ts`) ; un chevêtre, par rien.
  const libre = role === 'chevetre' && (p.shape === 'Z' || p.shape === 'C') ? p : null;
  const lt = Math.abs(s.myEd) > 0 ? (libre ? chiLTFroid(libre, fy, l.lLT) : chiLT(p, fy, c.cls, l.lLT)) : null;
  const mb = lt ? mbRd(p, fy, c.cls, lt.chiLT) : 0;

  /**
   * Interaction flambement + flexion : EN 1993-1-1 § 6.3.3, facteurs kij de
   * l'annexe B (voir `interaction.ts`). Le taux de stabilité retient le pire de
   * 6.61, 6.62 et du déversement seul (§ 6.3.2), que l'annexe B ne reprend pas
   * quand Cmy < 1 et qu'il faut pourtant toujours satisfaire.
   */
  const ratioFlambement = comprime && nb > 0 ? Math.abs(s.nEd) / nb : 0;
  const nbY = nbRd(p, fy, xy.chi);
  const nbZ = nbRd(p, fy, xz.chi);
  const inter = interactionAnnexeB({
    p,
    cls: c.cls,
    nEd: s.nEd,
    myEd: s.myEd,
    mzEd: s.mzEd,
    nbRdY: nbY,
    nbRdZ: nbZ,
    lambdaY: xy.lambdaBar,
    lambdaZ: xz.lambdaBar,
    mbRd: mb,
    mzRk: mczRd(p, fy, c.cls),
    torsion: lt !== null && lt.chiLT < 1,
    cm: s.cm ?? CM_UNIFORME,
  });
  const ratioDeversement = mb > 0 ? Math.abs(s.myEd) / mb : 0;
  const ratioStabilite = Math.max(
    ratioFlambement,
    ratioDeversement,
    inter.eq661,
    inter.eq662,
  );

  if (xz.lambdaBar > 3) {
    avertissements.push(
      `Élancement hors plan λ̄ = ${decimal(xz.lambdaBar, 1)} : élément très élancé, ` +
        'maintiens latéraux à revoir.',
    );
  }

  /*
   * ⚠ L'élancement est contrôlé sur TOUTE barre, tendue comprise. C'est
   * justement sur les barres tendues qu'il compte : elles n'ont aucun autre
   * critère qui les empêche de devenir des fils de fer.
   */
  const el = elancement(p, role, l.lcrY, l.lcrZ);
  if (el.ratio > 1) {
    avertissements.push(
      `Élancement λ = ${decimal(el.lambda, 0)} au-delà de la limite de bonne pratique ` +
        `(${el.limite}) : barre trop fine pour être montée et tenue droite.`,
    );
  }

  return {
    cls: c.cls,
    ratios: {
      section: ratioSection,
      cisaillement: ratioV,
      flambement: ratioFlambement,
      stabilite: ratioStabilite,
      fleche: flecheRatio,
      elancement: el.ratio,
    },
    elancement: { valeur: el.lambda, limite: el.limite },
    avertissements,
    interaction: inter,
  };
}

/**
 * Longueur de déversement d'un rôle donné, déduite de l'ossature réellement
 * construite.
 *
 * ⚠ Hypothèse à connaître : on suppose la semelle COMPRIMÉE maintenue par les
 * pannes ou les lisses. C'est vrai en travée sous charge descendante ; c'est faux
 * au voisinage du jarret et sous soulèvement, où c'est la semelle inférieure qui
 * est comprimée et que rien ne tient. Un bracon y est nécessaire — le rapport le
 * rappelle.
 */
export function longueurMaintien(
  role: MemberRole,
  longueur: number,
  entraxePannes: number,
  /** Plus grande longueur que les lisses laissent libre sur ce poteau (voir `lisses.ts`). */
  entreLisses: number,
  maille = longueur,
): number {
  // La console porte des pannes comme la traverse qu'elle prolonge.
  if (role === 'traverse' || role === 'console') {
    return entraxePannes > 0 ? Math.min(entraxePannes, longueur) : longueur;
  }
  if (role === 'poteau') {
    return Math.min(entreLisses, longueur);
  }
  if (ROLES_TREILLIS.includes(role)) {
    // Barres de treillis : la maille, c'est-à-dire la distance entre nœuds.
    // Voir la mise en garde de `longueurMaille` ci-dessous.
    return maille;
  }
  return longueur;
}

/** Barres qui appartiennent à un treillis et flambent d'un nœud à l'autre. */
const ROLES_TREILLIS: readonly MemberRole[] = [
  'membrure-sup',
  'membrure-inf',
  'montant',
  'diagonale',
];

/**
 * Longueur de flambement DANS LE PLAN.
 *
 * ⚠ Pour une barre de treillis, c'est la maille et non la longueur de la barre :
 * une membrure inférieure d'un seul tenant sur 18 m est reliée aux diagonales
 * tous les 2,25 m, et flambe donc sur 2,25 m. Retenir 18 m donnait un taux de
 * travail de 33 sur une cornière parfaitement correcte.
 *
 * Hors plan, la même maille est retenue, ce qui suppose la ferme intégrée à une
 * toiture contreventée. Sous SOULÈVEMENT la membrure inférieure passe en
 * compression : il faut alors une lierne de stabilité pour que cette hypothèse
 * tienne. SteelPlan ne la construit pas — le rapport le signale.
 */
export function longueurMaille(
  role: MemberRole,
  longueur: number,
  maille: number,
  kPortique: number,
): number {
  return ROLES_TREILLIS.includes(role) ? maille : kPortique * longueur;
}

export { GAMMA_M0 };
