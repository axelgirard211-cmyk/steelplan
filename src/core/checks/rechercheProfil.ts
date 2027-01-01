import { ouverturesValides } from '../build/secondaire/ouvertures';
import type { StructuralModel } from '../build/types';
import { getProfile } from '../catalog/index';
import type { Profile, SteelGradeId } from '../catalog/types';
import { cutLengths } from '../geometry/member';
import type { ProjectParams } from '../model/project';
import { isValid, validateProject } from '../model/validate';
import { chi, courbes, inertieFaible, nbRd } from './buckling';
import { elancement } from './elancement';
import { fyDe } from './element';
import type { CheckLine, ChecksReport } from './index';
import type { Poste } from './postes';
import { classer } from './section';

/**
 * RECHERCHE D'UN PROFIL pour un poste, le reste du projet étant fixé.
 *
 * Deux façons de parcourir le catalogue — autour du profil en place, ou depuis
 * le plus léger — et trois filtres qui en retirent ce qu'on ne proposera pas :
 * trop élancé pour être monté, de classe 4, ou perdu d'avance.
 */

/**
 * Élancement au-delà duquel on refuse de PROPOSER un profil.
 *
 * ⚠ Ce n'est pas un critère de vérification — une barre tendue n'a pas de limite
 * d'élancement, et le rapport n'en impose aucune aux contreventements. C'est un
 * critère de PROPOSITION : laissé libre, le dimensionnement automatique
 * remplaçait une palée CHS 60,3×4 par une cornière L 20×20×3, parce qu'un tirant
 * de 8 mètres ne travaille qu'à 12 % de sa résistance. La barre « tient ». Elle
 * flèche sous son propre poids, vibre au vent et se vrille au transport, et
 * aucun atelier ne l'expédierait. Le logiciel n'a pas à conseiller ce qu'un
 * professionnel refuserait de monter.
 */
const ELANCEMENT_MAX_PROPOSE = 400;

/**
 * Taux de travail des pièces d'un poste, lu dans un rapport.
 *
 * ⚠ Un poste dont les pièces EXISTENT mais dont aucune n'apparaît au rapport
 * vaut l'infini, jamais zéro. `runChecks` abandonne silencieusement une
 * combinaison dont le système est insoluble — et un poteau trop faible rend
 * précisément le portique insoluble. Compter cette absence comme un succès
 * faisait proposer un IPE 80 en poteau de 6 m « travaillant à 0,00 ». C'est le
 * même piège que celui des pièces non vérifiées : le silence n'est pas une
 * réponse acceptable.
 */
export function tauxDuPoste(poste: Poste, model: StructuralModel, rapport: ChecksReport): number {
  const concernes = reperesDuPoste(poste, model);
  if (concernes.size === 0) return 0;
  const lignes = lignesDuPoste(poste, model, rapport);
  // Une pièce que la main a mise hors du calcul n'empêche pas de régler les autres.
  const horsCalcul = rapport.nonVerifiables.filter((x) => x.retouche && concernes.has(x.mark)).length;
  if (lignes.length === 0 || lignes.length + horsCalcul !== concernes.size) return Infinity;
  const partagees = poste.partage ? reperesDuPoste(poste.partage, model) : new Set();
  const partage = rapport.lines.filter((l) => partagees.has(l.mark)).map((l) => poste.partage?.taux(l) ?? 0);
  return Math.max(0, ...partage, ...lignes.map((l) => l.ratio));
}

/**
 * Reste-t-il à ce poste une pièce qu'un autre profil ferait passer ?
 *
 * ⚠ Celles que la main a mises hors du calcul n'en sont pas : une panne dont on a effacé
 * l'appui n'a de taux sous aucun profil. Le poste essayait tout le catalogue, puis sortait
 * « aucun profil ne tient ». Un portique qui tombe en est une : un poteau trop faible y suffit.
 */
export const resteARegler = (poste: Poste, model: StructuralModel, rapport: ChecksReport): boolean =>
  model.members.some((m) => {
    if (!poste.concerne(m)) return false;
    const r = rapport.parPiece.get(m.id);
    return !r || r.ligne !== null || (r.tombe === true && poste.perimetre === 'portique');
  });

const reperesDuPoste = (poste: Pick<Poste, 'concerne'>, model: StructuralModel): Set<string> =>
  new Set(model.members.filter(poste.concerne).map((m) => m.mark));

export function lignesDuPoste(poste: Poste, model: StructuralModel, rapport: ChecksReport): CheckLine[] {
  const concernes = reperesDuPoste(poste, model);
  return rapport.lines.filter((l) => concernes.has(l.mark));
}

