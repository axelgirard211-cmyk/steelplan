import { teteBoulonnable } from '../build/connections/potelets';
import { LISSE_DE_TETE } from '../build/secondaire/facades';
import { ouverturesValides } from '../build/secondaire/ouvertures';
import { getProfile, PROFILES, profilesByFamily, type ProfileFamily } from '../catalog/index';
import type { Profile, SteelGradeId } from '../catalog/types';
import type { Member } from '../geometry/member';
import { accorderPignon, pignonsDistincts, type FrameParams } from '../model/frame';
import type { ProjectParams } from '../model/project';
import { estAjoutee } from '../model/retouches3d';
import type { CheckLine } from './types';

/**
 * LES POSTES DIMENSIONNABLES.
 *
 * ⚠ Un « poste » n'est ni une barre ni un repère : c'est UN champ de profil du
 * projet, et l'ensemble des pièces qu'il commande. Changer `frame.columnProfile`
 * change tous les poteaux d'un coup — c'est précisément ce qui rend le
 * dimensionnement automatique possible, et c'est aussi ce qui interdit de
 * raisonner repère par repère.
 *
 * Chaque poste sait trois choses : où lire son profil, comment l'écrire, et
 * QUELLES pièces en dépendent. La troisième n'est pas déductible du rôle seul :
 * la poutre au vent, les palées et le contreventement de pignon portent tous le
 * rôle `contreventement` et ont pourtant trois profils distincts. C'est la
 * position, écrite par le générateur, qui les sépare.
 */

export interface Poste {
  readonly id: string;
  readonly libelle: string;
  /** Familles de profils proposées : on n'essaie pas un IPE 600 en lierne. */
  readonly familles: readonly ProfileFamily[];
  readonly profil: (p: ProjectParams) => string;
  /** Nuance employée par ce poste : elle décide du classement de section. */
  readonly nuance: (p: ProjectParams) => SteelGradeId;
  readonly poser: (p: ProjectParams, profil: string) => ProjectParams;
  /** La pièce dépend-elle de ce poste ? */
  readonly concerne: (m: Member) => boolean;
  /** Pièces qui SUIVENT ce poste sans être vérifiées avec lui, s'il y en a. */
  readonly entraine?: (p: ProjectParams) => string | null;
  /**
   * Le taux décroît-il avec la masse, dans une même famille ? Vrai pour les
   * poutrelles et les U, dont toutes les caractéristiques croissent ensemble,
   * et pour les croix de contreventement, tendues : leur taux ne dépend que de l'aire.
   * FAUX pour les barres de ferme et les diagonales seules, comprimées : à masse
   * égale, un tube plus large et plus mince flambe moins. C'est ce qui autorise une recherche
   * LOCALE autour du profil actuel au lieu de tout le catalogue.
   */
  readonly monotone: boolean;
  /** Partie du rapport où se lisent ses pièces : le dimensionnement n'établit qu'elle. */
  readonly perimetre: 'portique' | 'secondaire';
  /**
   * Critère d'une AUTRE pièce que ce poste commande aussi : lesquelles, et le taux à
   * retenir de leur ligne du rapport.
   */
  readonly partage?: { readonly concerne: (m: Member) => boolean; readonly taux: (l: CheckLine) => number };
  /**
   * Ce profil s'assemble-t-il ? Ce que le rapport ne chiffre pas, et qui suffit à l'écarter :
   * un potelet trop menu, dont la tête n'a pas la place de ses boulons.
   */
  readonly admis?: (p: ProjectParams) => boolean;
}

/**
 * Les chevêtres d'ouverture suivent la hauteur des lisses.
 *
 * ⚠ Même hauteur imposée (bardage plan, attaches plaquées) : une lisse allégée
 * d'UPE 160 en UPE 140 rendait le projet invalide, la recherche l'écartait, et
 * les lisses restaient bloquées à leur hauteur sans que rien ne dise pourquoi.
 * Le chevêtre garde sa famille quand elle a cette hauteur, et prend sinon le
 * profil des lisses ; son propre poste le renforce ensuite, s'il le faut.
 */
export function chevetreALaHauteurDe(p: ProjectParams, lisse: string): string {
  const actuel = getProfile(p.ouvertures.profile);
  const convient = (q: Profile): boolean => Math.abs(q.h - getProfile(lisse).h) <= 0.5;
  if (convient(actuel)) return actuel.id;
  return profilesByFamily(actuel.family).find(convient)?.id ?? lisse;
}

const perce = (p: ProjectParams): boolean => ouverturesValides(p).length > 0;

/** Ce que commande le profil des chevêtres : montants, linteaux, et la lisse qui tient leur tête. */
const estAuChevetre = (m: Member): boolean => m.role === 'chevetre' || (m.role === 'lisse' && m.position.startsWith(LISSE_DE_TETE));

const POTEAU: readonly ProfileFamily[] = ['HEA', 'HEB', 'HEM', 'IPE'];
const TRAVERSE: readonly ProfileFamily[] = ['IPE', 'HEA', 'HEB'];
/*
 * ⚠ Les profils formés à froid y sont : sans eux, un projet en pannes Z sortait
 * du dimensionnement en IPE, « aucun profil de la famille ne tenant » — alors
 * qu'aucun n'avait été essayé. Le Z reste aux pannes, le C aux deux.
 */
