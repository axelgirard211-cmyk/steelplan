import { formeAFroid, getProfile } from '../catalog/index';
import type { SteelGradeId } from '../catalog/types';
import type { StructuralModel } from '../build/types';
import { jarretCouche, seDecoupeDansSonProfil } from '../geometry/jarret';
import { cutLengths } from '../geometry/member';
import type { AtelierParams } from '../model/atelier';
import { jarretsParRepere, longueurTeteBeche } from './jarrets';

/**
 * CALEPINAGE DE DÉBIT — comment les coupes se rangent dans les barres du
 * commerce.
 *
 * ⚠ C'est la question que la liste de débit ne pose pas. Elle dit « 75 pannes
 * de 5 995 mm » ; le scieur, lui, reçoit des barres de 12 m, et la question est
 * de savoir combien en sortir du parc et ce qui restera au bout. Deux pannes de
 * 5 995 mm ne « tiennent » dans 12 000 mm que sur le papier : deux tombées
 * d'about et un trait de scie plus tard, il manque 13 mm et la seconde panne
 * sort d'une autre barre. Le calepinage les compte.
 *
 * Rangement par MEILLEUR AJUSTEMENT DÉCROISSANT : les plus grandes coupes
 * d'abord, chacune dans la barre ouverte où elle laisse le moins de reste. Ce
 * n'est pas l'optimum mathématique, mais c'est à quelques pour cent de lui, et
 * c'est ce que fait un bon scieur à la main — le schéma reste lisible.
 *
 * Les barres identiques sont regroupées en SCHÉMAS DE COUPE : « schéma 1 —
 * 12 barres de 12 m : PA1 + PA1 ». C'est ainsi qu'on le donne à la scie.
 */

export interface Coupe {
  readonly mark: string;
  /** Longueur à prélever, d'une pointe à l'autre (mm). */
  readonly longueur: number;
  /** Jarrets à découper dans cette longueur : deux tête-bêche, ou un seul. Absent pour une barre. */
  readonly jarrets?: 1 | 2;
}

/**
 * En dessous, une pièce ne se commande pas à l'unité (mm).
 *
 * ⚠ La commande demandait seize cornières de 120 mm « à longueur » : seize
 * coupes facturées, et seize bouts de ferraille à réceptionner sans un repère,
 * quand la scie de l'atelier les sort d'une seule longueur de 2 m.
 */
export const PIECE_COURTE = 1_000;
/** Une longueur commandée pour être recoupée s'arrondit au décimètre du dessus (mm). */
const ARRONDI_DE_COMMANDE = 100;

export interface Schema {
  readonly numero: number;
  /** Longueur de la barre : du commerce, ou commandée sur mesure (mm). */
  readonly barre: number;
  /** Longueur commandée exprès pour y recouper des pièces courtes, et non barre du commerce. */
  readonly surMesure: boolean;
  /** Coupes, dans l'ordre où elles sortent de la barre. */
  readonly coupes: readonly Coupe[];
  /** Ce qui reste au bout, tombées et traits de scie déduits (mm). */
  readonly chute: number;
  /** Nombre de barres débitées selon ce schéma. */
  readonly nombre: number;
}

export interface CalepinageProfil {
  readonly profil: string;
  readonly grade: SteelGradeId;
  readonly schemas: readonly Schema[];
  /** Coupes à commander à longueur : trop longues pour une barre, ou qui en gaspilleraient trop. */
  readonly aLongueur: readonly Coupe[];
  readonly barres: number;
  /** Longueur commandée en barres, celles à recouper comprises (mm), sans les coupes à longueur. */
  readonly longueurCommandee: number;
  /** Longueur réellement débitée en pièces (mm). */
  readonly longueurUtile: number;
  /** Chutes réutilisables, stockées et non ferraillées (mm chacune). */
  readonly chutesStockees: readonly number[];
  /** Masse commandée (kg), à longueur comprise. */
  readonly masseCommandee: number;
}

/**
 * Barres du commerce que l'atelier peut recevoir pour ce profil, de la plus
 * courte à la plus longue : les longueurs que livrent les négociants, jusqu'à la
 * longueur maximale de l'atelier.
 */
export function barresDisponibles(profileId: string, a: AtelierParams): number[] {
  const p = getProfile(profileId);
  const tube = p.shape === 'CHS' || p.shape === 'BOX' || p.shape === 'RECT' || p.shape === 'L' || p.shape === 'ROND' || p.family === 'PLAT';
  const maxi = tube ? a.barreTube : a.barreLaminee;
  const commerce = tube ? [6_000, 12_000] : [6_000, 12_000, 15_000, 18_000, 24_000];
  const retenues = commerce.filter((l) => l <= maxi);
  return retenues.length > 0 ? retenues : [maxi];
}

/**
 * Les profils FORMÉS À FROID ne se calepinent pas : le profileur les livre à la
 * longueur commandée, percés en usine. Leur ligne va directement à la commande.
 */
