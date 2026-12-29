import { decimal } from '../math/nombre';
import { depasse } from '../math/tolerance';
import type { SteelGradeId } from '../catalog/types';
import type { MemberRole } from '../geometry/member';
import type { Combination } from '../analysis/loadCases';
import type { SensibiliteSecondOrdre } from '../analysis/secondOrdre';
import type { AssemblageCheck } from './assemblages/types';
import type { EnveloppeAppui } from './reactions';
import type { SectionClass } from './section';

/**
 * RÉSULTATS DES VÉRIFICATIONS.
 *
 * ⚠ Toutes les valeurs affichées sont en unités d'ingénieur — kN, kN·m, mm — et
 * non en unités internes, parce qu'un rapport se relit et se recoupe à la main.
 * La conversion a lieu une seule fois, au moment de constituer ces lignes.
 */

/** Les cinq vérifications menées sur un élément. */
export interface Ratios {
  /** Résistance de section : interaction effort normal + moment. */
  readonly section: number;
  readonly cisaillement: number;
  /** Flambement par flexion sous effort normal seul. */
  readonly flambement: number;
  /**
   * Stabilité sous effort normal ET moment : interaction flambement +
   * déversement.
   *
   * ⚠ Ce taux n'est pas « le déversement » — il l'inclut. Le nommer déversement
   * faisait afficher « gouverné par le déversement » sur des barres dont c'était
   * l'effort normal qui décidait, et rendait le rapport trompeur là où il doit
   * être explicite.
   */
  readonly stabilite: number;
  /** Flèche ou déplacement en tête, rapporté à sa limite. */
  readonly fleche: number;
  /**
   * Élancement géométrique λ = Lcr/i, rapporté à la limite de bonne pratique.
   *
   * ⚠ Ce taux n'est pas normatif — l'EN 1993-1-1 ne fixe plus de limite. Il est
   * là parce que le dimensionnement automatique, laissé libre, propose des
   * cornières de 20 mm en palée de stabilité : elles passent au calcul et
   * personne ne les monterait.
   */
  readonly elancement: number;
}

export const RATIO_LABELS: Record<keyof Ratios, string> = {
  section: 'résistance de section',
  cisaillement: 'cisaillement',
  flambement: 'flambement',
  stabilite: 'stabilité N + M',
  fleche: 'flèche',
  elancement: 'élancement',
};

export interface CheckLine {
  /** Repère de la pièce : c'est lui qui relie le rapport aux plans et à la 3D. */
  readonly mark: string;
  /** Barre analysée dont la ligne est tirée, quand elle vient du portique. */
  readonly memberId?: string;
  readonly role: MemberRole;
  readonly profileId: string;
  readonly grade: SteelGradeId;
  readonly cls: SectionClass;
  /** Combinaison la plus défavorable, et son libellé. */
  readonly combinaison: string;
  /** Sollicitations de calcul : kN, kN·m. */
  readonly nEd: number;
  readonly myEd: number;
  /**
   * Moment d'axe faible. ⚠ Une lisse sous G + Q n'a pas de moment fort — pas de
   * vent — mais le poids du bardage la fléchit sur l'axe faible : sans cette
   * colonne, la note affichait « My = 0 » pour un taux de 37 % en section.
   */
  readonly mzEd: number;
  readonly vEd: number;
  readonly ratios: Ratios;
  /** Taux de travail global, maximum des cinq. */
  readonly ratio: number;
  readonly gouverne: keyof Ratios;
  /** Élancement constaté et limite retenue, pour que le critère soit lisible. */
  readonly elancement: { readonly valeur: number; readonly limite: number } | null;
  /** Flèche constatée et limite admise (mm), quand la vérification s'applique. */
  readonly fleche: { readonly valeur: number; readonly limite: number } | null;
  readonly avertissements: readonly string[];
  /** Longueurs de flambement retenues (mm), affichées car ce sont des hypothèses. */
  readonly lcrY: number;
  readonly lcrZ: number;
}

/**
 * Pièce que SteelPlan ne vérifie pas, et pourquoi.
 *
 * ⚠ Une pièce absente du rapport serait lue comme vérifiée. Les exclusions sont
 * donc NOMMÉES et affichées : la vue 3D les distingue d'une pièce conforme, et
 * le rapport les liste. Le silence n'est pas une réponse acceptable.
 */