/**
 * Le projet se construit-il avec ce profil, ouvertures comprises ?
 *
 * ⚠ Une ouverture qui n'a plus la place de ses montants est REFUSÉE, pas le projet : un
 * chevêtre trop large la faisait disparaître du modèle, et son poste, sans plus aucune
 * pièce, était déclaré tenu à 0,00.
 */
export const constructible = (projet: ProjectParams, essai: ProjectParams): boolean =>
  isValid(validateProject(essai)) && ouverturesValides(essai).length >= ouverturesValides(projet).length;

/** Écart admis sur l'effort normal d'une barre quand sa section change. */
const MARGE_EFFORT = 1.1;

/**
 * Taux qu'un profil ne peut pas éviter à la place du profil en place : son
 * élancement, qui ne dépend que de lui, et son flambement sous l'effort normal
 * de la barre — qui, dans une ferme, ne dépend guère des sections.
 *
 * ⚠ Un MINORANT, pas un taux : il écarte sans calculer ce qui ne tiendra pas,
 * il ne retient rien. Balayer les cornières de 40 à 80 en reconstruisant le
 * bâtiment à chaque essai prenait l'essentiel du dimensionnement d'une ferme.
 */
export function minorant(profileId: string, lignes: readonly CheckLine[]): number {
  const p = getProfile(profileId);
  let max = 0;
  for (const l of lignes) {
    max = Math.max(max, elancement(p, l.role, l.lcrY, l.lcrZ).ratio);
    if (l.ratios.flambement <= 0) continue;
    const effort = l.ratios.flambement * resistanceAuFlambement(getProfile(l.profileId), l);
    max = Math.max(max, effort / resistanceAuFlambement(p, l) / MARGE_EFFORT);
  }
  return max;
}

function resistanceAuFlambement(p: Profile, l: CheckLine): number {
  const fy = fyDe(p, l.grade);
  const cu = courbes(p);
  return nbRd(p, fy, Math.min(chi(p, fy, p.Iy, l.lcrY, cu.y).chi, chi(p, fy, inertieFaible(p), l.lcrZ, cu.z).chi));
}

export const triParMasse = (l: readonly string[]): string[] =>
  [...l].sort((a, b) => getProfile(a).G - getProfile(b).G || a.localeCompare(b));

/**
 * Recherche LOCALE, pour un poste dont le taux décroît avec la masse dans sa
 * famille : on part du profil actuel au lieu du plus léger du catalogue.
 *
 *  - il tient : on cherche le plus léger qui tient encore, en dessous ;
 *  - il ne tient pas : le premier qui tient, au-dessus.
 *
 * Par BONDS — 1, 1, 2, 4, 8 profils — jusqu'à encadrer la réponse, puis par
 * dichotomie dans l'encadrement : deux évaluations quand la réponse est voisine
 * (le cas courant), quelques-unes quand elle est loin — un poteau de ferme qui
 * passe de HEA 300 à HEA 140 en demandait neuf, un à un.
 *
 * Même réponse que le balayage depuis le bas, puisque le taux suit la masse.
 * Les profils qui rendent le projet INGÉNÉRABLE sont écartés d'abord : la
 * validation ne coûte presque rien, et ce sont eux — comptés comme « trop
 * faibles » — qui avaient fait abandonner autrefois la dichotomie.
 */
export function chercherAutour(
  projet: ProjectParams,
  poste: Poste,
  liste: readonly string[],
  actuel: string,
  cible: number,
  taux: (p: ProjectParams) => number,
): { profil: string; taux: number } | null {
  const valides = liste.filter((id) => id === actuel || constructible(projet, poste.poser(projet, id)));
  const c = valides.indexOf(actuel);
  const t = new Map<number, number>();
  const tauxDe = (k: number): number => {
    const connu = t.get(k);
    if (connu !== undefined) return connu;
    const v = taux(poste.poser(projet, valides[k] as string));
    t.set(k, v);
    return v;
  };
  const tient = (k: number): boolean => tauxDe(k) <= cible;
  const PAS = [1, 1, 2, 4, 8, 16];
  const pas = (n: number): number => PAS[Math.min(n, PAS.length - 1)] as number;

  // Encadrement : `bas` ne tient pas (ou -1), `haut` tient (ou longueur).
  let bas: number;
  let haut: number;
  if (tient(c)) {
    haut = c;
    bas = -1;
    for (let n = 0, k = c; ; n++) {
      k -= pas(n);
      if (k < 0) k = 0;
      if (tient(k)) {
        haut = k;
        if (k === 0) break;
      } else {
        bas = k;
        break;
      }
    }
  } else {
    bas = c;
    haut = valides.length;
    for (let n = 0, k = c; ; n++) {
      k = Math.min(k + pas(n), valides.length - 1);
      if (tient(k)) {
        haut = k;
        break;
      }
      bas = k;
      if (k === valides.length - 1) return null;
    }
  }
  while (haut - bas > 1) {
    const m = (bas + haut) >> 1;
    if (tient(m)) haut = m;
    else bas = m;
  }
  return { profil: valides[haut] as string, taux: tauxDe(haut) };
}