export function seCommandeALongueur(profileId: string): boolean {
  return formeAFroid(getProfile(profileId));
}

export function calepiner(model: StructuralModel, a: AtelierParams): CalepinageProfil[] {
  // Une coupe par PIÈCE, regroupées par profil et nuance.
  const groupes = new Map<string, { profil: string; grade: SteelGradeId; coupes: Coupe[] }>();
  const prelever = (x: { readonly profileId: string; readonly grade: SteelGradeId }, coupe: Coupe): void => {
    const cle = `${x.profileId}|${x.grade}`;
    const g = groupes.get(cle) ?? { profil: x.profileId, grade: x.grade, coupes: [] };
    g.coupes.push(coupe);
    groupes.set(cle, g);
  };
  for (const m of model.members) prelever(m, { mark: m.mark, longueur: cutLengths(m).horsTout });
  // Les jarrets par deux, tête-bêche ; le dernier d'un nombre impair, seul.
  for (const { jarret, nombre } of jarretsParRepere(model)) {
    if (!seDecoupeDansSonProfil(jarret)) continue;
    const paire = longueurTeteBeche(jarret, a.traitDeScie);
    for (let i = 0; i < Math.floor(nombre / 2); i += 1) prelever(jarret, { mark: jarret.mark, longueur: paire, jarrets: 2 });
    if (nombre % 2 === 1) prelever(jarret, { mark: jarret.mark, longueur: jarretCouche(jarret).longueur, jarrets: 1 });
  }

  const out: CalepinageProfil[] = [];
  for (const { profil, grade, coupes } of groupes.values()) {
    out.push(calepinerProfil(profil, grade, coupes, a));
  }
  // Ordre de la commande : les plus lourds d'abord.
  return out.sort((x, y) => y.masseCommandee - x.masseCommandee);
}

/**
 * Calepinage d'un profil, sur la longueur de barre qui gaspille le moins.
 *
 * ⚠ La barre « standard » n'est pas toujours la bonne. Des poteaux de 6,2 m
 * dans des barres de 12 m sortent un par barre et laissent 5,8 m de chute
 * chacun ; en barres de 15 m, ils sortent par deux. On essaie donc chaque
 * longueur du commerce et l'on garde celle qui commande le moins d'acier — à
 * égalité, la standard, la plus facile à trouver chez le négociant.
 */
export function calepinerProfil(
  profil: string,
  grade: SteelGradeId,
  coupes: readonly Coupe[],
  a: AtelierParams,
): CalepinageProfil {
  const disponibles = barresDisponibles(profil, a);
  let meilleur: CalepinageProfil | null = null;
  for (const [i, standard] of disponibles.entries()) {
    const essai = calepinerSur(profil, grade, coupes, a, [standard, ...disponibles.slice(i + 1)]);
    const commande = (c: CalepinageProfil): number => c.longueurCommandee + c.aLongueur.reduce((t, x) => t + x.longueur, 0);
    if (!meilleur || commande(essai) < commande(meilleur) - 1) meilleur = essai;
  }
  return meilleur as CalepinageProfil;
}

interface Barre {
  readonly barre: number;
  readonly coupes: Coupe[];
  reste: number;
}

/** Place que prend une coupe dans sa barre : sa longueur et un trait de scie. */
const encombrement = (c: Coupe, a: AtelierParams): number => c.longueur + a.traitDeScie;
/** Place utile d'une barre : sa longueur moins les deux tombées. */
const capacite = (barre: number, a: AtelierParams): number => barre - 2 * a.tombee + a.traitDeScie;

/**
 * Les plus longues d'abord ; à longueur égale, repère par repère.
 * ⚠ Mêlées, douze échantignolles de deux repères se succédaient en désordre dans la
 * barre : autant de changements à la scie, et deux barres pareilles passaient pour
 * deux schémas.
 */
function parLongueur(coupes: readonly Coupe[]): Coupe[] {
  const auCentieme = (c: Coupe): number => Math.round(c.longueur * 100);
  return [...coupes].sort((x, y) => auCentieme(y) - auCentieme(x) || x.mark.localeCompare(y.mark, 'fr', { numeric: true }));
}

/** Meilleur ajustement décroissant. Chaque coupe doit tenir dans la plus longue des barres. */
function ranger(coupes: readonly Coupe[], disponibles: readonly number[], a: AtelierParams): Barre[] {
  const ouvertes: Barre[] = [];
  for (const c of parLongueur(coupes)) {
    const e = encombrement(c, a);
    // La barre ouverte où la coupe laisse le moins de reste…
    let meilleure: Barre | null = null;
    for (const b of ouvertes) {
      if (b.reste >= e && (!meilleure || b.reste < meilleure.reste)) meilleure = b;
    }
    if (meilleure) {
      meilleure.coupes.push(c);
      meilleure.reste -= e;
      continue;
    }
    // … sinon une barre neuve : la standard si la coupe y tient, la plus
    // courte des longues sinon.
    const barre = disponibles.find((l) => capacite(l, a) >= e) as number;
    ouvertes.push({ barre, coupes: [c], reste: capacite(barre, a) - e });
  }
  return ouvertes;
}

