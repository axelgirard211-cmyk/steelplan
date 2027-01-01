import { decimal, milliers } from '../math/nombre';
import { hypothesesClimat } from '../climat/index';
import { compareReperes } from '../build/marks';
import type { Plate, StructuralModel } from '../build/types';
import type { ProjectParams } from '../model/project';
import { teteFermee } from '../model/teteDePoteau';
import type { ActionIntensities } from '../analysis/loadCases';
import type { PoidsMort } from '../analysis/poidsMort';
import type { SensibiliteSecondOrdre } from '../analysis/secondOrdre';
import { kFlambementPlan } from './buckling';
import { hypothesesDesOuvertures } from './chevetres';
import { hypothesesFroid } from './froid';
import { bandesDesLisses, niveauxDesLisses } from './lisses';
import { hypothesesDesPalees } from './palees';
import type { PiedDeFacade } from './types';

/**
 * Hypothèses de calcul, imprimées avec le rapport.
 *
 * Un résultat de calcul sans ses hypothèses n'est pas vérifiable, donc pas
 * utilisable. Elles sont donc produites par le code lui-même, à partir des
 * paramètres réels du projet, et non recopiées à la main dans une documentation
 * qui divergerait.
 */
export function hypotheses(
  p: ProjectParams,
  model: StructuralModel,
  poids: PoidsMort,
  q: ActionIntensities,
  sens: SensibiliteSecondOrdre | null = null,
  /** Plus grande longueur de poteau sans lisse que le calcul ait retenue (mm) ; nulle, aucun n'a été calculé. */
  poteauLibre = 0,
  facades: readonly PiedDeFacade[] = [],
): string[] {
  const pied = p.frame.baseFixity === 'encastre' ? 'encastrés' : 'articulés';
  const kPoteau = kFlambementPlan(p.frame.baseFixity, 'poteau', sens?.classe ?? 'instable');
  const h: string[] = [
    ...hypothesesClimat(p),
    chargePermanente(p, poids),
    ...hypothesesFroid(model.members.map((m) => m.profileId)),
    `Modèle : portique plan, pieds de poteaux ${pied}, assemblages traverse-poteau supposés rigides.`,
    `Coefficients partiels γM0 = γM1 = 1,00 pour les barres et les tôles, γM2 = 1,25 pour les ` +
      `boulons et les cordons. Module d’Young E = 210 000 N/mm².`,
    `Longueur de flambement dans le plan : ${decimal(kPoteau, 2)} × hauteur pour les poteaux, ` +
      '1,00 × longueur pour les traverses et membrures.',
    'Imperfection d’aplomb φ = φ0·αh·αm (EN 1993-1-1 § 5.3.2) représentée par des forces ' +
      'horizontales équivalentes φ·V, ajoutées à toutes les combinaisons.',
  ];

  if (sens) {
    const nom =
      sens.classe === 'rigide'
        ? 'à nœuds fixes'
        : sens.classe === 'souple'
          ? 'à nœuds déplaçables, effets du second ordre amplifiés'
          : 'très souple';
    h.push(
      `Sensibilité au second ordre : αcr = ${
        Number.isFinite(sens.alphaCr) ? decimal(sens.alphaCr, 1) : '∞'
      } (EN 1993-1-1 § 5.2.1), ossature ${nom}` +
        (sens.amplification > 1
          ? `, efforts multipliés par ${decimal(sens.amplification, 2)}.`
          : '.'),
    );
    if (sens.classe === 'instable') {
      h.push(
        '⚠ αcr < 3 : l’EN 1993-1-1 exige une ANALYSE AU SECOND ORDRE complète, que SteelPlan ' +
          'ne réalise pas. Les efforts restent ceux du premier ordre — le facteur 1/(1 − 1/αcr) ' +
          'n’est plus valable dans ce domaine — et les longueurs de flambement forfaitaires sont ' +
          'conservées : les taux du portique ne valent pas vérification, le résultat doit être ' +
          'repris par un bureau d’études. Raidir l’ossature — pieds encastrés, jarrets, traverse ' +
          'plus haute — ramène αcr dans le domaine couvert.',
      );
    }
  }

  if (model.spacings.purlins > 0) {
    h.push(
      `Longueur de déversement des traverses : ${milliers(model.spacings.purlins)} mm, ` +
        `soit l’entraxe réel des pannes${p.grid.roofType === 'bipente' && p.grid.asymmetric ? ', le plus grand des deux versants' : ''} — cela suppose la semelle comprimée maintenue. ` +
        'En zone de moment négatif (jarret) et sous soulèvement, c’est la semelle inférieure ' +
        'qui est comprimée : un bracon est alors nécessaire.',
    );
  } else {
    h.push('Aucune panne dans le modèle : le déversement est calculé sur la longueur entière.');
  }
  h.push(...hypothesesDesLisses(p, model, poteauLibre));

  h.push(
    ...hypothesesDesOuvertures(p, q),
    ...hypothesesDesPalees(p.bracing),
    'Interaction flambement + flexion : EN 1993-1-1 § 6.3.3, équations 6.61 et 6.62 avec les ' +
      'facteurs kyy, kyz, kzy, kzz de l’annexe B (méthode 2). Cmy est tiré du diagramme de ' +
      'moment des poteaux et traverses (tableau B.3), 0,95 pour les pannes et lisses ; Cmz et ' +
      'CmLT sont pris égaux à 1, valeur sûre.',
    'αcr est calculé par la formule simplifiée du § 5.2.1(4)B, valable pour un portique de ' +
      'pente modérée dont l’effort normal dans la traverse reste faible. Sur une toiture très ' +
      'pentue ou une ferme très chargée en compression, il faudrait le mode critique complet.',
    'Sections de CLASSE 4 hors domaine : SteelPlan ne calcule pas les sections efficaces de ' +
      'l’EN 1993-1-5. Une telle section est signalée pièce par pièce, et le dimensionnement ' +
      'automatique n’en propose jamais.',
    'C1 = 1,00 pour le moment critique de déversement (moment uniforme entre maintiens) : ' +
      'valeur conservative.',
    // En mode Eurocode le vent est zoné (hypothesesClimat le décrit) ; saisi à la
    // main, il reste deux nombres sans qp, qu'on ne peut pas zoner.
    ...(p.site.mode === 'manuel'
      ? [
          'Vent appliqué de façon simplifiée : pression sur la façade au vent, dépression uniforme ' +
            'sur les versants. Le zonage réel de l’EN 1991-1-4 demanderait d’appliquer chaque ' +
            'coefficient sur sa propre bande de toiture.',
        ]
      : []),
    'Les jarrets ne sont pas pris en compte comme raidisseurs : leur inertie supplémentaire ' +
      'est négligée, ce qui majore légèrement le moment en travée.',
    'Élancement λ = Lcr/i limité à 200 sur les éléments comprimés principaux, 250 sur les ' +
      'barres de treillis, 350 sur pannes et lisses. Ce n’est PAS une exigence de l’EN 1993-1-1, ' +
      'qui n’en impose plus : c’est un critère de bonne pratique. Les contreventements et les ' +
      'liernes n’en reçoivent aucun.',
    `Flèches vérifiées sous combinaisons ELS caractéristiques : traverses L/${p.loads.deflection.rafter}, ` +
      `pannes L/${p.loads.deflection.purlin}, lisses L/${p.loads.deflection.rail}, ` +
      `déplacement en tête de poteau H/${p.loads.deflection.columnDrift}.`,
  );
  if (p.frame.enabled) {
    const { bas, epaisseur } = p.connections.raidisseurs;
    const raidi = [
      ...(teteFermee(p) ? ['fermé en tête par un plat soudé'] : []),
      ...(bas ? [`raidi ${p.frame.haunch.enabled ? 'au pied du jarret' : 'face à la semelle basse de la traverse'}`] : []),
    ];
    h.push(
      'Genou et faîtage : méthode des composants (EN 1993-1-8 § 6.2), dans les deux sens de ' +
        'flexion. Platine et semelle du poteau fléchies, rangée par rangée et par groupes ; âmes ' +
        'tendues ; âme du poteau écrasée et cisaillée ; semelle comprimée, boulons et cordons. ' +
        (raidi.length > 0 ? `Poteau ${raidi.join(' et ')}, en ${epaisseur} mm. ` : 'Poteau sans raidisseur. ') +
        'La rigidité des nœuds (§ 5.2) et la pointe du jarret ne sont pas vérifiées.',
    );
  }
  if (p.truss.enabled) {
    h.push(
      'Treillis : membrures continues, montants et diagonales articulés à leurs abouts — ' +
        'modélisation usuelle d’un assemblage boulonné sur gousset.',
      'Cornières JUMELÉES : chacune est vérifiée séparément, pour sa part de charge et avec sa ' +
        'propre inertie minimale. C’est du côté sûr — une paire dos à dos entretoisée par des ' +
        'fourrures est plus raide que la somme de ses deux cornières prises isolément.',
      'Barres de treillis : longueur de flambement égale à la maille, dans le plan comme hors ' +
        'plan. Hors plan, cela suppose la ferme intégrée à une toiture contreventée. Sous ' +
        'SOULÈVEMENT la membrure inférieure passe en compression : une lierne de stabilité ' +
        'devient nécessaire, et SteelPlan ne la construit pas.',
      ...tetesSousLEntrait(facades),
    );
  } else if (p.frame.enabled) {
    h.push(...tetesSansGousset(model, facades));
  }
  return h;
}

