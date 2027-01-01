import type { PlanDePortique } from '../analysis/plans';
import type { Assemblees } from '../analysis/retouches';
import { telsQueGeneres } from '../build/retouches/origines';
import type { StructuralModel } from '../build/types';
import type { Member } from '../geometry/member';
import { distance } from '../math/vec3';
import { longueurLibre, niveauxDesLisses, plusGrandIntervalle } from './lisses';
import { touches } from './reprises';
import type { Semblable } from './retouches';

/**
 * CE QUI TIENT DE CÔTÉ LES BARRES D'UN PORTIQUE : les lisses pour ses poteaux, les pannes pour
 * ses traverses.
 *
 * ⚠ Le calcul plan n'en sait rien. Deux portiques aux mêmes barres ont les mêmes efforts, pas
 * toujours les mêmes maintiens : une ouverture ôte ses lisses à un poteau, la main efface une
 * panne d'un seul côté du bâtiment.
 */
export interface PortiquesTenus {
  readonly portiques: readonly Semblable[];
  /** Plus grande longueur que rien ne tient sur une barre du portique calculé, donnée par tous ses tronçons (mm). */
  readonly libre: (troncons: readonly string[]) => number;
}

/**
 * Des portiques semblables, ceux qui sont tenus aux mêmes endroits.
 *
 * Sans retouche ils restent ensemble, et la barre calculée répond pour la moins tenue des siennes :
 * le rapport se lit par repère. Une fois la main passée il se lit pièce par pièce, et effacer deux
 * lisses au bout d'un bâtiment ne change pas le taux d'un poteau à l'autre bout.
 *
 * @param assemblees ce qui est réellement boulonné dans un modèle retouché ; `null` sans retouche
 */
export function maintiensDesPortiques(
  model: StructuralModel,
  assemblees: Assemblees | null,
): (calcule: PlanDePortique, portiques: readonly Semblable[]) => PortiquesTenus[] {
  const niveaux = niveauxDesLisses(model);
  const pannes = assemblees ? pannesDeplacees(model) : null;
  // Celles qui s'y boulonnent, et non toutes celles de la façade : une ouverture en interrompt, la main en écarte.
  const lisses = (m: Member): number[] => [...(assemblees ? (assemblees.get(m.id) ?? []) : m.holes.map((h) => h.from))].flatMap((id) => niveaux.get(id) ?? []);
  const sansMaintien = (troncons: readonly Member[]): number =>
    troncons[0]?.role === 'poteau' ? longueurLibre(troncons, troncons.flatMap(lisses)) : ((pannes && sansPanne(troncons, pannes)) ?? model.spacings.purlins);

  const ensemble = (portiques: readonly Semblable[]): PortiquesTenus => {
    const connues = new Map<string, number>();
    return {
      portiques,
      libre: (troncons) => {
        const cle = troncons.join('|');
        const l = connues.get(cle) ?? Math.max(...portiques.map((x) => sansMaintien(troncons.flatMap((id) => x.homologue(id) ?? []))));
        connues.set(cle, l);
        return l;
      },
    };
  };

  return (calcule, portiques) => {
    if (!assemblees) return [ensemble(portiques)];
    const empreinte = (m: Member | undefined): string =>
      (m?.role === 'poteau' ? lisses(m) : m && pannes ? croisements([m], pannes.apres) : [])
        .map(Math.round)
        .sort((a, b) => a - b)
        .join(' ');
    const pareils = new Map<string, Semblable[]>();
    for (const x of portiques) {
      const cle = calcule.barres.map((b) => empreinte(x.homologue(b.id))).join('|');
      pareils.set(cle, [...(pareils.get(cle) ?? []), x]);
    }
    return [...pareils.values()].map(ensemble);
  };
}

/* ------------------------------------------------------------------ */

interface Pannes {
  readonly avant: readonly Member[];
  readonly apres: readonly Member[];
}

/** Les pannes du générateur et celles d'aujourd'hui, si la main en a touché une. */
function pannesDeplacees(model: StructuralModel): Pannes | null {
  const [avant, apres] = [telsQueGeneres(model, 'panne'), model.members.filter((m) => m.role === 'panne')];
  return avant.length > 0 && touches(avant, apres) ? { avant, apres } : null;
}

/** Plus grande longueur d'une traverse sans panne ; `null` là où la main n'a rien changé (mm). */
function sansPanne(troncons: readonly Member[], { avant, apres }: Pannes): number | null {
  const longueur = troncons.reduce((t, m) => t + distance(m.start, m.end), 0);
  const [a, b] = [avant, apres].map((l) => plusGrandIntervalle([0, ...croisements(troncons, l), longueur])) as [number, number];
  return Math.abs(b - a) > 1 ? b : null;
}

/** Où des pannes croisent une traverse, donnée par ses tronçons : abscisses depuis son bout de gauche (mm). */
function croisements(troncons: readonly Member[], pannes: readonly Member[]): number[] {
  const y = troncons.flatMap((m) => [m.start.y, m.end.y]);
  const [gauche, droite] = [Math.min(...y), Math.max(...y)];
  const longueur = troncons.reduce((t, m) => t + distance(m.start, m.end), 0);
  const x = ((troncons[0]?.start.x ?? 0) + (troncons[0]?.end.x ?? 0)) / 2;
  return pannes
    .filter((q) => Math.min(q.start.x, q.end.x) - PORTEE_DE_POSE <= x && x <= Math.max(q.start.x, q.end.x) + PORTEE_DE_POSE)
    .map((q) => (q.start.y + q.end.y) / 2)
    .filter((q) => q > gauche && q < droite)
    .map((q) => ((q - gauche) / (droite - gauche)) * longueur);
}

/** Une panne s'arrête au droit de la traverse, à sa demi-largeur près (mm). */
const PORTEE_DE_POSE = 50;
