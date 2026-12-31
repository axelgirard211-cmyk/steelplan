import type { SteelGradeId } from '../../catalog/types';
import type { BoltSpec } from '../../model/connections';
import { ftRd } from '../boulons';
import { troncon } from './troncon';

/**
 * MÉTHODE DES RANGÉES — EN 1993-1-8 § 6.2.7.2.
 *
 * Le moment d'une platine d'about est repris par des rangées de boulons tendues,
 * chacune avec son bras de levier jusqu'au centre de compression. Une rangée
 * vaut ce que vaut son composant le plus faible : la platine, la semelle du
 * poteau, l'une des deux âmes.
 *
 * ⚠ Et les rangées ne travaillent pas seules. Deux rangées voisines partagent la
 * même tôle : leur GROUPE plastifie sous un effort inférieur à la somme de ce
 * que chacune aurait pris isolée. L'ignorer — additionner des rangées calculées
 * une à une — surestime un genou de portique de 20 à 40 %. Chaque rangée est
 * donc plafonnée par ce que laissent celles qui sont au-dessus d'elle, pour
 * chaque groupe possible et pour chaque composant.
 */

export interface LongueursEfficaces {
  readonly circulaire: number;
  readonly nonCirculaire: number;
}

/**
 * Lignes de plastification d'un groupe de rangées (tableaux 6.4 et 6.6), `pas`
 * étant les entraxes entre ses rangées — vide pour une rangée seule.
 *
 * `about` est la distance d'une rangée d'extrémité au bord libre de la tôle,
 * quand rien ne la borde : tête de poteau sans raidisseur. La plastification y
 * débouche plus tôt.
 *
 * ⚠ Le bénéfice d'une semelle ou d'un raidisseur voisin (coefficient α de la
 * figure 6.11) n'est PAS compté : la valeur retenue est celle d'une rangée
 * courante, que α ne peut qu'augmenter.
 */
export function longueursDuGroupe(m: number, e: number, pas: readonly number[], about: readonly number[] = []): LongueursEfficaces {
  const somme = pas.reduce((s, p) => s + p, 0);
  const bout = { circulaire: Math.PI * m, nonCirculaire: 2 * m + 0.625 * e };
  const bouts = [0, 1].map((k) => {
    const e1 = about[k];
    return e1 === undefined || !Number.isFinite(e1)
      ? bout
      : { circulaire: Math.min(bout.circulaire, 2 * e1), nonCirculaire: Math.min(bout.nonCirculaire, e1) };
  }) as [typeof bout, typeof bout];
  return {
    circulaire: bouts[0].circulaire + bouts[1].circulaire + 2 * somme,
    nonCirculaire: bouts[0].nonCirculaire + bouts[1].nonCirculaire + somme,
  };
}

/** Un composant tendu : ce que tiennent ENSEMBLE les rangées de `debut` à `fin` (comprises). */
export interface ComposantTendu {
  readonly nom: string;
  readonly groupe: (debut: number, fin: number) => number;
  /** Une semelle ou un raidisseur sépare-t-il la rangée `i` de la suivante ? */
  readonly separe?: (i: number) => boolean;
}

/** Tôle tendue en flexion — platine ou semelle de poteau — modélisée par tronçons en T. */
export function toleFlechie(o: {
  readonly nom: string;
  readonly tp: number;
  readonly nuance: SteelGradeId;
  readonly boulon: BoltSpec;
  readonly m: number;
  /** Pince de CETTE tôle, qui fixe la longueur des lignes de plastification. */
  readonly e: number;
  /** Pince la plus courte des deux tôles serrées : c'est là que s'appuie l'effet de levier. */
  readonly eMini: number;
  readonly longueurs: (debut: number, fin: number) => LongueursEfficaces;
  readonly separe?: (i: number) => boolean;
}): ComposantTendu {
  return {
    nom: o.nom,
    ...(o.separe ? { separe: o.separe } : {}),
    groupe: (debut, fin) => {
      const l = o.longueurs(debut, fin);
      return troncon(
        {
          leff: Math.min(l.circulaire, l.nonCirculaire),
          leff2: l.nonCirculaire,
          tp: o.tp,
          m: o.m,
          e: o.eMini,
          nBoulons: 2 * (fin - debut + 1),
        },
        o.boulon,
        o.nuance,
      ).ftRd;
    },
  };
}