/**
 * Le plus léger profil de la liste dont le taux reste sous la cible.
 *
 * ⚠ BALAYAGE, et non dichotomie. La dichotomie suppose que « plus lourd » veut
 * dire « moins sollicité », et c'est faux ici pour une raison qui n'a rien de
 * subtil : un profil peut rendre le projet INGÉNÉRABLE — platine de pied plus
 * étroite que la semelle, jarret plus court que la traverse — et compte alors
 * comme un échec. Ces échecs sont dispersés dans le haut de la liste, où les
 * sections sont larges. La dichotomie les lisait comme « trop faible », montait,
 * et rendait un profil PLUS LOURD que celui de départ : sur le projet par
 * défaut elle proposait de remplacer un potelet IPE 240 travaillant à 0,75 par
 * un IPE 300 travaillant à 0,39. Proposer d'alourdir une pièce qui tient déjà
 * discrédite tout le reste de la proposition.
 *
 * Le balayage part du plus léger et s'arrête au premier qui tient. Il coûte
 * autant d'évaluations que le rang de la réponse — une poignée en pratique,
 * puisque la réponse est justement du côté léger.
 */
export function chercher(
  projet: ProjectParams,
  poste: Poste,
  liste: readonly string[],
  cible: number,
  taux: (p: ProjectParams) => number,
): { profil: string; taux: number } | null {
  for (const profil of liste) {
    const candidat = poste.poser(projet, profil);
    // Un projet que le générateur refuse n'est pas un candidat : on passe, sans
    // en conclure quoi que ce soit sur les profils suivants.
    if (!constructible(projet, candidat)) continue;
    const t = taux(candidat);
    if (t <= cible) return { profil, taux: t };
  }
  return null;
}

/**
 * Longueur de la plus longue barre LIBRE commandée par ce poste (mm).
 *
 * ⚠ Une membrure de ferme n'est pas une barre libre : montants et diagonales la
 * tiennent à chaque nœud, et la ferme se lève assemblée. Compter ses 20 m d'un
 * seul tenant écartait toute cornière raisonnable — une membrure supérieure à
 * 0,43 était remplacée par une cornière plus lourde de moitié, et l'entrait
 * passait en tube. L'élancement de la maille, lui, est vérifié par le rapport.
 */
export function longueurMax(model: StructuralModel, poste: Poste): number {
  let max = 0;
  for (const m of model.members) {
    if (m.role === 'membrure-sup' || m.role === 'membrure-inf') continue;
    if (poste.concerne(m)) max = Math.max(max, cutLengths(m).axis);
  }
  return max;
}

/**
 * Candidats qu'on accepte de proposer, l'élancement écarté.
 *
 * Le rayon de giration minimal est celui qui gouverne : sur une cornière il suit
 * l'axe incliné, pas l'aile. Écarter sur Iz laisserait passer exactement les
 * sections que ce filtre existe pour refuser.
 */
export function proposables(liste: readonly string[], longueur: number): string[] {
  if (longueur <= 0) return [...liste];
  return liste.filter((id) => {
    const p = getProfile(id);
    if (p.A <= 0) return false;
    const iMin = Math.sqrt(inertieFaible(p) / p.A);
    return iMin > 0 && longueur / iMin <= ELANCEMENT_MAX_PROPOSE;
  });
}

/**
 * Le profil est-il de classe 4 dans cette nuance ?
 *
 * ⚠ SteelPlan ne calcule PAS les sections efficaces de l'EN 1993-1-5 : une
 * section de classe 4 voile localement avant d'atteindre sa limite d'élasticité,
 * et sa résistance réelle est inférieure à celle qu'on lui calcule. Le rapport
 * l'écrit en toutes lettres quand l'utilisateur en choisit une.
 *
 * Mais le dimensionnement automatique, lui, n'a aucune raison d'en PROPOSER une :
 * ce serait recommander précisément le profil dont on vient de dire qu'on ne sait
 * pas le vérifier. Sur ce catalogue le filtre ne retire d'ailleurs rien en S235 ni
 * en S355 — aucun profil n'y est de classe 4 — et une petite poignée en S460.
 *
 * Les profils formés à froid passent : de classe 4 par nature, ils sont vérifiés
 * sur leurs sections efficaces (voir `froid.ts`), semelle libre comprise.
 */
export function classeQuatre(profileId: string, nuance: SteelGradeId): boolean {
  const p = getProfile(profileId);
  if (p.shape === 'Z' || p.shape === 'C') return false;
  // Classement sous compression pure : le cas le plus défavorable.
  return classer(p, fyDe(p, nuance), -1).cls === 4;
}