/**
 * Sous un portique, un potelet trop étroit ou trop déporté ne reçoit pas de gousset en tête ; et la
 * main peut effacer celui qu'il a. ⚠ Il restait vérifié appuyé là-haut, et le rapport n'en disait rien.
 */
function tetesSansGousset(model: StructuralModel, facades: readonly PiedDeFacade[]): string[] {
  const goussets = (l: readonly Plate[]): Set<string> => new Set(l.filter((pl) => pl.kind === 'gousset-tete').map((pl) => pl.id));
  const [tenus, effaces] = [goussets(model.plates), goussets(model.effaces.toles)];
  const libres = model.members.filter((m) => m.role === 'potelet' && !tenus.has(`${m.id}-GT`));
  return ([false, true] as const).flatMap((parLaMain) => {
    const seuls = new Set(libres.filter((m) => effaces.has(`${m.id}-GT`) === parLaMain).map((m) => m.mark));
    if (seuls.size === 0) return [];
    const poussees = facades.filter((x) => seuls.has(x.mark)).map((x) => x.v);
    return [
      `Potelets ${[...seuls].sort(compareReperes).join(', ')} vérifiés appuyés en tête, alors que leur gousset ` +
        `${parLaMain ? 'a été effacé à la main' : 'n’a pas trouvé de place sous la traverse'} : leur attache reste à prévoir au bureau ` +
        `d’études, pour ${decimal(Math.max(0, ...poussees), 1)} kN au plus par potelet.`,
    ];
  });
}

