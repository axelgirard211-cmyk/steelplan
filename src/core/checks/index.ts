import { chargerModele, currentFrameX, modeleDuPlan } from '../analysis/frameModel';
import { solveFrame2d, type Frame2dResult } from '../analysis/frame2d';
import { actionsElementaires, combinaisonsSecondaires, combinations, intensities, type CasNeige, type Combination } from '../analysis/loadCases';
import { poidsMort } from '../analysis/poidsMort';
import { chargesClimatiques, modeleDeCharges } from '../climat/index';
import { casDeVent } from '../climat/zonesVent';
import { lettresDesPieds } from '../analysis/pieds';
import { plansDePortique, rassembler } from '../analysis/plans';
import { barresAssemblees, enMorceaux, supposeesSolidaires } from '../analysis/retouches';
import { tronconsBoulonnes } from '../build/connections/raccords';
import { compareReperes } from '../build/marks';
import type { StructuralModel } from '../build/types';
import { blocDeplace } from '../edition3d/bloc';
import { depasse } from '../math/tolerance';
import type { ProjectParams } from '../model/project';
import { aLaMain } from '../model/retouches3d';
import { aAssemblerDepuisLaMain, boutsLibres, sansLesLachees } from './appuis';
import { maintiensDesPortiques } from './maintiens';
import { reprises } from './reprises';
import { ABOUTEE, DEPLACEE_D_UN_BLOC, homologues, retouchesAuRapport, SANS_ASSEMBLAGE, SuiviDesPieces, type Semblable } from './retouches';
import { effortsAuxNoeuds, verifierAssemblages, type EffortsDuPortique } from './assemblages/index';
import { sensibilite, type SensibiliteSecondOrdre } from '../analysis/secondOrdre';
import { lignesDuPortique, releverReactions } from './portique';
import { EnveloppeReactions } from './reactions';
import { reactionsDePalees } from './palees';
import { checkSecondary } from './secondary';
import { diagonalesSansAttache, verifierAttachesDeContreventement } from './assemblages/contreventement';
import { releverCourses, verifierTetesDePotelets, type CoursePotelet } from './assemblages/potelets';
import { hypotheses } from './hypotheses';
import { fusionner, type CheckLine, type ChecksReport, type TauxDePiece } from './types';

/**
 * ORCHESTRATION DES VÉRIFICATIONS.
 *
 * Toutes les combinaisons sont calculées, et pour chacune TOUTES les
 * vérifications : on ne présume pas qu'une combinaison « gravitaire » gouverne la
 * résistance et qu'une combinaison de vent gouverne les flèches. C'est le taux le
 * plus élevé, quelle que soit sa provenance, qui est retenu et affiché avec la
 * combinaison qui l'a produit.
 */
/**
 * Partie du rapport à établir.
 *
 * ⚠ RÉSERVÉ AU DIMENSIONNEMENT AUTOMATIQUE. Juger un profil de panne ne demande
 * ni l'analyse des portiques ni les assemblages, et juger un poteau ne demande
 * pas les vérifications des pannes : établir le rapport entier pour n'en lire
 * qu'une ligne coûtait la moitié du temps de chaque essai. Un rapport partiel
 * n'est jamais montré : ses listes absentes sont vides, pas vérifiées.
 *  - `portique` : les barres des portiques analysés (poteaux, traverses, fermes) ;
 *  - `secondaire` : pannes, lisses, potelets, contreventements, liernes.
 */
export type Perimetre = 'tout' | 'portique' | 'secondaire';

const SANS_PIECE: ReadonlyMap<string, TauxDePiece> = new Map();

export function runChecks(p: ProjectParams, model: StructuralModel, perimetre: Perimetre = 'tout'): ChecksReport {
  const bloc = blocDeplace(p, model);
  if (!bloc) return verifier(p, model, perimetre);
  const rapport = verifier(bloc.projet, bloc.modele, perimetre);
  return perimetre === 'tout' ? { ...rapport, hypotheses: [DEPLACEE_D_UN_BLOC, ...rapport.hypotheses] } : rapport;
}

