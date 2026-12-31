import { getGrade } from '../../catalog/index';
import type { IProfile, SteelGradeId } from '../../catalog/types';
import { hauteurDroite, type RaidisseurDeNiveau } from '../../geometry/raidisseur';
import { reductionFlambement } from '../buckling';
import { GAMMA_M0, GAMMA_M1 } from '../coefficients';
import { aireCisaillement } from '../section';
import { resistanceParMm } from '../soudures';

/**
 * COMPOSANTS D'UN ASSEMBLAGE PAR PLATINE D'ABOUT — EN 1993-1-8 § 6.2.6.
 *
 * ⚠ Ce fichier comble ce que le rapport listait jusqu'ici comme « non couvert »
 * au genou : l'ÂME DU POTEAU. La platine et ses boulons tenaient le moment, et
 * rien ne regardait où il allait ensuite. Il traverse l'âme du poteau en
 * cisaillement, l'écrase au droit de la semelle du jarret et la tire au droit
 * des boulons ; sur un portique courant, c'est l'écrasement qui cède en premier,
 * et c'est lui qui impose les raidisseurs que tout charpentier met au genou sans
 * toujours pouvoir dire pourquoi.
 *
 * Chaque fonction rend une résistance en newtons, pour UN composant pris seul.
 * La méthode des rangées qui les assemble est dans `rangees.ts`.
 *
 * L'assemblage est UNILATÉRAL (une traverse, pas de poteau au-dessus) : le
 * paramètre de transformation β vaut 1 partout.
 */

const eps = (nuance: SteelGradeId): number => getGrade(nuance).epsilon;

/**
 * Réduction pour l'interaction avec le cisaillement du panneau (tableau 6.3,
 * β = 1) : une âme déjà cisaillée s'écrase et se déchire plus tôt.
 */
export function facteurOmega(beff: number, po: IProfile): number {
  return 1 / Math.sqrt(1 + 1.3 * ((beff * po.tw) / aireCisaillement(po)) ** 2);
}

/** Longueur sur laquelle une tôle touche UNE semelle du poteau, ses deux côtés compris (mm). */
export const contactDuRaidisseur = (r: RaidisseurDeNiveau): number => 2 * Math.max(0, r.largeur - r.coin);

/**
 * Ce qu'une tôle reçoit de la semelle du poteau : sa section au contact, ou ce que ses
 * cordons lui passent quand c'est moins.
 *
 * ⚠ Le plat qui ferme le poteau n'est soudé que d'une face : il prend à peine plus de la
 * moitié de ce que porterait sa section. Compté entier, il aurait tenu ce que son cordon lâche.
 */
export function apportDuRaidisseur(r: RaidisseurDeNiveau): number {
  const section = (r.epaisseur * getGrade(r.nuance).fy) / GAMMA_M0;
  return contactDuRaidisseur(r) * Math.min(section, r.cordons * resistanceParMm(r.gorge, r.nuance));
}

/* ------------------------------------------------------------------ */
/* Panneau d'âme en cisaillement — § 6.2.6.1                            */
/* ------------------------------------------------------------------ */

/**
 * Résistance au cisaillement du panneau d'âme du poteau.
 *
 * Raidi aux DEUX niveaux, le panneau devient un cadre : quatre rotules
 * plastiques dans les semelles du poteau ajoutent `Vwp,add,Rd`. Un seul niveau
 * raidi n'ajoute rien. Une tôle soudée d'une seule face ferme le cadre, mais n'y
 * encastre rien : ses angles sont des articulations.
 *
 * ⚠ La formule vaut pour d/tw ≤ 69ε. Au-delà l'âme voile avant de plastifier :
 * la résistance est réduite dans le rapport des élancements, comme le fait
 * χw = 0,83/λw de l'EN 1993-1-5.
 */
export function panneauCisaille(
  po: IProfile,
  nuance: SteelGradeId,
  cadre?: { readonly entraxe: number; readonly raidisseurs: readonly RaidisseurDeNiveau[] },
): number {
  const fy = getGrade(nuance).fy;
  const elancement = hauteurDroite(po) / po.tw;
  const voilement = Math.min(1, (69 * eps(nuance)) / elancement);
  const base = (0.9 * aireCisaillement(po) * fy * voilement) / (Math.sqrt(3) * GAMMA_M0);
  if (!cadre || cadre.raidisseurs.length < 2 || cadre.entraxe <= 0) return base;
  const semelle = (0.25 * po.b * po.tf ** 2 * fy) / GAMMA_M0;
  const raidisseur = Math.min(
    ...cadre.raidisseurs.map((r) => (r.cordons < 2 ? 0 : (0.25 * (2 * r.largeur + po.tw) * r.epaisseur ** 2 * getGrade(r.nuance).fy) / GAMMA_M0)),
  );
  return base + Math.min(4 * semelle, 2 * semelle + 2 * raidisseur) / cadre.entraxe;
}

/* ------------------------------------------------------------------ */
/* Âme du poteau en compression — § 6.2.6.2                             */
/* ------------------------------------------------------------------ */

/** Ce qui apporte la compression : la semelle comprimée, à travers la platine. */
export interface AppuiComprime {
  /** Épaisseur de la semelle comprimée, mesurée à la verticale (mm). */
  readonly tfb: number;
  /** Gorge du cordon entre cette semelle et la platine (mm). */
  readonly gorge: number;
  readonly epPlatine: number;
  /** Débord de la platine au-delà de la semelle (mm). */
  readonly debord: number;
  /** Distance de l'axe de la semelle à l'about du poteau, s'il est proche (mm). */
  readonly about?: number;
}