/** Pièces courtes réunies dans des longueurs commandées au plus juste, que l'atelier recoupe. */
function aRecouper(courtes: readonly Coupe[], plusLongue: number, a: AtelierParams): Barre[] {
  return ranger(courtes, [plusLongue], a).map((b) => {
    const occupe = plusLongue - b.reste;
    const barre = Math.min(plusLongue, Math.ceil(occupe / ARRONDI_DE_COMMANDE - 1e-9) * ARRONDI_DE_COMMANDE);
    return { barre, coupes: b.coupes, reste: barre - occupe };
  });
}

/** Barres identiques réunies en schémas, les plus répétés d'abord. */
function grouper(barres: readonly Barre[]): (Barre & { nombre: number })[] {
  const parSignature = new Map<string, Barre & { nombre: number }>();
  for (const b of barres) {
    const sig = `${b.barre}|${b.coupes.map((c) => `${c.mark}:${Math.round(c.longueur)}:${c.jarrets ?? ''}`).join(',')}`;
    const deja = parSignature.get(sig);
    if (deja) deja.nombre += 1;
    else parSignature.set(sig, { ...b, nombre: 1 });
  }
  return [...parSignature.values()].sort((x, y) => y.nombre - x.nombre || x.reste - y.reste);
}

function calepinerSur(
  profil: string,
  grade: SteelGradeId,
  coupes: readonly Coupe[],
  a: AtelierParams,
  disponibles: readonly number[],
): CalepinageProfil {
  const G = getProfile(profil).G;
  const masseDe = (mm: number): number => (G * mm) / 1000;
  const utileTotal = coupes.reduce((t, c) => t + c.longueur, 0);

  if (seCommandeALongueur(profil)) {
    return {
      profil,
      grade,
      schemas: [],
      aLongueur: [...coupes],
      barres: 0,
      longueurCommandee: 0,
      longueurUtile: utileTotal,
      chutesStockees: [],
      masseCommandee: masseDe(utileTotal),
    };
  }

  const plusLongue = disponibles[disponibles.length - 1] as number;
  const tient = (c: Coupe): boolean => encombrement(c, a) <= capacite(plusLongue, a);
  const debitees = grouper(ranger(coupes.filter(tient), disponibles, a));
  /*
   * ⚠ Un schéma qui jette plus que la part admise est ABANDONNÉ : ses pièces
   * se commandent à longueur. Sans cela, des pannes de 6 m sortaient chacune
   * d'une barre de 12 m, et la commande achetait deux fois l'acier des pannes —
   * ce qu'aucun bureau d'études ne ferait : il les fait débiter par le
   * négociant. Ses pièces courtes, elles, partagent une longueur à recouper.
   */
  const gardes = debitees.filter((b) => Math.max(0, b.reste) / b.barre <= a.chuteMaxi);
  const abandonnees = debitees
    .filter((b) => !gardes.includes(b))
    .flatMap((b) => Array.from({ length: b.nombre }, () => b.coupes).flat());
  const courte = (c: Coupe): boolean => c.longueur < PIECE_COURTE;
  const aLongueur = [...coupes.filter((c) => !tient(c)), ...abandonnees.filter((c) => !courte(c))];
  const recoupees = grouper(aRecouper(abandonnees.filter(courte), plusLongue, a));

  const barres = [...gardes, ...recoupees];
  const schemas: Schema[] = barres.map((b, i) => ({
    numero: i + 1,
    barre: b.barre,
    surMesure: i >= gardes.length,
    coupes: b.coupes,
    chute: Math.max(0, b.reste),
    nombre: b.nombre,
  }));

  const longueurCommandee = barres.reduce((t, b) => t + b.barre * b.nombre, 0);
  const aLongueurTotal = aLongueur.reduce((t, c) => t + c.longueur, 0);
  return {
    profil,
    grade,
    schemas,
    aLongueur,
    barres: barres.reduce((t, b) => t + b.nombre, 0),
    longueurCommandee,
    longueurUtile: utileTotal,
    chutesStockees: gardes.flatMap((b) => Array.from({ length: b.nombre }, () => b.reste)).filter((r) => r >= a.chuteReutilisable),
    masseCommandee: masseDe(longueurCommandee + aLongueurTotal),
  };
}

/** Taux de chute : ce qui est commandé et ne devient pas pièce. */
export function tauxDeChute(c: CalepinageProfil): number {
  const commande = c.longueurCommandee + c.aLongueur.reduce((t, x) => t + x.longueur, 0);
  return commande > 0 ? 1 - c.longueurUtile / commande : 0;
}
