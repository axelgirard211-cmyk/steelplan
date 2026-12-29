import { decimal } from '../math/nombre';
import { buildingLength, leftSlopeRad, ridgeHeight, rightSlopeRad, type GridParams } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { rad2deg } from '../math/tolerance';
import { chargeNeige, type ChargeNeige } from './neige';
import {
  arrondi,
  coefficientsParoi,
  coefficientsToiture,
  CPI_NEGATIF,
  CPI_POSITIF,
  pressionDynamique,
  succionMaximale,
  zonageToiture,
  type CoefficientsParoi,
  type CoefficientsToiture,
  type PressionDynamique,
  type ZonageToiture,
} from './vent';
import { ventDesPannes, type VentDesPannes } from './ventPannes';
import { casDeVent, egoutHautAuVent } from './zonesVent';

export * from './neige';
export * from './vent';

/**
 * CHARGES CLIMATIQUES DÉDUITES DU SITE.
 *
 * ⚠ Jusqu'ici, neige et vent étaient quatre nombres tapés à la main sans qu'on
 * sache d'où ils venaient. Ce module les DÉDUIT de la commune : région de neige,
 * région de vent, catégorie de terrain, altitude. Ce sont quatre données que le
 * projeteur connaît toujours et qui, elles, se vérifient sur une carte.
 *
 * La saisie manuelle reste possible et reste le mode par défaut d'un projet
 * ancien : un fichier enregistré avant ce module n'a pas de site, et ses charges
 * ne doivent pas changer sous lui.
 */

export interface ChargesClimatiques {
  readonly neige: ChargeNeige;
  readonly vent: PressionDynamique;
  readonly paroi: CoefficientsParoi;
  /** Coefficients de toiture du versant dont l'angle est le plus aspiré. */
  readonly toiture: CoefficientsToiture;
  /** Ceux de chaque versant, de gauche à droite ; un seul quand les pentes sont égales. */
  readonly toitures: readonly CoefficientsToiture[];
  readonly zonage: ZonageToiture;
  /** Succion des angles : celle que reçoit la fixation du bac. */
  readonly cpeAngles: number;
  /** Succion de la panne la plus aspirée des deux versants. */
  readonly cpePannes: number;
  /** Versant par versant : ce que reçoivent ses pannes. */
  readonly pannes: readonly VentDesPannes[];
  /**
   * Ce qui alimente le modèle de charges, en kN/m². Les portiques reçoivent le
   * vent zone par zone ; ces deux valeurs enveloppes servent à l'ossature
   * secondaire, et à l'affichage.
   */
  readonly valeurs: {
    readonly neige: number;
    readonly neigeAccidentelle: number;
    readonly ventPression: number;
    readonly ventDepression: number;
  };
}

export function chargesClimatiques(p: ProjectParams): ChargesClimatiques {
  const g = p.grid;
  const site = p.site;
  const pentes = pentesDesVersants(g);

  /*
   * ⚠ La neige glisse d'un versant raide, pas de celui d'en face : µ1 est celui du versant le
   * MOINS pentu, retenu pour les deux. La pente gauche décidait pour le toit entier, et un
   * versant plat face à un versant à 45° ne recevait que la moitié de sa neige.
   */
  const neige = chargeNeige(site.zoneNeige, site.altitude, Math.min(...pentes));

  /*
   * ⚠ La hauteur de référence est celle du FAÎTAGE, pas de l'égout. C'est la
   * cote la plus haute du bâtiment, donc celle où le vent est le plus fort, et
   * l'EN 1991-1-4 § 7.2.2 impose de la retenir pour un bâtiment dont la hauteur
   * ne dépasse pas la largeur. Prendre l'égout sous-estimerait la pression de la
   * hauteur du pignon.
   */
  const vent = pressionDynamique(site.zoneVent, site.terrain, ridgeHeight(g) / 1000);

  /*
   * h/d : hauteur du bâtiment sur sa dimension DANS LE SENS DU VENT. Le vent
   * transversal, celui qui dimensionne le portique, traverse la portée.
   */
  const h = ridgeHeight(g) / 1000;
  const paroi = coefficientsParoi(h, g.span / 1000);
  const toitures = pentes.map(coefficientsToiture);
  const toiture = toitures.reduce((a, b) => (succionMaximale(b) < succionMaximale(a) ? b : a));
  // Vent transversal : il traverse la PORTÉE, la longueur du bâtiment lui est
  // perpendiculaire.
  const zonage = zonageToiture(toiture, buildingLength(g) / 1000, g.span / 1000, h);
  const pannes = ventDesPannes(p);
  const cpePannes = Math.min(...pannes.map((v) => v.succion)) + CPI_POSITIF;

  return {
    neige,
    vent,
    paroi,
    toiture,
    toitures,
    zonage,
    cpeAngles: g.roofType === 'monopente' ? Math.min(zonage.cpePointe, egoutHautAuVent(toiture.pente).F) : zonage.cpePointe,
    cpePannes,
    pannes,
    valeurs: {
      neige: arrondi(neige.s),
      neigeAccidentelle: arrondi(neige.sAccidentelle),
      /*
       * ⚠ La pression INTÉRIEURE entre dans les deux valeurs, avec le signe le
       * plus défavorable pour chacune. Sur la paroi au vent c'est la dépression
       * intérieure qui aggrave, sur la toiture aspirée c'est la surpression.
       * L'omettre — ce que faisait la saisie manuelle — sous-estime l'enveloppe
       * de 20 à 30 %.
       */
      ventPression: arrondi(vent.qp * (paroi.D - CPI_NEGATIF)),
      /*
       * ⚠ La succion de la panne la plus exposée, pas la moyenne de la toiture. La
       * moyenne vaut pour une résultante — c'est pourquoi les portiques reçoivent
       * désormais chaque zone pour sa part —, mais une panne ne reçoit que la bande
       * où elle se trouve, et toutes ont le même profil : voir `ventPannes.ts`.
       */
      ventDepression: arrondi(Math.abs(vent.qp * (cpePannes - CPI_POSITIF))),
    },
  };
}