export interface CompressionDAme {
  readonly rd: number;
  /** La part de l'âme seule, sans raidisseur : c'est elle que le raidisseur soulage. */
  readonly ameSeule: number;
  readonly beff: number;
}

/**
 * Écrasement et voilement de l'âme au droit de la semelle comprimée.
 *
 * `sigma` est la contrainte longitudinale de compression du poteau à la racine
 * du congé : au-delà de 0,7 fy elle entame la résistance (kwc). C'est le cas
 * courant d'un genou — le poteau y est à son moment maximal, et sa semelle
 * intérieure est justement la comprimée.
 *
 * Avec raidisseurs, deux ruines sont regardées et la plus faible retenue :
 *  - la SECTION au contact de la semelle, coins abattus déduits, qui s'ajoute à
 *    l'âme sur sa largeur efficace ;
 *  - le FLAMBEMENT de la croix formée par les deux tôles et 15ε·tw d'âme de part
 *    et d'autre (EN 1993-1-5 § 9.4), courbe c. Près de l'about, il n'y a d'âme que
 *    d'un côté.
 */
export function ameComprimee(
  po: IProfile,
  nuance: SteelGradeId,
  a: AppuiComprime,
  sigma: number,
  raidisseur?: RaidisseurDeNiveau,
): CompressionDAme {
  const { fy, E } = getGrade(nuance);
  const cordon = Math.SQRT2 * a.gorge;
  // Diffusion à 45° à travers la platine : 2·tp si son débord sous la semelle le permet.
  const sp = Math.min(2 * a.epPlatine, a.epPlatine + Math.max(0, a.debord - cordon));
  let beff = a.tfb + 2 * cordon + 5 * (po.tf + po.r) + sp;
  // Près de l'about du poteau, l'effort ne se diffuse que d'un côté.
  if (a.about !== undefined && a.about < beff / 2) beff = beff / 2 + Math.max(0, a.about);

  const omega = facteurOmega(beff, po);
  const kwc = Math.min(1, Math.max(0, 1.7 - sigma / fy));
  const lambda = 0.932 * Math.sqrt((beff * hauteurDroite(po) * fy) / (E * po.tw ** 2));
  const rho = lambda <= 0.72 ? 1 : (lambda - 0.2) / lambda ** 2;
  const plastique = omega * kwc * beff * po.tw * fy;
  const ameSeule = Math.min(plastique / GAMMA_M0, (rho * plastique) / GAMMA_M1);
  if (!raidisseur) return { rd: ameSeule, ameSeule, beff };

  const r = raidisseur;
  const fyr = getGrade(r.nuance).fy;
  const section = plastique / GAMMA_M0 + apportDuRaidisseur(r);

  const hauteurAme = po.h - 2 * po.tf;
  const dUnCote = 15 * eps(nuance) * po.tw;
  const croix = 2 * r.largeur * r.epaisseur + (dUnCote + Math.min(dUnCote, a.about ?? Infinity) + r.epaisseur) * po.tw;
  const inertie = (r.epaisseur * (2 * r.largeur + po.tw) ** 3) / 12;
  const fyMin = Math.min(fy, fyr);
  const lambdaCroix = (hauteurAme / Math.sqrt(inertie / croix) / Math.PI) * Math.sqrt(fyMin / E);
  const flambement = (reductionFlambement(lambdaCroix, 'c') * croix * fyMin) / GAMMA_M1;

  return { rd: Math.max(ameSeule, Math.min(section, flambement)), ameSeule, beff };
}

/* ------------------------------------------------------------------ */
/* Âme en traction — § 6.2.6.3 et § 6.2.6.8                              */
/* ------------------------------------------------------------------ */

/** Âme du poteau tirée par une rangée ou un groupe, sur la longueur `beff`. */
export function ameTendue(po: IProfile, nuance: SteelGradeId, beff: number, raidisseur?: RaidisseurDeNiveau): number {
  const ame = facteurOmega(beff, po) * beff * po.tw * getGrade(nuance).fy;
  return ame / GAMMA_M0 + (raidisseur ? apportDuRaidisseur(raidisseur) : 0);
}

/* ------------------------------------------------------------------ */
/* Semelle comprimée de la barre — § 6.2.6.7                             */
/* ------------------------------------------------------------------ */

/**
 * Résistance de la semelle comprimée de la traverse ou de son jarret, projetée
 * sur l'horizontale : `cosinus` est celui de l'inclinaison de cette semelle.
 *
 * L'âme participe : c'est Mc,Rd / (H − tf). Au-delà de 600 mm de hauteur, sa part
 * est limitée à 20 % du total.
 */
export function semelleComprimee(barre: IProfile, nuance: SteelGradeId, hauteur: number, cosinus: number): number {
  const fy = getGrade(nuance).fy;
  const semelle = barre.b * barre.tf;
  const libre = Math.max(0, hauteur - 2 * barre.tf);
  const ame = (barre.tw * libre ** 2) / 4 / Math.max(1, hauteur - barre.tf);
  const total = hauteur > 600 ? Math.min(semelle + ame, semelle / 0.8) : semelle + ame;
  return ((total * fy) / GAMMA_M0) * Math.max(0.2, cosinus);
}

/* ------------------------------------------------------------------ */
/* Raidisseurs                                                          */
/* ------------------------------------------------------------------ */

/**
 * Élancement d'un raidisseur : largeur libre sur épaisseur, à comparer à 14ε —
 * au-delà, la tôle voile avant de prendre sa part.
 */
export function elancementDuRaidisseur(r: RaidisseurDeNiveau): { readonly ed: number; readonly rd: number } {
  return { ed: r.largeur / r.epaisseur, rd: 14 * eps(r.nuance) };
}
