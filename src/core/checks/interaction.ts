import type { Profile } from '../catalog/types';
import type { SectionClass } from './section';

/**
 * INTERACTION FLAMBEMENT + FLEXION (EN 1993-1-1 § 6.3.3, méthode 2 : annexe B).
 *
 *   (6.61)  NEd/(χy·NRk/γM1) + kyy·My,Ed/(χLT·My,Rk/γM1) + kyz·Mz,Ed/(Mz,Rk/γM1) ≤ 1
 *   (6.62)  NEd/(χz·NRk/γM1) + kzy·My,Ed/(χLT·My,Rk/γM1) + kzz·Mz,Ed/(Mz,Rk/γM1) ≤ 1
 *
 * L'ancienne somme linéaire N/Nb,Rd(χmin) + My/Mb,Rd n'était PAS toujours du
 * côté sûr, contrairement à ce que le code affirmait : sous effort normal élevé
 * et moment uniforme, kyy monte jusqu'à 1,8 (classe 1 ou 2) et l'équation 6.61
 * dépasse la somme linéaire. Elle ignorait aussi Mz, qui compte sur les pannes
 * et les lisses fléchies dans les deux plans. À l'inverse, elle ne tenait aucun
 * compte de la forme du diagramme de moment : un poteau articulé en pied
 * (ψ = 0, Cmy = 0,6) était pénalisé comme sous moment uniforme.
 *
 * Méthode 2 plutôt que méthode 1 (annexe A) : c'est la plus employée en France,
 * et ses facteurs se recoupent à la main, ce qu'un rapport de pré-dimensionnement
 * doit permettre.
 */

/** Coefficients de moment uniforme équivalent (tableau B.3). */
export interface FacteursCm {
  readonly cmy: number;
  readonly cmz: number;
  readonly cmLT: number;
}

/**
 * Valeur par défaut : moment uniforme, Cm = 1. C'est la borne SUPÉRIEURE du
 * tableau B.3, donc le choix sûr quand la forme du diagramme n'est pas connue.
 */
export const CM_UNIFORME: FacteursCm = { cmy: 1, cmz: 1, cmLT: 1 };

/**
 * Cm du tableau B.3 pour un diagramme sous CHARGE RÉPARTIE (ou sans charge).
 *
 * @param mA moment à une extrémité (signé)
 * @param mB moment à l'autre extrémité (signé)
 * @param mS moment en travée (signé), ou `null` sans charge transversale :
 *           le diagramme est alors linéaire.
 *
 * Mh est le plus grand moment d'extrémité en valeur absolue, ψ = Mautre/Mh.
 * Quand |Mh| ≥ |Ms|, la ligne « αs = Ms/Mh » s'applique ; sinon la ligne
 * « αh = Mh/Ms ». Seule la colonne « charge répartie » est codée : c'est le cas
 * des barres du portique comme des pannes et des lisses.
 */
export function cmTableauB3(mA: number, mB: number, mS: number | null): number {
  const [mh, autre] = Math.abs(mA) >= Math.abs(mB) ? [mA, mB] : [mB, mA];
  const psi = mh !== 0 ? autre / mh : 1;

  if (mS === null || mS === 0) {
    if (mh === 0) return 1;
    return Math.max(0.4, 0.6 + 0.4 * psi);
  }
  if (Math.abs(mh) >= Math.abs(mS)) {
    const as = mS / mh;
    if (as >= 0) return Math.max(0.4, 0.2 + 0.8 * as);
    return psi >= 0
      ? Math.max(0.4, 0.1 - 0.8 * as)
      : Math.max(0.4, 0.1 * (1 - psi) - 0.8 * as);
  }
  const ah = mh / mS;
  if (ah < 0 && psi < 0) return 0.95 + 0.05 * ah * (1 + 2 * psi);
  return 0.95 + 0.05 * ah;
}

export interface DonneesInteraction {
  readonly p: Profile;
  readonly cls: SectionClass;
  /** Effort normal (N), positif en traction. */
  readonly nEd: number;
  readonly myEd: number;
  readonly mzEd: number;
  /** Résistances au flambement χy·NRk/γM1 et χz·NRk/γM1 (N). */
  readonly nbRdY: number;
  readonly nbRdZ: number;
  readonly lambdaY: number;
  readonly lambdaZ: number;
  /** χLT·My,Rk/γM1 (N·mm) ; χLT = 1 si la barre ne déverse pas. */
  readonly mbRd: number;
  /** Mz,Rk/γM1 (N·mm). */
  readonly mzRk: number;
  /** La barre est-elle sensible aux déformations de torsion (tableau B.2) ? */
  readonly torsion: boolean;
  readonly cm: FacteursCm;
}

export interface ResultatInteraction {
  readonly kyy: number;
  readonly kyz: number;
  readonly kzy: number;
  readonly kzz: number;
  readonly eq661: number;
  readonly eq662: number;
}