function verifier(p: ProjectParams, model: StructuralModel, perimetre: Perimetre): ChecksReport {
  const t0 = performance.now();
  const complet = perimetre === 'tout';
  /*
   * ⚠ Les charges climatiques passent par le SITE quand il est renseigné :
   * `modeleDeCharges` rend la neige et le vent déduits de la région et de
   * l'altitude, ou ceux saisis à la main si le projet est en mode manuel. Les
   * combinaisons et les intensités en sortent toutes deux — les alimenter
   * séparément permettrait de combiner une neige et d'en appliquer une autre.
   */
  const charges = modeleDeCharges(p);
  /*
   * Vent PAR ZONES quand il vient du site : chaque cas (travers dans les deux
   * sens, pignon ; pressions intérieures +0,2 et −0,3) devient une action, que
   * le portique reçoit paroi par paroi. Saisi à la main, il reste deux nombres :
   * on ne connaît pas qp, on ne peut pas zoner. La neige dissymétrique ne
   * dépend que de la forme de la toiture, elle vaut dans les deux modes.
   */
  const qp = p.site.mode === 'eurocode' ? chargesClimatiques(p).vent.qp : 0;
  const neiges: CasNeige[] = p.grid.roofType === 'bipente' ? ['uniforme', 'reduitGauche', 'reduitDroite'] : ['uniforme'];
  const combs = combinations(charges, { neiges, ...(qp > 0 ? { vents: casDeVent(p.grid.roofType) } : {}) });
  const poids = poidsMort(p, model);
  const q = intensities(charges, poids, qp);

  /*
   * Portiques à vérifier, et la bande de toiture que chacun reprend.
   *
   * ⚠ Un portique COURANT reprend une travée entière — une demie de chaque côté.
   * Un portique de RIVE n'en reprend qu'une demie. Il faut donc vérifier les
   * deux : le courant est le plus chargé, celui de rive peut porter des profils
   * plus légers.
   *
   * Et il faut surtout ne pas inventer de portique courant là où il n'y en a
   * pas : un bâtiment d'UNE SEULE TRAVÉE n'a que deux files, toutes deux de
   * rive. Leur attribuer une travée entière doublait leur charge en silence, et
   * condamnait un bâtiment parfaitement correct sans que rien dans le rapport ne
   * permette de comprendre pourquoi.
   *
   * Chaque portique analysé REPRÉSENTE tous ceux qui lui ressemblent : c'est ce
   * qui permet de sortir une descente de charges complète sans en analyser vingt
   * identiques. Celui que la main a retouché ne ressemble qu'à lui-même.
   */
  const { plans, isolees } = plansDePortique(p, model);
  const assemblees = aLaMain(p) ? barresAssemblees(model) : null;
  const suivi = assemblees ? new SuiviDesPieces(isolees, assemblees) : null;
  const libres = assemblees ? boutsLibres(model, assemblees) : null;
  /** Le modèle que le calcul retient : ce qui n'a plus d'appui ne porte rien, et ne maintient personne. */
  const tenu = libres ? sansLesLachees(model, libres.laches) : model;
  if (suivi && libres) {
    suivi.lacher(libres.laches);
    for (const m of libres.aboutees) suivi.exclure(m, ABOUTEE);
    if (complet) suivi.solidaires(aAssemblerDepuisLaMain(p, libres.aAssembler).map((m) => m.id));
  }
  const groupes = perimetre === 'secondaire' ? [] : rassembler(plans, currentFrameX(p));

  const meilleures = new Map<string, CheckLine>();
  const retenir = (ligne: CheckLine): void => {
    const actuel = meilleures.get(ligne.mark);
    meilleures.set(ligne.mark, actuel ? fusionner(actuel, ligne) : ligne);
  };

  const reperes = new Map(model.members.map((m) => [m.id, m.mark]));
  const enveloppe = new EnveloppeReactions();
  /*
   * Sensibilité au second ordre : on retient la PLUS DÉFAVORABLE de toutes les
   * combinaisons. Une ossature qui devient déplaçable sous une seule combinaison
   * l'est pour le dimensionnement — le classement ne peut pas être « rigide en
   * moyenne ».
   */
  let pireSensibilite: SensibiliteSecondOrdre | null = null;
  const courses = new Map<string, CoursePotelet>();
  const effortsAssemblages: EffortsDuPortique[] = [];
  const boulonnes = tronconsBoulonnes(tenu.plates);
  const tenus = maintiensDesPortiques(tenu, assemblees);
  /** Plus grande longueur de poteau sans lisse que le calcul ait retenue (mm). */
  let poteauLibre = 0;

  for (const { calcule, plans: represente } of groupes) {
    const raison = suivi?.sortieDuPlan(calcule);
    if (raison) {
      suivi?.sansCalcul(represente, raison);
      continue;
    }
    const nom = calcule.rive ? 'portique de rive' : 'portique courant';
    const portique = assemblees && represente.length < 2 ? `portique ${calcule.nom}` : nom;
    const semblables: Semblable[] = represente.map((plan) => ({ plan, homologue: homologues(calcule, plan) }));
    const parMaintien = tenus(calcule, semblables);

    const entier = modeleDuPlan(p, calcule, assemblees);
    const lettres = lettresDesPieds(p, entier);

    for (const fm of assemblees ? enMorceaux(entier) : [entier]) {
      const solidaires = assemblees ? supposeesSolidaires(fm, assemblees) : null;
      if (solidaires) suivi?.solidaires(solidaires);
      let tient = false;
      for (const comb of combs.flatMap(sensDAplomb)) {
        const input = chargerModele(fm, p, q, comb);
        let res: Frame2dResult;
        try {
          res = solveFrame2d(input);
        } catch {
          // Structure non tenue pour cette combinaison : on passe plutôt que de
          // faire échouer tout le rapport. L'absence de résultat se voit.
          continue;
        }
        tient = true;
        const sens = sensibilite(fm, input);
        if (!pireSensibilite || sens.alphaCr < pireSensibilite.alphaCr) pireSensibilite = sens;

        for (const { portiques, libre } of parMaintien) {
          for (const brute of lignesDuPortique(p, fm, input, res, comb, reperes, sens, libre)) {
            const ligne = solidaires?.has(brute.memberId ?? '') ? { ...brute, avertissements: [...brute.avertissements, SANS_ASSEMBLAGE] } : brute;
            /*
             * ⚠ Le portique analysé vaut pour ceux qu'il REPRÉSENTE, mais leurs
             * pièces n'ont pas toujours son repère : un arbalétrier percé pour la
             * poutre au vent en prend un autre. Chacun reçoit la ligne de sa pièce
             * homologue, sans quoi il sortirait du rapport sans vérification.
             */
            const pieces = portiques.flatMap((x) => x.homologue(ligne.memberId ?? '') ?? []);
            const sien = pieces.some((m) => m.id === ligne.memberId) ? [ligne.mark] : [];
            for (const mark of new Set([...sien, ...pieces.map((m) => m.mark)])) retenir({ ...ligne, mark });
            if (suivi) for (const m of pieces) suivi.noter(m, ligne);
            if (ligne.role === 'poteau') poteauLibre = Math.max(poteauLibre, ligne.lcrZ);
          }
        }
        if (!complet) continue;
        releverReactions(enveloppe, fm, res, `${comb.id} — ${comb.label}`, lettres, semblables);
        // Flèche de la traverse de RIVE au droit des potelets : la course de leurs oblongs.
        if (comb.kind === 'ELS' && calcule.rive) for (const plan of represente) releverCourses(tenu, { ...fm, x: plan.x }, res, comb, courses);
        /*
         * ⚠ TOUS les portiques servent aux assemblages. Un seul détail part en
         * atelier pour tous, mais il ne se pose pas sur les mêmes profils : un
         * portique de pignon distinct reçoit la même platine sur un poteau plus
         * mince. Et un bâtiment d'une seule travée n'a que des portiques de rive :
         * à ne lire que le courant, son genou n'était pas vérifié du tout.
         */
        if (comb.kind === 'ELU') effortsAssemblages.push(effortsAuxNoeuds(fm, res, comb, { amplification: sens.amplification, portique, boulonnes }));
      }
      if (!tient) suivi?.instable(fm, semblables);
      if (!tient || !complet) continue;
      // Les actions une à une, pour l'étude béton : le solveur est linéaire, un pas de plus par action suffit.
      for (const action of actionsElementaires(combs)) {
        try {
          releverReactions(enveloppe, fm, solveFrame2d(chargerModele(fm, p, q, action, 'parfait')), action.label, lettres, semblables, 'action');
        } catch {
          // Structure non tenue sous cette action : les combinaisons l'ont déjà laissée sans résultat.
        }
      }
    }
  }

  const secondaire = perimetre === 'portique' ? { lines: [], piedsDeFacade: [], tractions: [], exclus: [] } : checkSecondary(p, tenu, q, combinaisonsSecondaires(combs), suivi ? { parts: reprises(p, tenu), suivi } : null);
  for (const ligne of secondaire.lines) retenir(ligne);

  const reactions = enveloppe.resultat();
  const lines = parTaux([...meilleures.values()], (l) => l.mark);
  const byMark = new Map(lines.map((l) => [l.mark, l.ratio]));

  return {
    lines,
    reactions,
    piedsDeFacade: secondaire.piedsDeFacade,
    palees: complet ? reactionsDePalees(p, q, assemblees ? tenu : null) : [],
    assemblages: complet
      ? parTaux(
          [
            ...verifierAssemblages(p, effortsAssemblages, reactions),
            ...verifierAttachesDeContreventement(p, tenu, secondaire.tractions),
            ...verifierTetesDePotelets(p, tenu, secondaire.piedsDeFacade, courses),
          ],
          (a) => a.id,
        )
      : [],
    nonVerifiables: [...secondaire.exclus, ...(suivi?.nonVerifies(meilleures) ?? [])],
    byMark,
    parPiece: suivi?.parPiece() ?? SANS_PIECE,
    horsCalcul: suivi?.horsCalcul ?? [],
    sansAppui: suivi?.sansAppui ?? [],
    combinations: combs,
    hypotheses: complet
      ? [
          ...(suivi ? retouchesAuRapport(p, model, tenu, suivi) : []),
          ...hypotheses(p, model, poids, q, pireSensibilite, poteauLibre, secondaire.piedsDeFacade),
          ...diagonalesSansAttache(tenu, secondaire.tractions),
        ]
      : [],
    secondOrdre: pireSensibilite,
    chargesSaisies: p.site.mode === 'manuel',
    maxRatio: lines.reduce((m, l) => Math.max(m, l.ratio), 0),
    nonVerifies: lines.filter((l) => l.ratio > 1).length,
    ms: performance.now() - t0,
  };
}