/** Pentes du toit en degrés, de gauche à droite ; une seule quand les deux versants sont égaux. */
const pentesDesVersants = (g: GridParams): number[] => [...new Set([leftSlopeRad(g), rightSlopeRad(g)])].map((a) => Math.abs(rad2deg(a)));

/**
 * Charges effectivement employées par le calcul.
 *
 * En mode `eurocode` elles viennent du site ; en mode `manuel` elles restent
 * celles que l'utilisateur a saisies. Le poids propre et l'exploitation ne
 * dépendent pas du climat et ne sont jamais recalculés.
 */
export function chargesEffectives(p: ProjectParams): ProjectParams['loads']['loads'] {
  if (p.site.mode === 'manuel') return p.loads.loads;
  const c = chargesClimatiques(p).valeurs;
  return { ...p.loads.loads, ...c };
}

/**
 * Modèle de charges effectif, site compris.
 *
 * ⚠ UN SEUL point d'entrée. Les combinaisons et les intensités doivent voir les
 * mêmes valeurs : les alimenter séparément, c'est se donner l'occasion de
 * combiner une neige et d'en appliquer une autre.
 */
export function modeleDeCharges(p: ProjectParams): ProjectParams['loads'] {
  return { ...p.loads, loads: chargesEffectives(p), factors: facteursEffectifs(p) };
}

/** Altitude au-delà de laquelle la neige change de facteurs ψ, NF EN 1990/NA tableau A1.1. */
export const ALTITUDE_PSI_NEIGE = 1000;

/**
 * Facteurs de combinaison effectivement employés.
 *
 * ⚠ ψ0 de la neige n'est PAS une constante : l'annexe nationale française de
 * l'EN 1990 (tableau A1.1) le porte de 0,5 à 0,7 pour un site au-dessus de
 * 1000 m (ψ1 = 0,5 et ψ2 = 0,2, contre 0,2 et 0 en plaine). En montagne la neige
 * dure tout l'hiver : elle accompagne le vent bien plus souvent qu'en plaine.
 * Garder 0,5 sous-estimait de 29 % la neige d'accompagnement de « 1,35 G + 1,5 W
 * + 1,5 ψ0 S », la combinaison qui gouverne les poteaux d'un bâtiment de
 * station. ψ1 et ψ2 ne servent pas : SteelPlan ne forme ni combinaison fréquente
 * ni quasi permanente.
 *
 * L'altitude n'est connue qu'en mode Eurocode. La valeur saisie est conservée si
 * elle est plus sévère : on ne réduit jamais un choix de l'ingénieur.
 */
export function facteursEffectifs(p: ProjectParams): ProjectParams['loads']['factors'] {
  const f = p.loads.factors;
  if (p.site.mode === 'manuel' || p.site.altitude <= ALTITUDE_PSI_NEIGE) return f;
  return { ...f, psi0Neige: Math.max(f.psi0Neige, 0.7) };
}

