import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import { getProfile, type ProfileFamily } from '../catalog/index';
import type { ProjectParams } from '../model/project';
import { dimensionnerAssemblages, type PropositionAssemblages } from './dimensionnerAssemblages';
import { runChecks, type ChecksReport } from './index';
import { candidats, postesActifs, type Poste } from './postes';
import {
  chercher,
  chercherAutour,
  classeQuatre,
  lignesDuPoste,
  longueurMax,
  minorant,
  proposables,
  tauxDuPoste,
  triParMasse,
} from './rechercheProfil';

/**
 * DIMENSIONNEMENT AUTOMATIQUE : le profil le plus léger qui tient.
 *
 * ⚠ C'est la fonction qui manquait pour que le calcul serve à quelque chose.
 * SteelPlan savait dire « ce poteau travaille à 1,34 » sans offrir aucun moyen
 * d'y répondre : il fallait éditer le fichier à la main, relancer, relire. Le
 * moteur Eurocode était consultatif.
 *
 * La recherche est GLOUTONNE, poste par poste, dans l'ordre où les postes se
 * portent les uns les autres : l'ossature secondaire d'abord, les poteaux en
 * dernier ; puis relue et reprise tant qu'un choix tardif en a fait céder un
 * autre. Ce n'est pas un optimum global — deux postes couplés peuvent avoir un
 * meilleur couple que la somme de leurs meilleurs choix isolés — et c'est
 * assumé : un optimum global demanderait d'explorer le produit des catalogues.
 */

/**
 * Pourquoi un poste change. Sans cette raison, une proposition qui ALOURDIT une
 * pièce déjà vérifiée paraît arbitraire, et c'est tout le reste qu'on cesse de
 * croire.
 */
export type MotifChangement =
  /** L'ancien profil dépassait la cible : il fallait renforcer. */
  | 'renfort'
  /** L'ancien profil tenait, un plus léger tient aussi. */
  | 'allegement'
  /** L'ancien profil tenait au calcul mais était trop élancé pour être monté. */
  | 'elancement';

export const MOTIFS: Readonly<Record<MotifChangement, string>> = {
  renfort: 'insuffisant',
  allegement: 'allégement',
  elancement: 'trop élancé pour être monté',
};

export interface ChangementPoste {
  readonly poste: string;
  readonly avant: string;
  readonly apres: string;
  /** Taux de travail du poste avant et après, sur ses propres pièces. */
  readonly tauxAvant: number;
  readonly tauxApres: number;
  readonly motif: MotifChangement;
  /** Masse linéique gagnée (négative) ou ajoutée (positive), en kg/m. */
  readonly deltaKgParM: number;
  /**
   * Le profil proposé est d'une autre FAMILLE (tube rond → tube carré, HEA →
   * IPE). Ce n'est pas un détail de catalogue : platines, goussets, perçages et
   * assemblages sont à reprendre. Jamais en silence.
   */
  readonly familleAvant: ProfileFamily;
  readonly familleApres: ProfileFamily;
  /** Pièces que le changement entraîne, s'il y en a (chevêtres avec les lisses). */
  readonly entraine: string | null;
}

export interface Proposition {
  readonly projet: ProjectParams;
  readonly changements: readonly ChangementPoste[];
  readonly masseAvant: number;
  readonly masseApres: number;
  /** Taux de travail maximal du projet retenu, toutes pièces confondues. */
  readonly tauxMax: number;
  /** Postes dont aucun profil du catalogue ne tient : ils restent au plus fort. */
  readonly insuffisants: readonly string[];
  /** Nombre de modèles construits et vérifiés — le coût réel de la recherche. */
  readonly evaluations: number;
  readonly ms: number;
  /** Réglages d'assemblage, quand ils ont été demandés. */
  readonly assemblages: PropositionAssemblages | null;
}