/**
 * Facteurs d'interaction kij de l'annexe B et taux des équations 6.61 et 6.62.
 *
 * ⚠ Barre TENDUE : le § 6.3.3 ne vise que la compression. On applique les
 * mêmes équations avec NEd = 0 (n = 0) : on ne compte pas le bénéfice de la
 * traction sur la semelle comprimée, et on garde la flexion déviée avec
 * déversement, que l'ancienne formule oubliait.
 */
export function interactionAnnexeB(d: DonneesInteraction): ResultatInteraction {
  const nc = d.nEd < 0 ? -d.nEd : 0;
  const ny = d.nbRdY > 0 ? nc / d.nbRdY : 0;
  const nz = d.nbRdZ > 0 ? nc / d.nbRdZ : 0;
  const ly = d.lambdaY;
  const lz = d.lambdaZ;
  const { cmy, cmz, cmLT } = d.cm;
  /*
   * Profils formés à froid : leurs résistances sont déjà celles de la section
   * EFFICACE ; on leur applique les facteurs élastiques, comme à une classe 3.
   */
  const plastique = d.cls <= 2 && d.p.shape !== 'Z' && d.p.shape !== 'C';

  let kyy: number;
  let kzz: number;
  if (plastique) {
    kyy = cmy * Math.min(1 + (ly - 0.2) * ny, 1 + 0.8 * ny);
    const kzzI = cmz * Math.min(1 + (2 * lz - 0.6) * nz, 1 + 1.4 * nz);
    const kzzCreux = cmz * Math.min(1 + (lz - 0.2) * nz, 1 + 0.8 * nz);
    // Le tableau B.1 ne connaît que les I et les profils creux ; pour les
    // autres formes, la plus défavorable des deux.
    kzz =
      d.p.shape === 'I'
        ? kzzI
        : d.p.shape === 'CHS' || d.p.shape === 'BOX'
          ? kzzCreux
          : Math.max(kzzI, kzzCreux);
  } else {
    kyy = cmy * Math.min(1 + 0.6 * ly * ny, 1 + 0.6 * ny);
    kzz = cmz * Math.min(1 + 0.6 * lz * nz, 1 + 0.6 * nz);
  }
  const kyz = plastique ? 0.6 * kzz : kzz;

  let kzy: number;
  if (d.torsion) {
    // Tableau B.2. CmLT ≥ 0,4 garde le dénominateur positif.
    const c = plastique ? 0.1 : 0.05;
    const den = Math.max(cmLT, 0.4) - 0.25;
    const borne = 1 - (c * nz) / den;
    const courant = 1 - (c * lz * nz) / den;
    kzy =
      plastique && lz < 0.4 ? Math.min(0.6 + lz, courant) : Math.max(courant, borne);
  } else {
    kzy = (plastique ? 0.6 : 0.8) * kyy;
  }

  const my = d.mbRd > 0 ? Math.abs(d.myEd) / d.mbRd : 0;
  const mz = d.mzRk > 0 ? Math.abs(d.mzEd) / d.mzRk : 0;
  return {
    kyy,
    kyz,
    kzy,
    kzz,
    eq661: ny + kyy * my + kyz * mz,
    eq662: nz + kzy * my + kzz * mz,
  };
}

/** Un tronçon de barre : M(x) = M1 + V1·x + q·x²/2 sur 0 ≤ x ≤ L. */
export interface TronconMoment {
  readonly M1: number;
  readonly V1: number;
  readonly q: number;
  readonly L: number;
}

/**
 * Cm d'une barre à partir de son diagramme de moment, tronçons pris dans
 * l'ordre de la barre et dans le même repère local.
 *
 * Les moments d'extrémité sont ceux des deux abouts de la barre ; le moment en
 * travée Ms est l'extremum intérieur (là où l'effort tranchant s'annule) le plus
 * grand en valeur absolue, ou à défaut le moment à mi-longueur. Sans aucune
 * charge transversale, le diagramme est linéaire : première ligne du tableau.
 */
export function cmDepuisDiagramme(troncons: readonly TronconMoment[]): number {
  if (troncons.length === 0) return 1;
  const moment = (t: TronconMoment, x: number): number => t.M1 + t.V1 * x + (t.q * x * x) / 2;
  const premier = troncons[0] as TronconMoment;
  const dernier = troncons[troncons.length - 1] as TronconMoment;
  const mA = premier.M1;
  const mB = moment(dernier, dernier.L);
  const charge = troncons.some((t) => Math.abs(t.q) > 1e-12);
  if (!charge) return cmTableauB3(mA, mB, null);

  const total = troncons.reduce((s, t) => s + t.L, 0);
  let mS: number | null = null;
  let mMilieu = 0;
  let x0 = 0;
  for (const t of troncons) {
    if (Math.abs(t.q) > 1e-12) {
      const x = -t.V1 / t.q;
      if (x > 0 && x < t.L) {
        const m = moment(t, x);
        if (mS === null || Math.abs(m) > Math.abs(mS)) mS = m;
      }
    }
    if (total / 2 >= x0 && total / 2 <= x0 + t.L) mMilieu = moment(t, total / 2 - x0);
    x0 += t.L;
  }
  return cmTableauB3(mA, mB, mS ?? mMilieu);
}