/** Lignes d'hypothèses décrivant le climat retenu, pour le rapport. */
export function hypothesesClimat(p: ProjectParams): string[] {
  // La dissymétrie ne dépend que de la forme de la toiture : elle vaut aussi
  // pour une neige saisie.
  const bipente = p.grid.roofType === 'bipente';
  const repartition = bipente
    ? ['Neige répartie uniformément, puis réduite de moitié sur un versant et sur l’autre (EN 1991-1-3 § 5.3.3, figure 5.3).']
    : [];
  if (p.site.mode === 'manuel') {
    return [
      'Neige et vent SAISIS À LA MAIN : le logiciel ne les a ni calculés ni vérifiés. ' +
        'Basculer le site en mode Eurocode les déduit de la région et de l’altitude, et applique le vent par zones.',
      ...repartition,
    ];
  }

  const c = chargesClimatiques(p);
  const n = c.neige;
  const v = c.vent;
  const z = (x: readonly [number, number]): string =>
    `${decimal(x[0], 2)} / ${decimal(x[1], 2)}`;

  const deuxPentes = c.toitures.length > 1;
  // Une seule succion quand les pannes des deux versants la partagent.
  const pannes = c.pannes.filter((x, i) => i === 0 || Math.abs(x.succion - (c.pannes[0]?.succion ?? 0)) > 0.005);
  const nom = (cote: 'gauche' | 'droite'): string => (cote === 'gauche' ? 'gauche' : 'droit');
  // Pressions intérieures essayées : les deux quand le vent aspire, la seule qui aggrave quand il pousse.
  const rentrant = `cpi ${decimal(CPI_NEGATIF, 1)}`;
  const lesDeux = `cpi +${decimal(CPI_POSITIF, 1)} puis ${decimal(CPI_NEGATIF, 1)}`;

  const out = [
    `Neige EN 1991-1-3 : région ${n.sol.zone} à ${n.sol.altitude} m ⇒ sk = ${decimal(n.sol.sk, 2)} kN/m², ` +
      `µ1 = ${decimal(n.mu1, 2)}${deuxPentes ? ' (versant le moins pentu, retenu pour les deux)' : ''} ⇒ s = ${decimal(n.s, 2)} kN/m².`,
    ...repartition,
    `Vent EN 1991-1-4 : région ${p.site.zoneVent}, terrain ${p.site.terrain}, ze = ${decimal(v.ze, 1)} m ⇒ ` +
      `vb = ${decimal(v.vb, 0)} m/s, vm = ${decimal(v.vm, 1)} m/s, qp = ${decimal(v.qp, 3)} kN/m².`,
    `Coefficients de paroi : D = ${decimal(c.paroi.D, 2)} (au vent), E = ${decimal(c.paroi.E, 2)} (sous le vent), ` +
      `A ${decimal(c.paroi.A, 1)} · B ${decimal(c.paroi.B, 1)} · C ${decimal(c.paroi.C, 1)} (parois parallèles au vent).`,
    ...c.toitures.map(
      (t, i) =>
        `Coefficients de toiture, vent de travers (négatif / positif)${deuxPentes ? `, versant ${nom(i === 0 ? 'gauche' : 'droite')}` : ''} : ` +
        `F ${z(t.F)} · G ${z(t.G)} · H ${z(t.H)} · I ${z(t.I)} · J ${z(t.J)}.`,
    ),
    `Portiques : vent PAR ZONES, en ${casDeVent(p.grid.roofType).length} cas — de travers dans les deux sens, ` +
      (bipente
        ? `versant au vent aspiré (${lesDeux}), poussé seul ou les deux versants poussés ensemble (${rentrant})`
        : `toiture aspirée (${lesDeux}) ou poussée par le vent qui frappe l’égout bas (${rentrant})`) +
      `, puis sur pignon (${lesDeux}). Chaque paroi reçoit qp × (cpe − cpi) ` +
      `de sa zone : D et E sur les long-pans, F à ${bipente ? 'J' : 'H'} en toiture, A à C et F à I sous vent de pignon. Le portique ` +
      'courant reçoit la bande de la première file intérieure, la plus exposée.',
    `Pannes : succion ${pannes
      .map((x) => `${x.zone}, cpe = ${decimal(x.succion + CPI_POSITIF, 2)}${pannes.length > 1 ? ` (versant ${nom(x.cote)})` : ''}`)
      .join(' et ')}, augmentée de cpi = +${decimal(CPI_POSITIF, 2)} ; ` +
      `lisses : pression D, augmentée de cpi = ${decimal(CPI_NEGATIF, 2)}, ou succion d’angle A, augmentée de cpi = +${decimal(CPI_POSITIF, 2)} ; ` +
      `potelets : pression D. La pointe des angles F (${decimal(c.cpeAngles, 2)}) dimensionne la fixation du bac, que SteelPlan ne vérifie pas.`,
    'Coefficients cpe,10 RECOMMANDÉS par l’EN 1991-1-4 (tableaux 7.1, 7.3a-b, 7.4a-b). L’annexe nationale ' +
      'française remplace le tableau 7.4a : ses valeurs ne sont pas appliquées ici et sont à contrôler.',
    `Pression intérieure prise à +${decimal(CPI_POSITIF, 2)} et à ${decimal(CPI_NEGATIF, 2)} (EN 1991-1-4 § 7.2.9), ` +
      'bâtiment sans face dominante.',
    'Vent sur pignon : la pression sur le pignon lui-même descend par les potelets et la poutre au vent, ' +
      'calculés par le cheminement simplifié des contreventements.',
  ];
  if (p.site.altitude > ALTITUDE_PSI_NEIGE) {
    out.push(
      `Site à ${p.site.altitude} m, au-dessus de ${ALTITUDE_PSI_NEIGE} m : ψ0 de la neige porté à ` +
        `${decimal(facteursEffectifs(p).psi0Neige, 2)} (NF EN 1990/NA, tableau A1.1).`,
    );
  }
  if (n.sAccidentelle > 0) {
    out.push(
      `Région ${n.sol.zone} : charge de neige ACCIDENTELLE sAd = ${decimal(n.sol.sAd, 2)} kN/m² au sol, ` +
        `soit ${decimal(n.sAccidentelle, 2)} kN/m² en toiture, vérifiée sous combinaison accidentelle.`,
    );
  }
  return out;
}
