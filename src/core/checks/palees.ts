import type { ActionIntensities } from '../analysis/loadCases';
import { maillesDePignon, tetesDePalee } from '../build/buildBracing';
import { traveesDePalee } from '../build/palees';
import { casDeVent, ventSurPortique } from '../climat/zonesVent';
import type { Member } from '../geometry/member';
import type { BracingParams } from '../model/bracing';
import { ridgeHeight, ridgeY } from '../model/grid';
import type { ProjectParams } from '../model/project';
import type { ReactionPalee } from './types';

/**
 * LES PALÉES : ce que chaque diagonale de contreventement prend du vent, et ce qu'une palée en
 * rend à ses deux pieds.
 *
 * ⚠ CHEMINEMENT SIMPLIFIÉ, à connaître avant d'utiliser le résultat. Le vent qui frappe un PIGNON
 * se partage entre le sol, où les potelets le mènent droit aux fondations, et la toiture, où la
 * poutre au vent le conduit aux palées des deux long pans : moitié-moitié, puis à parts égales
 * entre les palées. Le vent de TRAVERS se partage de même entre le pied et la tête des poteaux ;
 * au pignon, la croix le tient. Un calcul complet tiendrait compte de la raideur de chaque palée.
 */

type Jeu = 'roof' | 'wall' | 'gable';
const JEUX: Readonly<Record<string, Jeu>> = { CVT: 'roof', CVP: 'wall', CVG: 'gable' };
const jeuDe = (m: Member): Jeu => JEUX[m.id.slice(0, 3)] ?? 'wall';

/**
 * Cette diagonale est-elle aussi comprimée ?
 *
 * ⚠ Dans une croix, le brin que le vent comprime flambe et l'autre prend tout : la vérifier
 * tendue suffit. Une diagonale seule, ou un brin de K, n'a pas de second : le vent contraire la
 * comprime, et elle sortait au taux d'une croix.
 */
export const comprimeeAussi = (p: ProjectParams, m: Member): boolean => m.role === 'contreventement' && p.bracing[jeuDe(m)].shape !== 'croix';

/** Ce plancher ne sert qu'à ne pas diviser par zéro : une diagonale d'aplomb ne retient rien. */
const COSINUS_MINIMAL = 0.05;

/** Effort d'une diagonale sous le vent, tendue ou comprimée, sans coefficient (N). */
export function effortDeDiagonale(p: ProjectParams, q: ActionIntensities, m: Member): number {
  const [dx, dy, dz] = [m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z].map(Math.abs) as [number, number, number];
  // Elle ne retient que ce qui suit son axe : plus elle est dressée, plus elle en prend.
  const pignon = jeuDe(m) === 'gable';
  const cos = (pignon ? dy : dx) / Math.max(1, Math.hypot(dx, dy, dz));
  return (pignon ? ventParCroixDePignon(p, q) : ventParPalee(p, q)) / Math.max(COSINUS_MINIMAL, cos);
}

/** Vent de pignon qui remonte à la toiture et descend par UNE palée d'un long-pan, sans coefficient (N). */
function ventParPalee(p: ProjectParams, q: ActionIntensities): number {
  // Aire du pignon : rectangle sous l'égout + triangle jusqu'au faîtage.
  const airePignon =
    (p.grid.span * p.grid.eaveHeight +
      (p.grid.span * (ridgeHeight(p.grid) - p.grid.eaveHeight)) / 2) /
    1e6; // m²
  const force = q.wMur * airePignon * 1000; // N
  const nPalees = Math.max(1, traveesDePalee(p).length);
  return force / 2 / (2 * nPalees);
}

/**
 * Vent de TRAVERS que retient UNE maille contreventée d'un pignon, sans coefficient (N).
 *
 * Le portique de pignon reprend une demi-travée. La moitié basse des long pans descend droit aux
 * pieds des poteaux ; la moitié haute et ce que la toiture pousse de côté arrivent en tête, et la
 * croix est supposée les tenir SEULE — le portique, qui l'aide, a sa propre vérification.
 *
 * ⚠ Elle recevait le vent qui frappe le pignon, celui des palées, divisé par 0,2 : le plancher
 * de son cosinus, puisqu'elle ne court pas le long du bâtiment. Onze fois l'effort réel.
 */
function ventParCroixDePignon(p: ProjectParams, q: ActionIntensities): number {
  const g = p.grid;
  const faite = ridgeHeight(g);
  const montee = faite - g.eaveHeight;
  const droit = g.roofType === 'monopente' ? faite : g.eaveHeight;
  /** Poussée en tête vers les y croissants (kN/m² × mm), chaque paroi pressée vers l'intérieur. */
  const poussee = (murs: readonly [number, number], versants: readonly [number, number]): number =>
    (murs[0] * g.eaveHeight - murs[1] * droit) / 2 + (versants[0] - versants[1]) * montee;
  const versants = (toit: (ya: number, yb: number) => number): [number, number] =>
    g.roofType === 'monopente' ? [toit(0, g.span), 0] : [toit(0, ridgeY(g)), toit(ridgeY(g), g.span)];

  const demiTravee = g.baySpacing / 2;
  const poussees =
    q.qp > 0
      ? casDeVent(g.roofType)
          .filter((c) => c.incidence === 'travers')
          .map((c) => {
            const v = ventSurPortique(g, c, 0, demiTravee);
            return q.qp * poussee([v.murGauche, v.murDroit], versants(v.toit));
          })
      : // Vent saisi : la pression sur la façade frappée, la succion sur toute la toiture.
        ([[q.wMur, 0], [0, q.wMur]] as const).map((murs) => poussee(murs, versants(() => -q.wToit)));
  return (Math.max(...poussees.map(Math.abs)) * demiTravee) / 1000 / maillesDePignon(p).length;
}

/**
 * Ce que chaque palée de long-pan rend à ses deux pieds.
 *
 * La diagonale tendue tire son pied le long du long-pan et le soulève ; l'autre
 * poteau est comprimé d'autant. Le couple se lit sur la palée entière : effort
 * en tête × hauteur = N × travée, quelle que soit la forme de la croix.
 */
export function reactionsDePalees(p: ProjectParams, q: ActionIntensities): ReactionPalee[] {
  const h = ventParPalee(p, q) / 1000;
  if (h <= 0) return [];
  const tetes = tetesDePalee(p);
  return traveesDePalee(p).flatMap((t) =>
    (['A', 'B'] as const).map((file, k) => ({
      pieds: [`${file}${t + 1}`, `${file}${t + 2}`] as const,
      h,
      n: (h * (tetes[k] as number)) / p.grid.baySpacing,
    })),
  );
}

/** Ce que le rapport doit dire de ces efforts. */
export function hypothesesDesPalees({ roof, wall, gable }: BracingParams): string[] {
  const poses = [roof, wall, gable].filter((x) => x.enabled);
  if (poses.length === 0) return [];
  return [
    'Contreventements : la moitié du vent de pignon passe par la toiture et se partage à parts égales entre les palées des deux long pans.' +
      (gable.enabled
        ? ' Au pignon, les croix sont supposées tenir seules, à parts égales, le vent de travers de leur demi-travée : la moitié haute des ' +
          'long pans et la toiture. Ni l’aide du portique de pignon, ni ce que la toiture contreventée leur amènerait du portique voisin ne sont comptés.'
        : '') +
      (poses.some((x) => x.shape !== 'croix')
        ? ' Une diagonale seule ou un brin de K est vérifié tendu et comprimé, au flambement sur toute sa longueur : le vent souffle dans les deux sens.'
        : ''),
  ];
}
