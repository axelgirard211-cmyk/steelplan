import { decimal } from '../math/nombre';
import { getProfile } from '../catalog/index';
import { entraxePotelets } from '../build/secondaire/facades';
import type { StructuralModel } from '../build/types';
import type { SteelGradeId } from '../catalog/types';
import { ponderer, surDeuxAppuis, uniforme } from '../analysis/poutre';
import { cutLengths, type Member, type MemberRole } from '../geometry/member';
import { leftSlopeRad, rightSlopeRad } from '../model/grid';
import { coefficientsToiture, CPI_NEGATIF } from '../climat/vent';
import { rad2deg } from '../math/tolerance';
import type { ProjectParams } from '../model/project';
import type { ActionId, ActionIntensities, Combination } from '../analysis/loadCases';
import { chargesDesChevetres, type ChargeDeChevetre } from './chevetres';
import { verifierElement } from './element';
import { bandesDesLisses } from './lisses';
import { semelleLibreComprimee } from './semelleLibre';
import type { TractionDiagonale } from './assemblages/contreventement';
import { ventParPalee } from './palees';
import type { Reprise, Reprises } from './reprises';
import type { SuiviDesPieces } from './retouches';
import { fusionner, pire, type CheckLine, type NonVerifie, type PiedDeFacade } from './types';

/**
 * OSSATURE SECONDAIRE ET CONTREVENTEMENT.
 *
 * Pannes, lisses, potelets, chevêtres et diagonales ne font pas partie du
 * portique : les inclure dans le modèle plan n'aurait aucun sens, ils travaillent
 * dans d'autres plans. Leurs sollicitations se calculent analytiquement — poutre
 * sur deux appuis, ou barre tendue — ce qui est ici exact et non approché.
 *
 * ⚠ Ce module existe pour que le code couleur 3D n'ait AUCUN trou : chaque barre
 * visible dans la vue doit avoir un taux de travail. Une pièce grise dans un
 * modèle coloré serait interprétée comme « vérifiée », alors qu'elle signifierait
 * « oubliée ».
 */

const E = 210_000;
const SANS_RETOUCHE: Reprises = new Map();