export interface Rangee {
  /** Bras de levier jusqu'au centre de compression (mm). */
  readonly bras: number;
  /** Effort de traction que tient la rangée, groupes compris (N). */
  readonly ftRd: number;
  /** Composant qui la limite. */
  readonly composant: string;
}

/**
 * Résistance de chaque rangée, de la plus éloignée du centre de compression à la
 * plus proche. `bras` est rangé dans cet ordre.
 */
export function rangeesTendues(bras: readonly number[], composants: readonly ComposantTendu[], boulon: BoltSpec): Rangee[] {
  const out: Rangee[] = [];
  const limiteFragile = 1.9 * ftRd(boulon);
  for (const [r, h] of bras.entries()) {
    if (h <= 0) {
      out.push({ bras: Math.max(0, h), ftRd: 0, composant: 'rangée au droit de la compression' });
      continue;
    }
    let ft = Infinity;
    let composant = '';
    const plafonner = (valeur: number, nom: string): void => {
      if (valeur < ft) {
        ft = Math.max(0, valeur);
        composant = nom;
      }
    };
    for (const c of composants) {
      plafonner(c.groupe(r, r), c.nom);
      let deja = 0;
      for (let k = r - 1; k >= 0; k--) {
        if (c.separe?.(k)) break;
        deja += (out[k] as Rangee).ftRd;
        plafonner(c.groupe(k, r) - deja, c.nom);
      }
    }
    /*
     * ⚠ § 6.2.7.2(9). Une rangée qui résiste par ses BOULONS casse sans
     * s'allonger : les suivantes n'ont pas le temps de prendre leur effort
     * plastique. Elles sont alors limitées à la répartition élastique, au
     * prorata des bras de levier.
     */
    const fragile = out.find((x) => x.ftRd > limiteFragile);
    if (fragile) plafonner((fragile.ftRd * h) / fragile.bras, 'boulons');
    out.push({ bras: h, ftRd: ft, composant });
  }
  return out;
}

export interface Traction {
  /** Effort de chaque rangée sous le moment demandé (N). */
  readonly efforts: readonly number[];
  readonly somme: number;
}

export const momentDesRangees = (rangees: readonly Rangee[]): number => rangees.reduce((s, r) => s + r.ftRd * r.bras, 0);

/**
 * Rangées mobilisées par un moment : les plus éloignées d'abord, qui ont le plus
 * grand bras de levier.
 *
 * C'est la réciproque exacte de la méthode de la norme, qui réduit les rangées
 * basses quand la compression ne suit pas : l'assemblage tient `moment` si et
 * seulement si le poteau tient la somme rendue ici. Au-delà de ce que les
 * rangées peuvent prendre, tout est extrapolé — le taux dépasse alors 1 partout,
 * ce qui est la vérité.
 */
export function rangeesMobilisees(rangees: readonly Rangee[], moment: number): Traction {
  const mRd = momentDesRangees(rangees);
  if (moment <= 0 || mRd <= 0) return { efforts: rangees.map(() => 0), somme: 0 };
  const depassement = Math.max(1, moment / mRd);
  let reste = moment / depassement;
  const efforts = rangees.map((r) => {
    if (r.bras <= 0 || reste <= 0) return 0;
    const f = Math.min(r.ftRd, reste / r.bras);
    reste -= f * r.bras;
    return f * depassement;
  });
  return { efforts, somme: efforts.reduce((s, f) => s + f, 0) };
}