const PANNE: readonly ProfileFamily[] = ['IPE', 'UPE', 'Z', 'C'];
const LISSE: readonly ProfileFamily[] = ['UPE', 'UPN', 'C'];
/** À la hauteur des lisses, un HEB est ce qui renforce un U. */
const CHEVETRE: readonly ProfileFamily[] = ['UPE', 'UPN', 'IPE', 'HEA', 'HEB', 'C'];
const TREILLIS: readonly ProfileFamily[] = ['L', 'LI', 'CHS', 'SHS', 'RHS'];
const DIAGONALE: readonly ProfileFamily[] = ['CHS', 'L', 'SHS'];

/** Le même poste d'ossature principale, aux portiques courants et aux pignons qui ont le leur. */
interface PosteDePortique {
  readonly role: 'poteau' | 'traverse';
  readonly libelle: string;
  readonly familles: readonly ProfileFamily[];
  readonly courant: 'columnProfile' | 'rafterProfile';
  readonly pignon: 'gableColumnProfile' | 'gableRafterProfile';
}

const POTEAUX: PosteDePortique = { role: 'poteau', libelle: 'Poteaux', familles: POTEAU, courant: 'columnProfile', pignon: 'gableColumnProfile' };
const TRAVERSES: PosteDePortique = { role: 'traverse', libelle: 'Traverses', familles: TRAVERSE, courant: 'rafterProfile', pignon: 'gableRafterProfile' };

/**
 * Le poste des portiques courants, et celui des pignons quand ils ont leurs propres profils.
 *
 * ⚠ Ils n'en faisaient qu'un. Aucune traverse courante ne renforce celle du pignon : trop
 * faible, elle faisait répondre « aucun profil du catalogue ne tient » ; et choisir une
 * traverse de pignon dans la vue 3D changeait le profil des autres.
 */
function postesDePortique(p: ProjectParams, x: PosteDePortique): Poste[] {
  const distinct = pignonsDistincts(p);
  const auPignon = (m: Member): boolean => {
    const file = Number.parseInt(m.id, 10);
    return distinct && (file === 0 || file === p.grid.nBays);
  };
  const poste = (suffixe: string, libelle: string, cle: keyof FrameParams & (typeof x.courant | typeof x.pignon), concerne: (m: Member) => boolean): Poste => ({
    id: `${x.role}${suffixe}`,
    libelle,
    familles: x.familles,
    profil: (q) => q.frame[cle],
    nuance: (q) => q.frame.grade,
    poser: (q, v) => {
      const frame = { ...q.frame, [cle]: v };
      return { ...q, frame: cle === x.pignon ? frame : accorderPignon(frame) };
    },
    concerne: (m) => m.role === x.role && concerne(m),
    monotone: true,
    perimetre: 'portique',
    /*
     * ⚠ Le déplacement en tête se lit sur le POTEAU, mais la traverse en
     * décide autant que lui — davantage sur des pieds articulés, où aucun
     * poteau ne le tient seul derrière une traverse trop souple. Sans ce
     * partage, le vent par zones laissait des hangars « insuffisants » que
     * renforcer la traverse d'un cran suffisait à faire passer.
     */
    ...(x.role === 'traverse' ? { partage: { concerne: (m: Member) => m.role === 'poteau' && concerne(m), taux: (l: CheckLine) => l.ratios.fleche } } : {}),
  });
  return [
    poste('', x.libelle, x.courant, (m) => !auPignon(m)),
    ...(distinct ? [poste('-pignon', `${x.libelle} de pignon`, x.pignon, auPignon)] : []),
  ];
}