export function checkSecondary(
  p: ProjectParams,
  model: StructuralModel,
  q: ActionIntensities,
  combs: readonly Combination[],
  retouches: { readonly parts: Reprises; readonly suivi: SuiviDesPieces } | null = null,
): { lines: CheckLine[]; exclus: NonVerifie[]; piedsDeFacade: PiedDeFacade[]; tractions: TractionDiagonale[] } {
  const parts = retouches?.parts ?? SANS_RETOUCHE;
  const bandes = bandesDesLisses(p, model);
  const bande = (m: Member): number => bandes.get(m.id) ?? 0;
  const chevetres = chargesDesChevetres(p, model, q, bandes);
  /*
   * Un représentant par repère : deux pièces interchangeables ont, par construction, la
   * même vérification. ⚠ Sauf une lisse, posée à plusieurs niveaux : la plus chargée répond
   * pour toutes. Sauf autour d'une ouverture — le même montant borde un portail de 5 m et une
   * porte de 1 m —, et sauf si la main a changé ce qui les entoure : de deux pannes identiques,
   * celle dont la voisine est effacée porte davantage. Il y a alors un représentant par charge
   * reprise.
   */
  const parRepere = new Map<string, Member[][]>();
  const empreinte = (m: Member): string => JSON.stringify([parts.get(m.id) ?? null, chevetres.has(m.id), chevetres.get(m.id) ?? null, Math.round(bande(m))]);
  for (const m of model.members) {
    if (PORTIQUE.includes(m.role) || retouches?.suivi.ecartee(m)) continue;
    const l = parRepere.get(m.mark) ?? [];
    parRepere.set(m.mark, l);
    const parCharge = retouches !== null || chevetres.has(m.id);
    const i = l.findIndex(([x]) => x !== undefined && (parCharge ? empreinte(x) === empreinte(m) : !chevetres.has(x.id)));
    if (i < 0) l.push([m]);
    else if (parCharge) l[i]?.push(m);
    else if (bande(m) > bande(l[i]?.[0] as Member)) l[i] = [m];
  }

  const lines: CheckLine[] = [];
  const exclus: NonVerifie[] = [];
  const piedsDeFacade: PiedDeFacade[] = [];
  const tractions: TractionDiagonale[] = [];
  for (const groupes of parRepere.values()) {
    const m = groupes[0]?.[0] as Member;
    const raison = RAISONS[m.role];
    if (raison) {
      exclus.push({ mark: m.mark, role: m.role, raison });
      continue;
    }
    // La main a défait son ouverture : ce que reçoit cette barre ne se lit plus nulle part.
    const defaite = (x: Member): boolean => retouches !== null && (chevetres.get(x.id) === null || (x.role === 'chevetre' && !chevetres.has(x.id)));
    for (const x of groupes.flat().filter(defaite)) retouches?.suivi.exclure(x, x.role === 'chevetre' ? CHEVETRE_SEUL : LISSE_DE_TETE_SEULE);
    const semblables = groupes.filter((l) => !l.some(defaite));
    if (semblables.length === 0) continue;

    let meilleure: CheckLine | null = null;
    let pied: PiedDeFacade | null = null;
    let traction: TractionDiagonale | null = null;
    for (const [pareilles, comb] of semblables.flatMap((x) => combs.map((c) => [x, c] as const))) {
      const piece = pareilles[0] as Member;
      /*
       * ⚠ Une panne reçoit le vent dans les DEUX sens : aspirée (dépression) ou
       * poussée (pression descendante, EN 1991-1-4 tableau 7.4a, valeurs
       * positives, aggravées par la dépression intérieure cpi = −0,3). Chaque
       * combinaison avec vent est examinée sous les deux, et la pire est
       * retenue : sans cela, la neige dominante était même SOULAGÉE par le vent
       * d'accompagnement, compté en soulèvement.
       */
      const sens: readonly SensVent[] = m.role === 'panne' && (comb.factors.W ?? 0) !== 0 ? ['souleve', 'pousse'] : ['souleve'];
      let ligne: CheckLine | null = null;
      const charge = chevetres.get(piece.id);
      for (const sv of sens) {
        const brute = verifier(p, model, q, comb, piece, bande(piece), charge ?? undefined, sv, parts.get(piece.id));
        if (!brute) continue;
        const l = retouches?.suivi.dite(brute, pareilles) ?? brute;
        ligne = ligne ? fusionner(ligne, l) : l;
        if (retouches) for (const y of pareilles) retouches.suivi.noter(y, brute);
      }
      if (ligne) meilleure = meilleure ? fusionner(meilleure, ligne) : ligne;
      // Le pied d'un potelet rend la moitié du vent, V = qL/2 ; celui d'un montant, ce que sa
      // tête ne prend pas.
      const v = charge?.pied ? ((comb.factors.W ?? 0) * charge.pied.vent) / 1000 : Math.abs(ligne?.vEd ?? 0);
      if (ligne && (m.role === 'potelet' || charge?.pied) && comb.kind === 'ELU' && (!pied || v > pied.v)) {
        const n = Math.abs(ligne.nEd);
        const sans = (effort: number, gamma: number | undefined): number => (gamma ? effort / gamma : 0);
        pied = {
          mark: m.mark,
          role: m.role === 'potelet' ? 'potelet' : 'chevetre',
          n,
          v,
          combinaison: ligne.combinaison,
          poids: sans(n, comb.factors.G),
          ventSeul: sans(v, comb.factors.W),
        };
      }
      // L'attache d'une diagonale se vérifie sous sa traction MAXIMALE, pas sous
      // la combinaison qui gouverne le taux de la barre.
      if (ligne && m.role === 'contreventement' && comb.kind === 'ELU' && (!traction || Math.abs(ligne.nEd) > traction.n)) {
        traction = { mark: m.mark, n: Math.abs(ligne.nEd), combinaison: ligne.combinaison };
      }
    }
    if (pied) piedsDeFacade.push(pied);
    if (traction) tractions.push(traction);
    if (meilleure) lines.push(meilleure);
    else {
      exclus.push({
        mark: m.mark,
        role: m.role,
        raison: 'sollicitations non déterminables avec les paramètres actuels',
      });
    }
  }
  return { lines, exclus, piedsDeFacade, tractions };
}

/**
 * Rôles hors du domaine de vérification, et la raison exacte.
 *
 * Les échantignolles sont des pièces d'assemblage : leur vérification relève du
 * calcul d'attache (cisaillement du boulon, flexion de l'aile sous l'excentrement
 * de la réaction de panne), pas du calcul de barre. Les barres libres sont, par
 * définition, sans rôle statique connu du logiciel.
 */