export interface NonVerifie {
  readonly mark: string;
  readonly role: MemberRole;
  readonly raison: string;
  /** C'est une retouche à la main qui la met hors du calcul, pas sa nature. */
  readonly retouche?: true;
}

/** Résultat d'une pièce désignée par son identifiant : sa ligne, ou pourquoi elle n'en a pas. */
export type TauxDePiece =
  | { readonly ligne: CheckLine }
  /** `tombe` : telle qu'elle est dessinée, rien ne la tient. Ce n'est pas un calcul qui manque. */
  | { readonly ligne: null; readonly raison: string; readonly tombe?: true };

/** Un portique dont aucune pièce n'a de taux, et pourquoi. */
export interface PortiqueHorsCalcul {
  readonly raison: string;
  /** Il ne tient pas tel qu'il est dessiné ; sinon, c'est le calcul qui ne sait pas le lire. */
  readonly tombe: boolean;
}

/** Des repères à la suite, sans doublon ; au-delà de douze, on compte les autres. */
export function enumerer(reperes: Iterable<string>): string {
  const l = [...new Set(reperes)];
  return l.length > 12 ? `${l.slice(0, 11).join(', ')} et ${l.length - 11} autres` : l.join(', ');
}

/** Une panne, une lisse, un potelet… dont un bout, ou les deux, ne tient plus à rien. */
export interface BarreSansAppui {
  readonly id: string;
  readonly mark: string;
  readonly bouts: 1 | 2;
}

export const direSansAppui = (n: number): string => (n === 1 ? 'Une barre n’a plus d’appui' : `${n} barres n’ont plus d’appui`);

/** Réaction d'un pied de façade, articulé : potelet de pignon ou montant d'ouverture (kN). */
export interface PiedDeFacade {
  readonly mark: string;
  readonly role: 'potelet' | 'chevetre';
  readonly n: number;
  readonly v: number;
  readonly combinaison: string;
  /** Poids de la barre et de ce qu'elle porte, sans coefficient. */
  readonly poids: number;
  /** Réaction du vent de façade, sans coefficient. */
  readonly ventSeul: number;
}

/**
 * Ce qu'une palée de long-pan rend à ses deux pieds sous le vent de pignon,
 * sans coefficient et dans les deux sens (kN).
 */
export interface ReactionPalee {
  /** Repères des deux pieds de la travée contreventée. */
  readonly pieds: readonly [string, string];
  /** Effort horizontal le long du long-pan, au pied de la diagonale tendue. */
  readonly h: number;
  /** Soulèvement de ce pied, et compression de l'autre. */
  readonly n: number;
}

export interface ChecksReport {
  readonly lines: readonly CheckLine[];
  /**
   * Descente de charges : ce que chaque pied rend à sa fondation.
   *
   * ⚠ Sans elle, le bureau d'études béton ne peut calculer aucune semelle. Le
   * solveur la produisait déjà à chaque combinaison — elle n'était simplement
   * lue nulle part.
   */
  readonly reactions: readonly EnveloppeAppui[];
  /**
   * Pieds de potelets et de montants d'ouverture, articulés : l'effort tranchant
   * MAXIMAL sur toutes les combinaisons ELU, avec celle qui le produit.
   *
   * ⚠ Pas l'effort de la ligne de vérification : celle-ci garde la combinaison
   * qui gouverne le TAUX — l'élancement, pour un potelet court, qui ne dépend
   * d'aucune — et annonçait alors au maçon un pied sans effort de vent.
   */
  readonly piedsDeFacade: readonly PiedDeFacade[];
  /** Pieds des travées contreventées en long-pan, sous le vent de pignon. */
  readonly palees: readonly ReactionPalee[];
  /**
   * Vérification des ASSEMBLAGES, distincte de celle des barres.
   *
   * ⚠ Elle n'existait pas : SteelPlan éditait des plans de fabrication complets
   * pour des assemblages dont aucun boulon n'avait jamais été calculé.
   */
  readonly assemblages: readonly AssemblageCheck[];
  readonly nonVerifiables: readonly NonVerifie[];
  /** Taux de travail par repère : la vue 3D s'en sert pour colorer les pièces. */
  readonly byMark: ReadonlyMap<string, number>;
  /**
   * Pièce par pièce, dans un modèle retouché à la main ; vide sinon.
   *
   * ⚠ Deux pièces de même repère sont interchangeables à l'atelier, plus au
   * calcul : le poteau d'en face d'un poteau allégé porte davantage que ses
   * jumeaux des autres files. La ligne du rapport garde la plus chargée ; la vue
   * 3D et la fiche disent celle que l'on regarde.
   */
  readonly parPiece: ReadonlyMap<string, TauxDePiece>;
  /**
   * Portiques sans aucun taux, retouchés à la main.
   *
   * ⚠ Rien d'autre ne les signale : un poteau effacé laissait un bâtiment « vérifié »,
   * au taux des portiques encore debout.
   */
  readonly horsCalcul: readonly PortiqueHorsCalcul[];
  /**
   * Barres dont la main a effacé ou déplacé l'appui, sans taux elles non plus.
   *
   * ⚠ Un portique effacé tout entier ne manquait à personne : ses pannes et ses lisses
   * restaient « vérifiées », un bout dans le vide.
   */
  readonly sansAppui: readonly BarreSansAppui[];
  readonly combinations: readonly Combination[];
  /** Hypothèses de calcul, imprimées avec le rapport. */
  readonly hypotheses: readonly string[];
  /**
   * Sensibilité au second ordre la plus défavorable des portiques analysés,
   * `null` quand aucun ne l'a été.
   *
   * ⚠ Sous αcr = 3, les taux du portique sont ceux du premier ordre : ils ne
   * valent pas vérification, et le rapport doit le dire AVANT tout taux — voir
   * `horsDomaineSecondOrdre`.
   */
  readonly secondOrdre: SensibiliteSecondOrdre | null;
  /** Neige et vent saisis à la main (site en mode manuel) plutôt que déduits du site. */
  readonly chargesSaisies: boolean;
  readonly maxRatio: number;
  /** Nombre de repères dont le taux dépasse 1. */
  readonly nonVerifies: number;
  readonly ms: number;
}

