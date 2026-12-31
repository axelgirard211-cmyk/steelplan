import { leftSlopeRad, rafterLength, ridgeY, rightSlopeRad } from './grid';
import type { ProjectParams } from './project';
import { distribute } from './secondary';

/**
 * LES VERSANTS ET CE QUE LEURS PANNES PORTENT.
 *
 * ⚠ La pente, l'entraxe et le nombre de pannes étaient lus sur le versant gauche, ou
 * moyennés entre les deux. Un toit dissymétrique a deux versants différents ; un toit à une
 * pente n'en a qu'un, deux fois plus long que ne le supposait le calcul des liernes.
 *
 * Les positions des pannes sont calculées ici ; la modélisation y ajoute la panne de rive.
 */

export type CoteDeVersant = 'gauche' | 'droite';

/** Une ligne de pannes, et la bande de couverture de ce versant dont elle est chargée. */
export interface LigneDePannes {
  /** Abscisse transversale du point de toiture (mm). */
  readonly y: number;
  /** Bande portée, du milieu d'un intervalle au milieu du suivant : abscisses Y (mm). */
  readonly de: number;
  readonly a: number;
  /** Sa largeur suivant le rampant (mm). */
  readonly largeur: number;
}

export interface VersantDePannes {
  readonly cote: CoteDeVersant;
  /** Pente (rad). */
  readonly alpha: number;
  /** Nombre d'intervalles entre pannes, de l'égout au sommet. */
  readonly intervalles: number;
  /** Entraxe réel suivant le rampant (mm). */
  readonly entraxe: number;
  /** Bande de couverture de la panne la plus chargée (mm) : l'entraxe, sauf sans sablière ou sans faîtière. */
  readonly bande: number;
  /** De l'égout au sommet, panne de rive non comprise ; la faîtière y est avec ce qu'elle porte de CE côté. */
  readonly pannes: readonly LigneDePannes[];
}

/** La panne faîtière : à cheval sur les deux versants, elle n'appartient à aucun. */
export interface PanneFaitiere {
  /**
   * Inclinaison de sa section sur la verticale (rad), positive vers la droite. Elle est posée suivant
   * la bissectrice des deux versants : droite sous un toit symétrique, où son poids et la neige ne la
   * fléchissent que sur son axe fort.
   */
  readonly alpha: number;
  /** Ce qu'elle porte à gauche, puis à droite, et la pente de ce côté. */
  readonly versants: readonly [LigneDePannes & { readonly alpha: number }, LigneDePannes & { readonly alpha: number }];
}

/** Les versants du toit : deux, ou un seul quand il n'a qu'une pente. */
export const cotesDeVersant = (p: ProjectParams): readonly CoteDeVersant[] => (p.grid.roofType === 'monopente' ? ['gauche'] : ['gauche', 'droite']);

export const versantsDePannes = (p: ProjectParams): VersantDePannes[] => cotesDeVersant(p).map((cote) => versantDePannes(p, cote));

/** La faîtière, s'il y en a une : un toit à une pente n'a pas de faîtage. */
export function panneFaitiere(p: ProjectParams): PanneFaitiere | null {
  if (p.grid.roofType === 'monopente' || !p.secondary.purlins.ridgePurlin) return null;
  const [g, d] = (['gauche', 'droite'] as const).map((cote) => {
    const v = versantDePannes(p, cote);
    const l = v.pannes.at(-1) as LigneDePannes;
    return { ...l, de: Math.min(l.de, l.a), a: Math.max(l.de, l.a), alpha: v.alpha };
  }) as [PanneFaitiere['versants'][0], PanneFaitiere['versants'][1]];
  return { alpha: (d.alpha - g.alpha) / 2, versants: [g, d] };
}

/**
 * ⚠ La répartition se fait sur la longueur DÉVELOPPÉE du rampant : c'est l'entraxe suivant
 * la pente que la portée du bac impose, pas sa projection.
 */
export function versantDePannes(p: ProjectParams, cote: CoteDeVersant): VersantDePannes {
  const g = p.grid;
  const pu = p.secondary.purlins;
  const deuxPentes = g.roofType === 'bipente';
  const alpha = cote === 'gauche' ? leftSlopeRad(g) : rightSlopeRad(g);
  const { intervals, actualSpacing } = distribute(rafterLength(g, cote), pu.mode, pu.spacing, pu.count);

  const egout = cote === 'gauche' ? 0 : g.span;
  const sommet = deuxPentes ? ridgeY(g) : g.span;
  const ys: number[] = [];
  for (let k = pu.eavePurlin ? 0 : 1; k <= (pu.ridgePurlin ? intervals : intervals - 1); k++) {
    ys.push(egout + ((sommet - egout) * k) / intervals);
  }

  const pannes = ys.map((y, i) => {
    const avant = ys[i - 1];
    const apres = ys[i + 1];
    const de = avant === undefined ? egout : (avant + y) / 2;
    const a = apres === undefined ? sommet : (y + apres) / 2;
    return { y, de, a, largeur: Math.abs(a - de) / Math.cos(alpha) };
  });
  return {
    cote,
    alpha,
    intervalles: intervals,
    entraxe: actualSpacing,
    bande: Math.max(actualSpacing, ...pannes.map((x) => x.largeur)),
    pannes,
  };
}