const RAISONS: Partial<Record<MemberRole, string>> = {
  attache:
    'pièce d’assemblage : relève du calcul d’attache (boulon et aile sollicités par ' +
    'la réaction de panne excentrée), non du calcul de barre',
  equerre:
    'pièce d’assemblage : équerre d’angle soudée, relève du calcul d’attache de la lisse',
  libre: 'barre ajoutée manuellement : son rôle statique n’est pas connu du logiciel',
};

const CHEVETRE_SEUL = 'un montant de son ouverture manque, ou ne tient plus : ce que cette barre reçoit de la façade n’est pas connu';
const LISSE_DE_TETE_SEULE = 'un montant de l’ouverture qu’elle tient manque, ou ne tient plus : ce que l’autre lui apporte n’est pas connu';

const PORTIQUE: readonly MemberRole[] = [
  'poteau',
  'traverse',
  'console',
  'membrure-sup',
  'membrure-inf',
  'montant',
  'diagonale',
];

/* ------------------------------------------------------------------ */

/** Sens du vent sur la toiture, pour une panne. */
type SensVent = 'souleve' | 'pousse';

/**
 * Pression de vent DESCENDANTE sur une panne (kN/m², perpendiculaire au rampant).
 *
 * qp × (cpe,10 positif le plus fort des zones G et H − cpi), avec cpi = −0,3
 * (EN 1991-1-4 § 7.2.9) : la dépression intérieure tire la couverture vers le
 * bas, si bien qu'il y a une pression nette même sur une toiture presque plate
 * (cpe = 0).
 *
 * En saisie manuelle qp n'est pas connue : on la déduit de la pression de
 * façade saisie, qp·(cpe,D − cpi), en prenant cpe,D = 0,7 — la plus petite
 * valeur du tableau 7.1 —, ce qui la MAJORE. Prendre la pression de façade
 * elle-même aurait triplé la pression d'une toiture faiblement pentue.
 */
function ventDescendant(p: ProjectParams, q: ActionIntensities): number {
  const qp = q.qp > 0 ? q.qp : q.wMur / (0.7 - CPI_NEGATIF);
  const c = coefficientsToiture(Math.abs(rad2deg(leftSlopeRad(p.grid))));
  return qp * (Math.max(c.G[1], c.H[1], 0) - CPI_NEGATIF);
}