/** Avertissement permanent, affiché partout où un résultat de calcul apparaît. */
export const AVERTISSEMENT =
  'Pré-dimensionnement indicatif — ne remplace pas la note de calcul d’un bureau d’études.';

/**
 * Ossature hors du domaine du calcul (αcr < 3) : le message à afficher en tête
 * du rapport, ou `null` quand l'ossature est dans le domaine.
 *
 * ⚠ Sans lui, un portique trop souple sortait « vérifié » dès que ses taux au
 * premier ordre restaient sous 1,00 : la seule mention du défaut était une ligne
 * d'hypothèse en bas de page.
 */
export function horsDomaineSecondOrdre(rapport: Pick<ChecksReport, 'secondOrdre'>): string | null {
  const s = rapport.secondOrdre;
  if (s?.classe !== 'instable') return null;
  const alpha = s.alphaCr > 0 ? `αcr = ${decimal(s.alphaCr, 1)}` : 'αcr non calculable';
  return (
    `Ossature hors domaine (${alpha}, sous le seuil de 3) : l’EN 1993-1-1 exige une analyse au ` +
    'second ordre, que SteelPlan ne fait pas. Les taux du portique sont ceux du premier ordre, ' +
    'sans amplification : ils ne valent pas vérification. Raidir l’ossature — pieds encastrés, ' +
    'jarrets, traverse plus haute — la ramène dans le domaine couvert.'
  );
}

/** Ce qu'on retient d'un rapport quand il n'y a la place que d'un chiffre. */
export interface ResumeDesVerifications {
  /** Taux maximal des barres et des assemblages. */
  readonly tauxMax: number;
  /** Repères et assemblages au-delà de 1,00. */
  readonly enDefaut: number;
  /**
   * Ossature sous αcr = 3 : aucun de ses taux n'est une vérification.
   *
   * ⚠ Distinct de `enDefaut`, et prioritaire sur lui à l'affichage : sans ce drapeau, une
   * ossature hors domaine dont les taux au premier ordre restent sous 1,00 passait au vert.
   */
  readonly horsDomaine: boolean;
  /** Portiques qui ne tiennent pas, tels qu'ils sont dessinés. */
  readonly tombent: number;
  /** Portiques que le calcul ne sait pas lire : leurs pièces ne sont pas vérifiées. */
  readonly horsCalcul: number;
  /** Barres de l'ossature secondaire dont un bout ne tient plus à rien. */
  readonly sansAppui: number;
  /**
   * Ni barre ni assemblage n'a de taux. ⚠ Une charpente effacée, ou redessinée en barres libres,
   * s'annonçait « vérifiée, taux 0,00 » : zéro n'est pas ici un taux, c'est une absence.
   */
  readonly sansTaux: boolean;
}