/**
 * ⚠ Sous une ferme, rien ne tient la tête des potelets : le gousset de tête se soude sous une
 * traverse, et l'entrait ne résisterait pas de côté. Ils sont pourtant vérifiés appuyés là-haut.
 */
function tetesSousLEntrait(facades: readonly PiedDeFacade[]): string[] {
  const poussees = facades.filter((x) => x.role === 'potelet').map((x) => x.v);
  if (poussees.length === 0) return [];
  return [
    'Potelets vérifiés appuyés en tête, alors qu’ils s’arrêtent sous l’entrait de la ferme : leur attache et ce ' +
      `qui reprend leur poussée à ce niveau, ${decimal(Math.max(...poussees), 1)} kN au plus par potelet, restent à prévoir au bureau d’études.`,
  ];
}

/**
 * Ce que contient G. ⚠ Le relecteur doit pouvoir dire si le bardage y est : une
 * charge permanente dont on ignore le contenu se compte deux fois, ou pas du tout.
 */
function chargePermanente(p: ProjectParams, w: PoidsMort): string {
  const saisie = `Charge permanente G : ${decimal(p.loads.loads.permanent, 2)} kN/m² saisis sur la toiture`;
  if (!p.loads.loads.includeSelfWeight) {
    return `${saisie}, et cette valeur seule : le poids propre est décoché, elle doit donc comprendre l’ossature. Le poids des façades n’arrive pas aux poteaux.`;
  }
  const [a, b] = w.longPans;
  const facades = Math.abs(a - b) < 0.005 ? decimal(a, 2) : `${decimal(a, 2)} et ${decimal(b, 2)}`;
  return (
    `${saisie}, plus le poids de tout le modèle : barres du portique, ossature de toiture ` +
    `(${decimal(w.toiture, 2)} kN/m²), lisses, bardage et palées des long pans (${facades} kN/m² de façade) ` +
    `et des pignons (${decimal(w.pignons, 2)} kN/m²). Les façades pendent aux poteaux et aux potelets, sans excentrement.`
  );
}

/** Ce que porte une lisse, et la longueur de poteau qu'elles laissent libre : les deux cas les plus durs. */
function hypothesesDesLisses(p: ProjectParams, model: StructuralModel, poteauLibre: number): string[] {
  const h: string[] = [];
  const bandes = [...bandesDesLisses(p, model).values()];
  if (bandes.length > 0) {
    h.push(
      'Bardage porté par une lisse : de mi-hauteur en mi-hauteur de ses voisines, jusqu’au pied de la tôle pour la ' +
        `première, et la moitié de ce qui monte à la toiture pour la dernière. ${milliers(Math.max(...bandes))} mm pour la plus chargée.`,
    );
  }
  if (poteauLibre === 0) return h;
  const niveaux = niveauxDesLisses(model);
  const tenu = model.members.some((m) => m.role === 'poteau' && m.holes.some((t) => niveaux.has(t.from)));
  h.push(
    tenu
      ? `Maintien latéral des poteaux : ${milliers(poteauLibre)} mm au plus, du pied à la première lisse, ` +
          'd’une lisse à l’autre ou de la dernière à la tête.'
      : 'Maintien latéral des poteaux : aucune lisse ne s’y boulonne, il est pris sur la hauteur entière.',
  );
  return h;
}