function verifier(
  p: ProjectParams,
  model: StructuralModel,
  q: ActionIntensities,
  comb: Combination,
  m: Member,
  /** Hauteur de bardage que porte une lisse (mm). */
  bande: number,
  charge: ChargeDeChevetre | undefined,
  sensVent: SensVent,
  part: Reprise = {},
): CheckLine | null {
  const g = (a: ActionId): number => comb.factors[a] ?? 0;
  const profil = getProfile(m.profileId);
  const L = charge?.portee ?? cutLengths(m).axis;
  const poidsPropre = p.loads.loads.includeSelfWeight ? (profil.G * 9.81) / 1000 : 0;
  const els = comb.kind === 'ELS';
  const lim = p.loads.deflection;

  let qFort = 0; // charge linéique d'axe fort (N/mm)
  let qFaible = 0; // charge linéique d'axe faible (N/mm)
  let lFaible = L; // portée de flexion d'axe faible
  let maintien = 0; // distance entre maintiens latéraux ; 0 : la portée d'axe faible
  let nEd = 0;
  let limiteFleche = 0;

  // Chevêtre d'ouverture, ou lisse qui en tient les montants : voir `chevetres.ts`.
  switch (charge ? 'chevetre' : m.role) {
    case 'chevetre': {
      if (!charge) return null;
      qFaible = g('G') * charge.poidsEnTravers;
      nEd = -g('G') * (charge.pied?.poids ?? 0);
      maintien = charge.maintien;
      limiteFleche = els && lim.rail > 0 ? L / lim.rail : 0;
      break;
    }

    case 'panne': {
      const e = part.entraxe ?? model.spacings.purlins;
      if (e <= 0) return null;
      const alpha = (leftSlopeRad(p.grid) + rightSlopeRad(p.grid)) / 2;
      // Charges par m² de RAMPANT : la bande reprise vaut l'entraxe. ⚠ La couverture seule :
      // `gToit` compte déjà les pannes, dont le poids était pris deux fois — et retenait trop
      // une panne soulevée.
      const gv = (g('G') * q.gCouverture * e) / 1000 + g('G') * poidsPropre;
      // Charges par m² de PROJECTION : la bande horizontale vaut e·cos α.
      const sv =
        ((g('Q') * q.qToit + g('S') * q.sToit + g('Sacc') * q.sAccToit) * e * Math.cos(alpha)) /
        1000;
      const vertical = gv + sv;
      // Vent : perpendiculaire au rampant ; la dépression s'oppose à la gravité,
      // la pression descendante s'y ajoute.
      const vent =
        sensVent === 'pousse'
          ? (g('W') * ventDescendant(p, q) * e) / 1000
          : -(g('W') * q.wToit * e) / 1000;

      qFort = vertical * Math.cos(alpha) + vent;
      qFaible = vertical * Math.sin(alpha);
      // Les liernes réduisent la portée de flexion d'axe faible : c'est toute
      // leur raison d'être, et l'ignorer condamnerait des pannes correctes.
      const rangs = p.secondary.purlins.sagBars.enabled ? p.secondary.purlins.sagBars.rows : 0;
      lFaible = part.entreLiernes ?? L / (rangs + 1);
      limiteFleche = els && lim.purlin > 0 ? L / lim.purlin : 0;
      break;
    }

    case 'lisse': {
      // Le vent est la charge dimensionnante d'une lisse ; son poids et celui du
      // bardage qu'elle tient la fléchissent dans l'autre plan.
      qFort = (g('W') * Math.max(q.wMur, q.wToit) * bande) / 1000;
      qFaible = g('G') * (poidsPropre + (q.gBardage * bande) / 1000);
      limiteFleche = els && lim.rail > 0 ? L / lim.rail : 0;
      break;
    }

    case 'potelet': {
      const e = part.entraxe ?? entraxePotelets(p);
      qFort = (g('W') * q.wMur * e) / 1000;
      qFaible = 0;
      // Comprimé par son poids et par le pignon qui s'y accroche.
      nEd = -g('G') * (poidsPropre + (q.gPignon * e) / 1000) * L;
      limiteFleche = els && lim.rail > 0 ? L / lim.rail : 0;
      break;
    }

    case 'contreventement':
    case 'lierne': {
      // Barres tendues : pas de flexion, pas de flèche à vérifier.
      if (comb.kind === 'ELS') return null;
      nEd = effortDeTraction(p, model, q, comb, m, L) * (part.part ?? 1);
      break;
    }

    default:
      return null;
  }

  const efforts = surDeuxAppuis(L, charge ? ponderer(charge.vent, g('W')) : uniforme(L, qFort), E * profil.Iy);
  const myEd = efforts.moment;
  const mzEd = (qFaible * lFaible * lFaible) / 8;
  const vEd = Math.sign(myEd) * efforts.tranchant;

  // Un linteau et une traverse basse plient aussi sous ce qu'ils portent ; une lisse, elle,
  // est tenue dans ce plan par la tôle vissée dessus.
  const poids = m.role === 'chevetre' ? (5 * qFaible * L ** 4) / (384 * E * profil.Iz) : 0;
  const fleche = limiteFleche > 0 ? { valeur: Math.max(efforts.fleche, poids), limite: limiteFleche } : null;

  const check = verifierElement(
    m.profileId,
    m.grade,
    m.role,
    /*
     * Cmy = 0,95 : poutre sur deux appuis sous charge répartie (tableau B.3,
     * αh = 0), sur la portée entière qui est aussi sa longueur de flambement.
     * Cmz et CmLT restent à 1 : ils portent sur le tronçon entre liernes, dont
     * le diagramme n'est pas celui d'une poutre isostatique.
     */
    { nEd, myEd, mzEd, vEd, cm: { cmy: 0.95, cmz: 1, cmLT: 1 } },
    // Une panne ou une lisse est maintenue par le bac de couverture d'un côté ;
    // on retient la portée entière, ce qui est du côté sûr.
    { lcrY: L, lcrZ: maintien || lFaible, lLT: maintien || lFaible },
    fleche ? fleche.valeur / fleche.limite : 0,
  );

  /*
   * Semelle libre des profils FORMÉS À FROID : le contrôle que le calcul de
   * barre ne fait pas pour eux (voir `semelleLibre.ts`).
   */
  // Des montants accrochés à une lisse y comptent pour la charge répartie de même moment.
  const libre = semelleLibreComprimee(p, m, charge ? (8 * myEd) / (L * L) : qFort, myEd, L);
  const ratios = libre
    ? { ...check.ratios, stabilite: Math.max(check.ratios.stabilite, libre.ratio) }
    : check.ratios;
  const avertissements = [
    ...check.avertissements,
    ...(libre ? [libre.message] : []),
    // Le libellé de combinaison ne dit pas le sens du vent : on l'écrit ici.
    ...(sensVent === 'pousse'
      ? [
          `Vent examiné dans les deux sens : dépression ${decimal(q.wToit, 2)} kN/m² et pression ` +
            `descendante ${decimal(ventDescendant(p, q), 2)} kN/m² (EN 1991-1-4 tab. 7.4a, cpi = −0,3).`,
        ]
      : []),
  ];

  const { ratio, gouverne } = pire(ratios);
  return {
    mark: m.mark,
    role: m.role,
    profileId: m.profileId,
    grade: m.grade as SteelGradeId,
    cls: check.cls,
    combinaison: `${comb.id} — ${comb.label}`,
    nEd: nEd / 1000,
    myEd: myEd / 1e6,
    mzEd: mzEd / 1e6,
    vEd: vEd / 1000,
    ratios,
    elancement: check.elancement,
    ratio,
    gouverne,
    fleche,
    avertissements,
    lcrY: L,
    lcrZ: maintien || lFaible,
  };
}