export interface OptionsDimensionnement {
  /** Taux de travail visé, 1,00 par défaut. */
  readonly cible?: number;
  /** Appelée à chaque poste terminé, pour que l'écran ne paraisse pas figé. */
  readonly onProgres?: (fait: number, total: number, libelle: string) => void;
  /**
   * Chercher aussi dans les autres familles du poste. Faux par défaut : la
   * famille est un choix de conception — l'assemblage d'un tube rond n'est pas
   * celui d'un tube carré — et un dimensionnement n'a pas à le défaire. Même
   * faux, une famille qui n'a AUCUN profil qui tienne laisse chercher ailleurs,
   * et le changement est signalé.
   */
  readonly changerDeFamille?: boolean;
  /**
   * Balayer tout le catalogue de la famille au lieu de chercher autour du
   * profil actuel. Même réponse, plus lent : sert à le vérifier.
   */
  readonly balayageComplet?: boolean;
  /**
   * Régler aussi les assemblages, une fois les profils trouvés : platines,
   * tiges, goussets, boulons, oblongs. Ils dépendent des profils, pas l'inverse.
   */
  readonly assemblages?: boolean;
}

/**
 * Relectures après la première passe.
 *
 * Trois suffisent sur tous les gabarits ; la borne n'est là que pour finir, même
 * si deux postes se renvoyaient la charge.
 */
const REPRISES_MAX = 5;