/* ------------------------------------------------------------------ */

/**
 * Du plus chargé au moins chargé ; à taux égal, dans l'ordre des repères.
 *
 * ⚠ Les pièces symétriques d'un bâtiment ont le même taux à la douzième décimale près :
 * c'est elle qui mettait le potelet PT3 devant PT1, et MS5 entre MS1 et MS3.
 */
function parTaux<T extends { readonly ratio: number }>(liste: readonly T[], repere: (x: T) => string): T[] {
  return [...liste].sort((a, b) => {
    if (depasse(b.ratio, a.ratio)) return 1;
    return depasse(a.ratio, b.ratio) ? -1 : compareReperes(repere(a), repere(b));
  });
}

/**
 * Sens du défaut d'aplomb à examiner. Avec du vent, il le suit ; sans vent, rien
 * n'en désigne un et l'on examine les DEUX (EN 1993-1-1 § 5.3.2 (8)).
 *
 * ⚠ Il ne penchait que vers B : le massif B1 d'un bâtiment symétrique recevait
 * 47,3 kN et A1 47,1, et un portique dissymétrique ne se vérifiait que du côté
 * qui n'était pas forcément le pire.
 */
function sensDAplomb(comb: Combination): readonly Combination[] {
  return comb.factors.W ? [comb] : [comb, { ...comb, windDirection: comb.windDirection > 0 ? -1 : 1 }];
}

export { hypotheses } from './hypotheses';
export * from './types';
export { classer, epsilon } from './section';