/* ------------------------------------------------------------------ */

/**
 * Réaction d'une lierne, en fraction de q·L (q parallèle au rampant, L la
 * travée de la panne).
 *
 * ⚠ La panne est CONTINUE sur ses liernes, en flexion d'axe faible : la lierne
 * n'est pas l'appui d'une poutre isostatique mais l'appui intermédiaire d'une
 * poutre continue, qui en reçoit davantage. Une rangée : poutre à deux travées
 * égales, appui central 1,25 × q·L/2 = 0,625·q·L, et non q·L/2. Deux rangées :
 * trois travées, appuis intérieurs 1,10 × q·L/3. Au-delà, 1,143 × q·L/(n + 1),
 * le coefficient de la poutre à quatre travées, enveloppe des suivantes.
 */
export function reactionLierne(rangees: number): number {
  const n = Math.max(1, Math.round(rangees));
  if (n === 1) return 0.625;
  if (n === 2) return 1.1 / 3;
  return 1.143 / (n + 1);
}

/**
 * Effort de traction dans une diagonale de contreventement ou une lierne.
 *
 * ⚠ CHEMINEMENT SIMPLIFIÉ, à connaître avant d'utiliser le résultat. La force du
 * vent sur un pignon se partage entre le niveau du sol, où les potelets la
 * transmettent directement aux fondations, et le niveau de la toiture, où la
 * poutre au vent la conduit jusqu'aux palées de stabilité des deux long-pans. On
 * retient un partage par moitié, puis une répartition égale entre les palées.
 * Un calcul complet tiendrait compte de la raideur relative des palées.
 */
function effortDeTraction(
  p: ProjectParams,
  model: StructuralModel,
  q: ActionIntensities,
  comb: Combination,
  m: Member,
  L: number,
): number {
  const g = comb.factors.W ?? 0;
  if (m.role === 'lierne') {
    // Une lierne reprend la composante parallèle au rampant des pannes qu'elle
    // suspend. Cas le plus chargé : celle qui est proche du faîtage.
    const e = model.spacings.purlins;
    const alpha = (leftSlopeRad(p.grid) + rightSlopeRad(p.grid)) / 2;
    const panne = p.loads.loads.includeSelfWeight ? (getProfile(p.secondary.purlins.profile).G * 9.81) / 1000 : 0;
    const gv = (comb.factors.G ?? 0) * ((q.gCouverture * e) / 1000 + panne);
    const sv = (((comb.factors.S ?? 0) * q.sToit) * e * Math.cos(alpha)) / 1000;
    const parallele = (gv + sv) * Math.sin(alpha);
    const nPannes = Math.max(1, Math.round(p.grid.span / 2 / Math.max(e, 1)));
    return parallele * p.grid.baySpacing * reactionLierne(p.secondary.purlins.sagBars.rows) * nPannes;
  }

  if (g === 0) return 0;
  const parPalee = g * ventParPalee(p, q);

  // La diagonale ne reprend que la composante suivant son axe : plus elle est
  // couchée, plus l'effort augmente.
  const dx = Math.abs(m.end.x - m.start.x);
  const cos = L > 0 ? dx / L : 1;
  return parPalee / Math.max(0.2, cos);
}