export function dimensionner(
  depart: ProjectParams,
  opts: OptionsDimensionnement = {},
): Proposition {
  const t0 = performance.now();
  const cible = opts.cible ?? 1.0;
  const postes = postesActifs(depart);

  let projet = depart;
  let evaluations = 0;
  const changements = new Map<string, ChangementPoste>();
  const insuffisants = new Set<string>();

  /**
   * Taux de travail des pièces d'un poste, pour un projet donné — et le modèle
   * construit pour l'obtenir, que l'appelant réutilise au lieu de le refaire.
   */
  const evaluer = (p: ProjectParams, poste: Poste): Evaluation => {
    evaluations += 1;
    const model = buildProject(p);
    // Seule la partie du rapport où se lisent les pièces du poste est établie.
    const rapport = runChecks(p, model, poste.perimetre);
    return { taux: tauxDuPoste(poste, model, rapport), model, rapport };
  };

  /** Cherche le profil du poste, le reste du projet étant ce qu'il est à cet instant. */
  const regler = (poste: Poste, initial: Evaluation): void => {
    const avant = poste.profil(projet);
    const famille = getProfile(avant).family;
    const tauxAvant = initial.taux;
    const liste = proposables(
      candidats(poste).filter((id) => !classeQuatre(id, poste.nuance(projet))),
      longueurMax(initial.model, poste),
    );

    // Un profil déjà évalué ne l'est pas deux fois — à commencer par l'actuel.
    const memo = new Map<string, number>([[avant, tauxAvant]]);
    const taux = (p: ProjectParams): number => {
      const id = poste.profil(p);
      const connu = memo.get(id);
      if (connu !== undefined) return connu;
      const t = evaluer(p, poste).taux;
      memo.set(id, t);
      return t;
    };

    const lignes = lignesDuPoste(poste, initial.model, initial.rapport);
    const dans = (memeFamille: boolean): string[] =>
      liste.filter(
        (id) =>
          (getProfile(id).family === famille) === memeFamille &&
          (opts.balayageComplet || id === avant || minorant(id, lignes) <= cible),
      );
    const memeFamille = dans(true);
    // Recherche LOCALE autour du profil actuel quand le taux suit la masse dans
    // la famille ; balayage complet sinon (treillis, changement de famille, et
    // profils à froid : un Z 250×2 pèse moins qu'un Z 200×3 et tient mieux).
    const suitLaMasse = poste.monotone && famille !== 'Z' && famille !== 'C';
    let choix =
      opts.changerDeFamille || opts.balayageComplet || !suitLaMasse || !memeFamille.includes(avant)
        ? chercher(projet, poste, opts.changerDeFamille ? triParMasse([...memeFamille, ...dans(false)]) : memeFamille, cible, taux)
        : chercherAutour(projet, poste, memeFamille, avant, cible, taux);
    // Dernier recours : rien ne tient dans la famille. On cherche ailleurs — et
    // le changement de famille sera écrit sur la ligne.
    if (choix === null && !opts.changerDeFamille) choix = chercher(projet, poste, dans(false), cible, taux);
    if (choix === null) {
      insuffisants.add(poste.libelle);
      return;
    }
    if (choix.profil === avant) return;
    projet = poste.poser(projet, choix.profil);
    // Un poste repris deux fois ne fait qu'une ligne : du départ à l'arrivée.
    const premiere = changements.get(poste.id);
    const origine = premiere?.avant ?? avant;
    const tauxOrigine = premiere?.tauxAvant ?? tauxAvant;
    if (choix.profil === origine) {
      changements.delete(poste.id);
      return;
    }
    const ga = getProfile(origine).G;
    const gb = getProfile(choix.profil).G;
    changements.set(poste.id, {
      poste: poste.libelle,
      avant: origine,
      apres: choix.profil,
      tauxAvant: tauxOrigine,
      tauxApres: choix.taux,
      motif: tauxOrigine > cible ? 'renfort' : gb > ga ? 'elancement' : 'allegement',
      deltaKgParM: gb - ga,
      familleAvant: getProfile(origine).family,
      familleApres: getProfile(choix.profil).family,
      entraine: poste.entraine?.(projet) ?? null,
    });
  };

  let modeleDepart: StructuralModel | null = null;
  for (const [i, poste] of postes.entries()) {
    const initial = evaluer(projet, poste);
    modeleDepart ??= initial.model;
    regler(poste, initial);
    opts.onProgres?.(i + 1, postes.length, poste.libelle);
  }

  /*
   * ⚠ REPRISES. Un poste réglé plus tard change les efforts de ceux d'avant : un
   * poteau allégé plie davantage, et c'est l'entrait de la ferme qu'il porte qui
   * prend le moment. Une seule passe rendait une ferme « dimensionnée » dont
   * l'entrait travaillait à 1,35. On relit donc le tout, et l'on renforce ce qui
   * a cédé — jamais l'inverse : c'est ce qui fait converger.
   */
  let modeleFinal = buildProject(projet);
  let final = runChecks(projet, modeleFinal);
  for (let tour = 0; tour < REPRISES_MAX; tour++) {
    const [modele, rapport] = [modeleFinal, final];
    const cedes = postes.filter((x) => !insuffisants.has(x.libelle) && tauxDuPoste(x, modele, rapport) > cible);
    if (cedes.length === 0) break;
    for (const poste of cedes) {
      const initial = evaluer(projet, poste);
      // Un poste renforcé juste avant a pu suffire à le soulager.
      if (initial.taux > cible) regler(poste, initial);
    }
    modeleFinal = buildProject(projet);
    final = runChecks(projet, modeleFinal);
    evaluations += 1;
  }

  let assemblages: PropositionAssemblages | null = null;
  if (opts.assemblages) {
    opts.onProgres?.(postes.length, postes.length, 'Assemblages');
    assemblages = dimensionnerAssemblages(projet, cible);
    evaluations += assemblages.evaluations;
    if (assemblages.projet !== projet) {
      projet = assemblages.projet;
      modeleFinal = buildProject(projet);
      final = runChecks(projet, modeleFinal);
    }
  }

  const [modele, rapport] = [modeleFinal, final];
  const parId = new Map(postes.map((x) => [x.id, x]));
  return {
    assemblages,
    projet,
    // Le taux écrit est celui du projet RENDU, pas celui de l'instant du choix.
    changements: [...changements].map(([id, c]) => ({
      ...c,
      tauxApres: tauxDuPoste(parId.get(id) as Poste, modele, rapport),
    })),
    masseAvant: (modeleDepart ?? buildProject(depart)).stats.massKg,
    masseApres: modeleFinal.stats.massKg,
    tauxMax: final.maxRatio,
    insuffisants: [...insuffisants],
    evaluations,
    ms: performance.now() - t0,
  };
}

/** Ce qu'un essai rend : le taux du poste, et de quoi en tirer davantage. */
interface Evaluation {
  readonly taux: number;
  readonly model: StructuralModel;
  readonly rapport: ChecksReport;
}
