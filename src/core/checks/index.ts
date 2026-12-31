import { buildFrameModel, chargerModele, currentFrameX, type FrameAnalysisModel } from '../analysis/frameModel';
import { solveFrame2d, type Frame2dResult } from '../analysis/frame2d';
import { actionsElementaires, combinaisonsSecondaires, combinations, intensities, type CasNeige, type Combination } from '../analysis/loadCases';
import { poidsMort } from '../analysis/poidsMort';
import { chargesClimatiques, modeleDeCharges } from '../climat/index';
import { casDeVent } from '../climat/zonesVent';
import { compareReperes } from '../build/marks';
import type { StructuralModel } from '../build/types';
import { depasse } from '../math/tolerance';
import { frameStations } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { longueursLibresDesPoteaux } from './lisses';
import { effortsAuxNoeuds, verifierAssemblages, type EffortsDuPortique } from './assemblages/index';
import { sensibilite, type SensibiliteSecondOrdre } from '../analysis/secondOrdre';
import { lignesDuPortique, releverReactions } from './portique';
import { EnveloppeReactions } from './reactions';
import { reactionsDePalees } from './palees';
import { checkSecondary } from './secondary';
import { diagonalesSansAttache, verifierAttachesDeContreventement } from './assemblages/contreventement';
import { releverCourses, verifierTetesDePotelets, type CoursePotelet } from './assemblages/potelets';
import { hypotheses } from './hypotheses';
import { fusionner, type CheckLine, type ChecksReport } from './types';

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
   */
  const files = frameStations(p.grid);
  /*
   * Chaque portique analysé REPRÉSENTE plusieurs files réelles : le courant vaut
   * pour toutes les files intérieures, celui de rive pour les deux extrémités.
   * C'est cette correspondance qui permet de sortir une descente de charges
   * complète sans analyser vingt portiques identiques.
   */
  const aVerifier: {
    fm: FrameAnalysisModel;
    tributary: number;
    represente: readonly number[];
  }[] = [];
  const demiTravee = p.grid.baySpacing / 2;

  const xCourant = currentFrameX(p);
  const ilExisteUnPortiqueCourant = files.length > 2;
  if (ilExisteUnPortiqueCourant) {
    const courant = buildFrameModel(p, model, xCourant);
    if (courant.segments.length > 0) {
      aVerifier.push({
        fm: courant,
        tributary: p.grid.baySpacing,
        represente: files.map((_, i) => i).slice(1, -1),
      });
    }
  }

  const rive = buildFrameModel(p, model, files[0] ?? 0);
  if (rive.segments.length > 0) {
    aVerifier.push({
      fm: rive,
      tributary: demiTravee,
      represente: files.length > 1 ? [0, files.length - 1] : [0],
    });
  }

  const meilleures = new Map<string, CheckLine>();
  const retenir = (ligne: CheckLine): void => {
    const actuel = meilleures.get(ligne.mark);
    meilleures.set(ligne.mark, actuel ? fusionner(actuel, ligne) : ligne);
  };

  const reperes = new Map(model.members.map((m) => [m.id, m.mark]));
  /** Pièces homologues d'une barre dans les files représentées, elle comprise. */
  const homologues = (memberId: string, represente: readonly number[]): string[] => {
    const coupe = memberId.indexOf('-');
    return coupe < 0 ? [memberId] : represente.map((j) => `${j}-${memberId.slice(coupe + 1)}`);
  };
  /** Leurs repères, quand ils diffèrent du sien. */
  const autresReperes = (memberId: string | undefined, represente: readonly number[]): string[] => {
    if (!memberId) return [];
    const sien = reperes.get(memberId);
    return [...new Set(homologues(memberId, represente).map((id) => reperes.get(id)).filter((r): r is string => r !== undefined && r !== sien))];
  };
  const libres = longueursLibresDesPoteaux(model);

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

  for (const { fm, tributary, represente } of perimetre === 'secondaire' ? [] : aVerifier) {
    const chargé = { ...fm, tributary };
    // Le poteau analysé répond pour le moins tenu des siens : une ouverture ôte ses lisses à l'un d'eux.
    const entreLisses = (memberId: string): number => {
      const l = homologues(memberId, represente).flatMap((id) => libres.get(id) ?? []);
      return l.length > 0 ? Math.max(...l) : Infinity;
    };
    for (const comb of combs.flatMap(sensDAplomb)) {
      const input = chargerModele(chargé, p, q, comb);
      let res: Frame2dResult;
      try {
        res = solveFrame2d(input);
      } catch {
        // Structure non tenue pour cette combinaison : on passe plutôt que de
        // faire échouer tout le rapport. L'absence de résultat se voit.
        continue;
      }
      const sens = sensibilite(chargé, input);
      if (!pireSensibilite || sens.alphaCr < pireSensibilite.alphaCr) pireSensibilite = sens;

      for (const ligne of lignesDuPortique(p, model, chargé, input, res, comb, reperes, sens, entreLisses)) {
        retenir(ligne);
        /*
         * ⚠ Le portique analysé vaut pour les files qu'il REPRÉSENTE, mais leurs
         * pièces n'ont pas toujours son repère : un trou de plus, et l'une d'elles en
         * prend un autre. Chacun reçoit la ligne de sa pièce homologue, sans quoi il
         * sortirait du rapport sans vérification.
         */
        for (const autre of autresReperes(ligne.memberId, represente)) retenir({ ...ligne, mark: autre });
      }
      if (!complet) continue;
      releverReactions(enveloppe, chargé, res, `${comb.id} — ${comb.label}`, represente, files);
      // Flèche de la traverse de RIVE au droit des potelets : la course de leurs oblongs.
      if (comb.kind === 'ELS' && Math.abs(fm.x - (files[0] ?? 0)) < 1) releverCourses(model, fm, res, comb, courses);
      /*
       * ⚠ Les DEUX portiques servent aux assemblages. Un seul détail part en
       * atelier pour tous, mais il ne se pose pas sur les mêmes profils : un
       * portique de pignon distinct reçoit la même platine sur un poteau plus
       * mince. Et un bâtiment d'une seule travée n'a que des portiques de rive :
       * à ne lire que le courant, son genou n'était pas vérifié du tout.
       */
      if (comb.kind === 'ELU') {
        const portique = tributary >= p.grid.baySpacing ? 'portique courant' : 'portique de rive';
        effortsAssemblages.push(effortsAuxNoeuds(chargé, res, comb, { amplification: sens.amplification, portique }));
      }
    }
  }

  // Les actions une à une, pour l'étude béton : le solveur est linéaire, un pas de plus par action suffit.
  for (const { fm, tributary, represente } of complet ? aVerifier : []) {
    const chargé = { ...fm, tributary };
    for (const action of actionsElementaires(combs)) {
      try {
        releverReactions(enveloppe, chargé, solveFrame2d(chargerModele(chargé, p, q, action, 'parfait')), action.label, represente, files, 'action');
      } catch {
        // Structure non tenue : les combinaisons l'ont déjà laissée sans résultat.
      }
    }
  }

  const secondaire = perimetre === 'portique' ? { lines: [], piedsDeFacade: [], tractions: [], exclus: [] } : checkSecondary(p, model, q, combinaisonsSecondaires(combs));
  for (const ligne of secondaire.lines) retenir(ligne);

  const reactions = enveloppe.resultat();
  const lines = parTaux([...meilleures.values()], (l) => l.mark);
  const byMark = new Map(lines.map((l) => [l.mark, l.ratio]));

  return {
    lines,
    reactions,
    piedsDeFacade: secondaire.piedsDeFacade,
    palees: complet ? reactionsDePalees(p, q) : [],
    assemblages: complet
      ? parTaux(
          [
            ...verifierAssemblages(p, effortsAssemblages, reactions),
            ...verifierAttachesDeContreventement(p, model, secondaire.tractions),
            ...verifierTetesDePotelets(p, model, secondaire.piedsDeFacade, courses),
          ],
          (a) => a.id,
        )
      : [],
    nonVerifiables: secondaire.exclus,
    byMark,
    combinations: combs,
    hypotheses: complet
      ? [...hypotheses(p, model, poids, q, pireSensibilite, secondaire.piedsDeFacade), ...diagonalesSansAttache(model, secondaire.tractions)]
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

/* ------------------------------------------------------------------ */

export { hypotheses } from './hypotheses';
export * from './types';
export { classer, epsilon } from './section';