export function resumerVerifications(rapport: ChecksReport): ResumeDesVerifications {
  const assemblages = rapport.assemblages.map((a) => a.ratio);
  const tombent = rapport.horsCalcul.filter((x) => x.tombe).length;
  return {
    tombent,
    horsCalcul: rapport.horsCalcul.length - tombent,
    sansAppui: rapport.sansAppui.length,
    tauxMax: Math.max(rapport.maxRatio, ...assemblages, 0),
    enDefaut: rapport.nonVerifies + assemblages.filter((r) => r > 1).length,
    horsDomaine: horsDomaineSecondOrdre(rapport) !== null,
    sansTaux: rapport.lines.length + assemblages.length === 0,
  };
}

/**
 * Fusion de deux lignes portant sur la même pièce, sous deux combinaisons.
 *
 * ⚠ On retient le maximum de CHAQUE vérification, et non la ligne dont le taux
 * global est le plus élevé. La différence n'est pas cosmétique : la résistance est
 * gouvernée par une combinaison ELU, la flèche par une combinaison ELS. Ne garder
 * que la ligne la plus défavorable ferait disparaître la flèche du rapport — la
 * vérification aurait bien eu lieu, mais son résultat serait invisible.
 *
 * La combinaison affichée est celle du taux gouvernant. ⚠ L'élancement ne dépend
 * d'aucune : la ligne montre alors celle qui sollicite le plus la barre, au lieu de la
 * première venue — un potelet sortait à « My = 0 » sous une charge de toiture.
 */
export function fusionner(a: CheckLine, b: CheckLine): CheckLine {
  const ratios: Ratios = {
    section: Math.max(a.ratios.section, b.ratios.section),
    cisaillement: Math.max(a.ratios.cisaillement, b.ratios.cisaillement),
    flambement: Math.max(a.ratios.flambement, b.ratios.flambement),
    stabilite: Math.max(a.ratios.stabilite, b.ratios.stabilite),
    fleche: Math.max(a.ratios.fleche, b.ratios.fleche),
    elancement: Math.max(a.ratios.elancement, b.ratios.elancement),
  };
  const { ratio, gouverne } = pire(ratios);
  const juge = (r: Ratios): number => (gouverne === 'elancement' ? Math.max(r.section, r.cisaillement, r.flambement, r.stabilite) : r[gouverne]);
  const source = depasse(juge(b.ratios), juge(a.ratios)) ? b : a;
  const cotéFleche = depasse(b.ratios.fleche, a.ratios.fleche) ? b : a;
  return {
    ...source,
    ratios,
    ratio,
    gouverne,
    fleche: cotéFleche.fleche,
    avertissements: [...new Set([...a.avertissements, ...b.avertissements])],
  };
}

/** Le plus défavorable des cinq taux, et lequel gouverne. */
export function pire(r: Ratios): { ratio: number; gouverne: keyof Ratios } {
  let gouverne: keyof Ratios = 'section';
  let ratio = -Infinity;
  for (const k of Object.keys(r) as (keyof Ratios)[]) {
    if (r[k] > ratio) {
      ratio = r[k];
      gouverne = k;
    }
  }
  return { ratio: Math.max(0, ratio), gouverne };
}

/**
 * Le résultat d'une pièce : le sien quand le modèle est retouché, celui de son
 * repère sinon. `raison` dit pourquoi il n'y en a pas.
 */
export function resultatDe(r: Pick<ChecksReport, 'lines' | 'nonVerifiables' | 'parPiece'>, m: { readonly id: string; readonly mark: string }): { readonly ligne: CheckLine | null; readonly raison: string | null } {
  const sien = r.parPiece.get(m.id);
  if (sien) return { ligne: sien.ligne, raison: sien.ligne ? null : sien.raison };
  const ligne = r.lines.find((l) => l.mark === m.mark) ?? null;
  return { ligne, raison: ligne ? null : (r.nonVerifiables.find((n) => n.mark === m.mark)?.raison ?? null) };
}

/** Taux d'une pièce, pour la colorer ; `undefined` si elle n'est pas vérifiée. */
export type TauxDUnePiece = (id: string, mark: string) => number | undefined;

export function tauxParPiece(r: Pick<ChecksReport, 'byMark' | 'parPiece'>): TauxDUnePiece {
  return (id, mark) => {
    const sien = r.parPiece.get(id);
    return sien ? sien.ligne?.ratio : r.byMark.get(mark);
  };
}
