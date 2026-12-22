import { chargerModele, currentFrameX, modeleDuPlan, secondaryLoadKnM2 } from '../analysis/frameModel';
import { solveFrame2d, type Frame2dResult } from '../analysis/frame2d';
import { combinaisonsSecondaires, combinations, intensities, type CasNeige } from '../analysis/loadCases';
import { chargesClimatiques, modeleDeCharges } from '../climat/index';
import { casDeVent } from '../climat/zonesVent';
import { plansDePortique, rassembler } from '../analysis/plans';
import { barresAssemblees, enMorceaux, supposeesSolidaires } from '../analysis/retouches';
import type { StructuralModel } from '../build/types';
import type { ProjectParams } from '../model/project';
import { maintiensDesBarres, reprises } from './reprises';
import { aLaMain, homologues, retouchesAuRapport, SANS_ASSEMBLAGE, SuiviDesPieces, type Semblable } from './retouches';
import { lignesDuPortique, releverReactions } from './portique';
import { effortsAuxNoeuds, verifierAssemblages, type EffortsDuPortique } from './assemblages/index';
import { sensibilite, type SensibiliteSecondOrdre } from '../analysis/secondOrdre';
import { EnveloppeReactions } from './reactions';
import { checkSecondary } from './secondary';
import { verifierAttachesDeContreventement } from './assemblages/contreventement';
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
  const combs = combinations(charges, { neiges, ...(qp > 0 ? { vents: casDeVent() } : {}) });
  const q = intensities(charges, secondaryLoadKnM2(p, model), qp);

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
  const maintiens = assemblees ? maintiensDesBarres(model) : null;

  for (const { calcule, plans: represente } of groupes) {
    const raison = suivi?.sortieDuPlan(calcule);
    if (raison) {
      suivi?.sansCalcul(represente, raison);
      continue;
    }
    const nom = calcule.rive ? 'portique de rive' : 'portique courant';
    const portique = assemblees && represente.length < 2 ? `portique ${calcule.nom}` : nom;
    const semblables: Semblable[] = represente.map((plan) => ({ plan, homologue: homologues(calcule, plan) }));

    for (const fm of assemblees ? enMorceaux(modeleDuPlan(p, calcule, assemblees)) : [modeleDuPlan(p, calcule)]) {
      const solidaires = assemblees ? supposeesSolidaires(fm, assemblees) : null;
      if (solidaires) suivi?.solidaires(solidaires);
      let tient = false;
      for (const comb of combs) {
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

        for (const brute of lignesDuPortique(p, model, fm, input, res, comb, reperes, sens, maintiens)) {
          const ligne = solidaires?.has(brute.memberId ?? '') ? { ...brute, avertissements: [...brute.avertissements, SANS_ASSEMBLAGE] } : brute;
          retenir(ligne);
          /*
           * ⚠ Le portique analysé vaut pour ceux qu'il REPRÉSENTE, mais leurs
           * pièces n'ont pas toujours son repère : un arbalétrier percé pour la
           * poutre au vent en prend un autre. Chacun reçoit la ligne de sa pièce
           * homologue, sans quoi il sortirait du rapport sans vérification.
           */
          const pieces = semblables.flatMap((x) => x.homologue(ligne.memberId ?? '') ?? []);
          for (const autre of new Set(pieces.map((m) => m.mark))) if (autre !== ligne.mark) retenir({ ...ligne, mark: autre });
          if (suivi) for (const m of pieces) suivi.noter(m, ligne);
        }
        if (!complet) continue;
        releverReactions(enveloppe, p, fm, res, comb, semblables);
        // Flèche de la traverse de RIVE au droit des potelets : la course de leurs oblongs.
        if (comb.kind === 'ELS' && calcule.rive) for (const plan of represente) releverCourses(model, { ...fm, x: plan.x }, res, comb, courses);
        /*
         * ⚠ TOUS les portiques servent aux assemblages. Un seul détail part en
         * atelier pour tous, mais il ne se pose pas sur les mêmes profils : un
         * portique de pignon distinct reçoit la même platine sur un poteau plus
         * mince. Et un bâtiment d'une seule travée n'a que des portiques de rive :
         * à ne lire que le courant, son genou n'était pas vérifié du tout.
         */
        if (comb.kind === 'ELU') effortsAssemblages.push(effortsAuxNoeuds(fm, res, comb, { amplification: sens.amplification, portique }));
      }
      if (!tient) suivi?.instable(fm, semblables);
    }
  }

  const secondaire = perimetre === 'portique' ? { lines: [], piedsPotelets: [], tractions: [], exclus: [] } : checkSecondary(p, model, q, combinaisonsSecondaires(combs), suivi ? { parts: reprises(p, model), suivi } : null);
  for (const ligne of secondaire.lines) retenir(ligne);

  const reactions = enveloppe.resultat();
  const lines = [...meilleures.values()].sort((a, b) => b.ratio - a.ratio);
  const byMark = new Map(lines.map((l) => [l.mark, l.ratio]));

  return {
    lines,
    reactions,
    piedsPotelets: secondaire.piedsPotelets,
    assemblages: complet
      ? [
          ...verifierAssemblages(p, effortsAssemblages, reactions),
          ...verifierAttachesDeContreventement(p, model, secondaire.tractions),
          ...verifierTetesDePotelets(p, model, secondaire.piedsPotelets, courses),
        ].sort((a, b) => b.ratio - a.ratio)
      : [],
    nonVerifiables: [...secondaire.exclus, ...(suivi?.nonVerifies(meilleures) ?? [])],
    byMark,
    parPiece: suivi?.parPiece() ?? SANS_PIECE,
    combinations: combs,
    hypotheses: complet ? [...(suivi ? retouchesAuRapport(p, model, suivi) : []), ...hypotheses(p, model, pireSensibilite)] : [],
    secondOrdre: pireSensibilite,
    chargesSaisies: p.site.mode === 'manuel',
    maxRatio: lines.reduce((m, l) => Math.max(m, l.ratio), 0),
    nonVerifies: lines.filter((l) => l.ratio > 1).length,
    ms: performance.now() - t0,
  };
}

/* ------------------------------------------------------------------ */

export { hypotheses } from './hypotheses';
export * from './types';
export { classer, epsilon } from './section';