/** Postes réellement présents dans ce projet. */
export function postesActifs(p: ProjectParams): Poste[] {
  const out: Poste[] = [];

  if (p.secondary.purlins.enabled) {
    out.push({
      id: 'panne',
      libelle: 'Pannes',
      familles: PANNE,
      profil: (x) => x.secondary.purlins.profile,
      nuance: (x) => x.secondary.purlins.grade,
      poser: (x, v) => ({
        ...x,
        secondary: { ...x.secondary, purlins: { ...x.secondary.purlins, profile: v } },
      }),
      concerne: (m) => m.role === 'panne',
      monotone: true,
      perimetre: 'secondaire',
    });
  }

  if (p.secondary.rails.enabled) {
    out.push({
      id: 'lisse',
      libelle: 'Lisses',
      familles: LISSE,
      profil: (x) => x.secondary.rails.profile,
      nuance: (x) => x.secondary.rails.grade,
      poser: (x, v) => ({
        ...x,
        secondary: { ...x.secondary, rails: { ...x.secondary.rails, profile: v } },
        ouvertures: perce(x) ? { ...x.ouvertures, profile: chevetreALaHauteurDe(x, v) } : x.ouvertures,
      }),
      concerne: (m) => m.role === 'lisse' && !estAuChevetre(m),
      monotone: true,
      perimetre: 'secondaire',
      entraine: (x) => (perce(x) ? 'chevêtres d’ouverture (même hauteur que les lisses)' : null),
    });
  }

  if (perce(p)) {
    out.push({
      id: 'chevetre',
      libelle: 'Chevêtres d’ouverture',
      // Un tube n'a pas d'aile où boulonner une lisse : il ne se propose qu'à qui l'a choisi.
      familles: [...new Set([...CHEVETRE, getProfile(p.ouvertures.profile).family])],
      profil: (x) => x.ouvertures.profile,
      nuance: (x) => x.ouvertures.grade,
      poser: (x, v) => ({ ...x, ouvertures: { ...x.ouvertures, profile: v } }),
      concerne: estAuChevetre,
      monotone: true,
      perimetre: 'secondaire',
    });
  }

  for (const [cle, libelle, motif] of [
    ['roof', 'Poutre au vent', 'poutre au vent'],
    ['wall', 'Palées de stabilité', 'palée de stabilité'],
    ['gable', 'Contreventement de pignon', 'contreventement de pignon'],
  ] as const) {
    if (!p.bracing[cle].enabled) continue;
    out.push({
      id: `contreventement-${cle}`,
      libelle,
      familles: DIAGONALE,
      profil: (x) => x.bracing[cle].profile,
      nuance: (x) => x.bracing.grade,
      poser: (x, v) => ({
        ...x,
        bracing: { ...x.bracing, [cle]: { ...x.bracing[cle], profile: v } },
      }),
      concerne: (m) => m.role === 'contreventement' && m.position.startsWith(motif),
      monotone: p.bracing[cle].shape === 'croix',
      perimetre: 'secondaire',
    });
  }

  if (p.truss.enabled) {
    const membre = (
      id: string,
      libelle: string,
      cle: 'topChordProfile' | 'bottomChordProfile' | 'postProfile' | 'diagonalProfile',
      role: Member['role'],
      familles: readonly ProfileFamily[],
    ): Poste => ({
      id,
      libelle,
      familles,
      profil: (x) => x.truss[cle],
      nuance: (x) => x.truss.grade,
      poser: (x, v) => ({ ...x, truss: { ...x.truss, [cle]: v } }),
      concerne: (m) => m.role === role,
      monotone: false,
      perimetre: 'portique',
    });
    out.push(
      membre('membrure-sup', 'Membrure supérieure', 'topChordProfile', 'membrure-sup', TREILLIS),
      membre('membrure-inf', 'Membrure inférieure', 'bottomChordProfile', 'membrure-inf', TREILLIS),
      membre('montant', 'Montants de ferme', 'postProfile', 'montant', TREILLIS),
      membre('diagonale', 'Diagonales de ferme', 'diagonalProfile', 'diagonale', TREILLIS),
    );
  }

  if (p.frame.enabled) out.push(...postesDePortique(p, TRAVERSES));

  // ⚠ Le poteau EN DERNIER, toujours. Il porte tout le reste : l'alléger avant
  // d'avoir figé ce qu'il supporte reviendrait à le dimensionner sur une charge
  // qui va encore changer. Celui du pignon après le poteau courant, dont il a la hauteur.
  out.push(...postesDePortique(p, POTEAUX));

  // Les potelets ne portent rien d'autre qu'eux et leur bardage, et ce sont les semelles des
  // poteaux d'angle qui décident de la place de leur tête : après eux, donc.
  if (p.secondary.gablePosts.enabled) {
    out.push({
      id: 'potelet',
      libelle: 'Potelets',
      familles: POTEAU,
      profil: (x) => x.secondary.gablePosts.profile,
      nuance: (x) => x.secondary.gablePosts.grade,
      poser: (x, v) => ({
        ...x,
        secondary: { ...x.secondary, gablePosts: { ...x.secondary.gablePosts, profile: v } },
      }),
      concerne: (m) => m.role === 'potelet',
      monotone: true,
      perimetre: 'secondaire',
      admis: (x) => teteBoulonnable(x, x.secondary.gablePosts.profile),
    });
  }

  /*
   * ⚠ Une pièce dont la MAIN a choisi le profil n'obéit plus au projet : changer
   * le profil des poteaux ne l'allège ni ne la renforce. La garder dans le poste
   * faisait parcourir tout le catalogue pour un taux qui ne bouge pas, et
   * conclure qu'aucun poteau ne tient.
   */
  const choisie = (id: string): boolean => estAjoutee(id) || p.retouches3d.barres[id]?.profil !== undefined;
  return out.map((x) => ({ ...x, concerne: (m) => x.concerne(m) && !choisie(m.id) }));
}

/**
 * Profils candidats d'un poste, du plus léger au plus lourd.
 *
 * Le tri par masse linéique est ce qui donne son sens à la recherche : « le plus
 * léger qui tient » est la définition même du dimensionnement économique, et
 * l'acier se paie au kilo.
 */
export function candidats(poste: Poste): string[] {
  return PROFILES.filter((x) => poste.familles.includes(x.family))
    .slice()
    .sort((a, b) => a.G - b.G || a.id.localeCompare(b.id))
    .map((x) => x.id);
}
