import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import { getProfile, type ProfileFamily } from '../catalog/index';
import { commeSurSesFiles } from '../edition3d/bloc';
import type { ProjectParams } from '../model/project';
import { dimensionnerAssemblages, type PropositionAssemblages } from './dimensionnerAssemblages';
import { runChecks, type ChecksReport } from './index';
import type { MotifChangement } from './motifs';
import { candidats, postesActifs, type Poste } from './postes';
import {
  chercher,
  chercherAutour,
  classeQuatre,
  constructible,
  lignesDuPoste,
  longueurMax,
  minorant,
  proposables,
  resteARegler,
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

export interface ChangementPoste {
  readonly poste: string;
  readonly avant: string;
  readonly apres: string;
  /** Taux de travail du poste dans le projet de départ et dans le projet rendu. */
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
  /** Combien de postes ont été réglés : aucun, quand la main a tout effacé ou choisi. */
  readonly postes: number;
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

/** ⚠ D'un bâtiment tourné à la main, un profil essayé déplaçait l'axe d'une pièce sans qu'elle le suive : on cherche sur ses files. */
export const dimensionner = (p: ProjectParams, opts: OptionsDimensionnement = {}): Proposition =>
  commeSurSesFiles(p, (depart) => chercherLesProfils(depart, opts));

function chercherLesProfils(depart: ProjectParams, opts: OptionsDimensionnement): Proposition {
  const t0 = performance.now();
  const cible = opts.cible ?? 1.0;
  const modeleDepart = buildProject(depart);
  const rapportDepart = runChecks(depart, modeleDepart);
  // ⚠ Un poste dont la main a tout effacé travaille à 0,00 : il se voyait proposer le plus léger du catalogue.
  const postes = postesActifs(depart).filter((x) => resteARegler(x, modeleDepart, rapportDepart));

  let projet = depart;
  let evaluations = 0;
  const insuffisants = new Set<string>();
  /** Postes dont le profil de départ n'est pas de ceux qu'on propose : trop élancé, ou de classe 4. */
  const refuses = new Set<string>();

  /**
   * Taux de travail des pièces d'un poste, pour un projet donné — et le modèle
   * construit pour l'obtenir, que l'appelant réutilise au lieu de le refaire.
   */
  const evaluer = (p: ProjectParams, poste: Poste): Evaluation => {
    evaluations += 1;
    const model = buildProject(p);
    // Seule la partie du rapport où se lisent les pièces du poste est établie.
    const rapport = runChecks(p, model, poste.perimetre);
    return { taux: tauxOuRefus(p, poste, model, rapport), model, rapport };
  };

  /**
   * Le projet avec le profil le plus léger qui tient pour ce poste, le reste étant ce
   * qu'il est à cet instant ; `null` si aucun profil du catalogue ne tient.
   */
  const regler = (p: ProjectParams, poste: Poste, initial: Evaluation): ProjectParams | null => {
    const avant = poste.profil(p);
    const famille = getProfile(avant).family;
    const liste = proposables(
      candidats(poste).filter((id) => !classeQuatre(id, poste.nuance(p))),
      longueurMax(initial.model, poste),
    );
    if (avant === poste.profil(depart) && !liste.includes(avant)) refuses.add(poste.id);

    // Un profil déjà évalué ne l'est pas deux fois — à commencer par l'actuel.
    const memo = new Map<string, number>([[avant, initial.taux]]);
    const taux = (essai: ProjectParams): number => {
      const id = poste.profil(essai);
      const connu = memo.get(id);
      if (connu !== undefined) return connu;
      const t = evaluer(essai, poste).taux;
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
        ? chercher(p, poste, opts.changerDeFamille ? triParMasse([...memeFamille, ...dans(false)]) : memeFamille, cible, taux)
        : chercherAutour(p, poste, memeFamille, avant, cible, taux);
    // Dernier recours : rien ne tient dans la famille. On cherche ailleurs — et
    // le changement de famille sera écrit sur la ligne.
    if (choix === null && !opts.changerDeFamille) choix = chercher(p, poste, dans(false), cible, taux);
    if (choix === null) return null;
    return choix.profil === avant ? p : poste.poser(p, choix.profil);
  };

  /**
   * LES CHEVÊTRES ET LA HAUTEUR DES LISSES, ensemble.
   *
   * ⚠ Ils ont la même hauteur, et la plus basse n'est pas toujours la plus légère :
   * autour de cinq portails, des lisses passées d'UPE 160 à UPE 140 obligeaient leurs
   * chevêtres au HEB 140, et le bâtiment « allégé » pesait 870 kg de plus qu'avant. On
   * remonte donc les lisses, une hauteur à la fois, tant que leurs chevêtres pèsent plus
   * qu'elles, et l'on garde le couple le plus léger. C'est aussi ce qui sort d'affaire un
   * chevêtre qu'aucun profil ne tient à la hauteur des lisses.
   */
  const reglerAvecLesLisses = (p: ProjectParams, poste: Poste, initial: Evaluation): ProjectParams | null => {
    const lisse = postes.find((x) => x.id === 'lisse');
    const G = (x: Poste, projetEssaye: ProjectParams): number => getProfile(x.profil(projetEssaye)).G;
    let essai = regler(p, poste, initial);
    if (!lisse || (essai && G(poste, essai) <= G(lisse, essai))) return essai;

    const depuis = getProfile(lisse.profil(p));
    const plusHautes = triParMasse(candidats(lisse)).filter((id) => {
      const q = getProfile(id);
      return q.family === depuis.family && q.G > depuis.G && q.h > depuis.h && !classeQuatre(id, lisse.nuance(p));
    });
    const masse = (x: ProjectParams | null): number => (x ? buildProject(x).stats.massKg : Infinity);
    let retenu = essai;
    let masseRetenue = masse(essai);
    for (const id of plusHautes) {
      const monte = lisse.poser(p, id);
      if (!constructible(p, monte)) continue;
      const e = evaluer(monte, poste);
      if (tauxDuPoste(lisse, e.model, e.rapport) > cible) continue;
      essai = regler(monte, poste, e);
      const m = masse(essai);
      if (m < masseRetenue) [retenu, masseRetenue] = [essai, m];
      if (essai && G(poste, essai) <= G(lisse, essai)) break;
    }
    return retenu;
  };

  /**
   * ⚠ Les poteaux de pignon ont la hauteur des poteaux courants : des IPE 300 légers, à côté
   * de HEB 300, suivaient ceux-ci en HEB 260, et le bâtiment « allégé » pesait plus qu'avant.
   */
  const alourditLePignon = (regle: ProjectParams, initial: Evaluation): boolean =>
    initial.taux <= cible &&
    regle.frame.gableColumnProfile !== projet.frame.gableColumnProfile &&
    buildProject(regle).stats.massKg >= initial.model.stats.massKg;

  const reglerPoste = (poste: Poste, initial: Evaluation): void => {
    const regle = (poste.id === 'chevetre' ? reglerAvecLesLisses : regler)(projet, poste, initial);
    if (!regle) insuffisants.add(poste.libelle);
    else if (poste.id !== 'poteau' || !alourditLePignon(regle, initial)) projet = regle;
  };

  for (const [i, poste] of postes.entries()) {
    reglerPoste(
      poste,
      projet === depart
        ? { taux: tauxOuRefus(depart, poste, modeleDepart, rapportDepart), model: modeleDepart, rapport: rapportDepart }
        : evaluer(projet, poste),
    );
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
    const actuel = projet;
    const cedes = postes.filter((x) => !insuffisants.has(x.libelle) && tauxOuRefus(actuel, x, modele, rapport) > cible);
    if (cedes.length === 0) break;
    for (const poste of cedes) {
      const initial = evaluer(projet, poste);
      // Un poste renforcé juste avant a pu suffire à le soulager.
      if (initial.taux > cible) reglerPoste(poste, initial);
    }
    modeleFinal = buildProject(projet);
    final = runChecks(projet, modeleFinal);
    evaluations += 1;
  }

  const motifDe = (poste: Poste, deltaKgParM: number, tauxAvant: number): MotifChangement => {
    if (tauxAvant > cible) return 'renfort';
    if (deltaKgParM < 0) return 'allegement';
    if (poste.admis?.(depart) === false) return 'place';
    return refuses.has(poste.id) ? 'elancement' : 'suite';
  };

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

  return {
    assemblages,
    projet,
    postes: postes.length,
    changements: postes.flatMap((poste) => {
      const c = changement(poste, depart, projet);
      if (!c) return [];
      /*
       * ⚠ Les deux taux sont ceux de deux projets que l'utilisateur peut OUVRIR : le sien et
       * celui qu'on lui rend. Lus à l'instant du choix, ils décrivaient des étapes du calcul.
       */
      const tauxAvant = tauxDuPoste(poste, modeleDepart, rapportDepart);
      const tauxApres = tauxDuPoste(poste, modeleFinal, final);
      return [{ ...c, tauxAvant, tauxApres, motif: motifDe(poste, c.deltaKgParM, tauxAvant) }];
    }),
    masseAvant: modeleDepart.stats.massKg,
    masseApres: modeleFinal.stats.massKg,
    tauxMax: final.maxRatio,
    insuffisants: [...insuffisants],
    evaluations,
    ms: performance.now() - t0,
  };
}

/** Taux d'un poste pour la recherche : infini quand son profil ne s'assemble pas, si peu chargé soit-il. */
const tauxOuRefus = (p: ProjectParams, poste: Poste, model: StructuralModel, rapport: ChecksReport): number =>
  poste.admis?.(p) === false ? Infinity : tauxDuPoste(poste, model, rapport);

/** Ce qui change pour ce poste entre les deux projets, `null` si rien. */
function changement(
  poste: Poste,
  depart: ProjectParams,
  arrivee: ProjectParams,
): Omit<ChangementPoste, 'tauxAvant' | 'tauxApres' | 'motif'> | null {
  const [avant, apres] = [getProfile(poste.profil(depart)), getProfile(poste.profil(arrivee))];
  if (avant.id === apres.id) return null;
  return {
    poste: poste.libelle,
    avant: avant.id,
    apres: apres.id,
    deltaKgParM: apres.G - avant.G,
    familleAvant: avant.family,
    familleApres: apres.family,
    entraine: poste.entraine?.(arrivee) ?? null,
  };
}

/** Ce qu'un essai rend : le taux du poste, et de quoi en tirer davantage. */
interface Evaluation {
  readonly taux: number;
  readonly model: StructuralModel;
  readonly rapport: ChecksReport;
}
