import { rafterLength, ridgeY } from './grid';
import type { ProjectParams } from './project';
import { versantDePannes, type CoteDeVersant } from './versants';

/**
 * LES PANNEAUX DE LA POUTRE AU VENT.
 *
 * ⚠ Elle n'avait qu'une croix par versant, quelle que soit sa longueur. Sur un versant de 24 m et
 * des travées de 6 m, la diagonale n'est plus qu'à 14° de la traverse : elle tire quatre fois
 * l'effort qu'elle retient, ne se livre plus d'une pièce et, vers 30 m, ne trouve plus la place
 * d'un gousset.
 *
 * Au-delà, le versant se découpe au droit de PANNES : ce sont elles, d'une traverse à l'autre, qui
 * font les montants de la poutre. Sans panne il n'y a pas de montant, donc pas de panneau.
 */

/** Longueur de versant au-delà de laquelle la poutre au vent se découpe (mm). */
export const VERSANT_EN_PANNEAUX = 24_000;

/** Ce qu'une diagonale parcourt au plus le long du versant, en travées : à 34° au moins de la traverse. */
const PORTEE_EN_TRAVEES = 1.5;
/** Entre ses deux nœuds, une diagonale qui sort d'un tube de 12 m (mm). */
const DIAGONALE_MAXI = 11_900;
/** Sur des travées si larges qu'aucune diagonale ne sort d'un tube de 12 m : des panneaux qui restent raisonnables, en travées. */
const PORTEE_MINI_EN_TRAVEES = 0.75;

/** Abscisses Y des nœuds de la poutre au vent sur un versant, de l'égout au sommet (mm). */
export function noeudsDePoutreAuVent(p: ProjectParams, cote: CoteDeVersant): number[] {
  const g = p.grid;
  const egout = cote === 'gauche' ? 0 : g.span;
  const sommet = g.roofType === 'monopente' ? g.span : ridgeY(g);
  const entier = [egout, sommet];
  const L = rafterLength(g, cote);
  if (L <= VERSANT_EN_PANNEAUX || !p.secondary.purlins.enabled) return entier;

  const pannes = versantDePannes(p, cote).pannes.map((l) => l.y).filter((y) => Math.abs(y - egout) > 1 && Math.abs(y - sommet) > 1);
  const longueur = (a: number, b: number): number => (Math.abs(b - a) / Math.abs(sommet - egout)) * L;
  // En K, chaque brin s'arrête au milieu du panneau.
  const portee = (a: number, b: number): number => longueur(a, b) / (p.bracing.roof.shape === 'k' ? 2 : 1);
  const e = g.baySpacing;
  const maxi = Math.max(PORTEE_MINI_EN_TRAVEES * e, Math.min(PORTEE_EN_TRAVEES * e, Math.sqrt(Math.max(0, DIAGONALE_MAXI ** 2 - e ** 2))));

  let noeuds = entier;
  for (let n = 2; n <= pannes.length + 1; n++) {
    noeuds = [egout, ...repartir(pannes, n, egout, sommet), sommet];
    if (noeuds.slice(1).every((y, i) => portee(noeuds[i] as number, y) <= maxi)) break;
  }
  return noeuds;
}

/** Les n − 1 pannes, toutes différentes, qui coupent le versant au plus près de n parts égales. */
function repartir(pannes: readonly number[], n: number, egout: number, sommet: number): number[] {
  const out: number[] = [];
  let suivante = 0;
  for (let k = 1; k < n; k++) {
    const visee = egout + ((sommet - egout) * k) / n;
    let mieux = suivante;
    // Il en reste assez derrière pour les coupes suivantes.
    for (let i = suivante; i <= pannes.length - (n - k); i++) {
      if (Math.abs((pannes[i] as number) - visee) < Math.abs((pannes[mieux] as number) - visee) - 1e-6) mieux = i;
    }
    out.push(pannes[mieux] as number);
    suivante = mieux + 1;
  }
  return out;
}

/** La poutre au vent qu'il faudrait découper et qui ne peut pas l'être, faute de pannes. */
export function croixTropCouchee(p: ProjectParams): boolean {
  const cotes: readonly CoteDeVersant[] = p.grid.roofType === 'monopente' ? ['gauche'] : ['gauche', 'droite'];
  return p.bracing.roof.enabled && cotes.some((c) => rafterLength(p.grid, c) > VERSANT_EN_PANNEAUX && noeudsDePoutreAuVent(p, c).length === 2);
}
