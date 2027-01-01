import type { Copie } from '../../../core/drawing/autreEchelle';
import type { Affine } from '../../../core/drawing/geometrie2d';
import type { Geste, Lot } from '../../../core/drawing/poser';
import type { Regle } from '../../../core/drawing/regle';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import type { Bbox, DrawEntity, Layer, Pt } from '../../../core/drawing/scene';
import type { Sheet } from '../../../core/drawing/sheet';
import type { PointVise, Suivi } from '../../../core/drawing/viseur2d';
import type { Cadrage } from '../../../render2d/vue';
import type { Question, Tapee } from '../../dao/conversation';
import type { Objet, Planche } from '../planche';

/**
 * COMMANDES D'UNE PLANCHE — chacune est une conversation (`dao/conversation.ts`) : ce
 * qu'elle peut demander, ce qu'on lui répond, et ce dont elle dispose.
 *
 * ⚠ Les points sont en millimètres papier, Y vers le haut ; ce qui se tape et ce qui
 * se lit est en millimètres réels, par l'échelle de la vue où l'on est (`Planche.regle`).
 */

/** Ce que vise la main. */
export interface Visee2d extends PointVise {
  /** Là où est vraiment le pointeur, avant l'accrochage. */
  readonly brut: Pt;
  readonly sous: Objet | null;
  /** Maj est tenue : là où elle ne tient pas une direction, elle retourne l'outil. */
  readonly maj: boolean;
}

/** Ce que la vue montre en attendant : rien n'est encore tracé. */
export interface Apercu {
  /** Ce qui serait tracé. */
  readonly traces?: readonly EntiteDessin[];
  /** Ce qui s'en irait. */
  readonly retire?: readonly EntiteDessin[];
  /** Où iraient les objets choisis, ou ceux-ci. */
  readonly mouvements?: readonly Affine[];
  readonly objets?: readonly string[];
  /** Traits d'aide, qui ne seront pas tracés. */
  readonly aides?: readonly (readonly [Pt, Pt])[];
  readonly surligne?: readonly string[];
  /** Ce qui se lit près du pointeur. */
  readonly texte?: string;
}

/** Ce qu'une commande demande, et ce que l'écran montre en attendant. */
export interface Demande extends Question {
  /**
   * Ce que fait la main : pointer, désigner un objet, en choisir, tirer une fenêtre
   * autour de sommets, ou rien — la réponse se tape.
   */
  readonly attend: 'point' | 'objet' | 'selection' | 'fenetre' | 'valeur';
  /** D'où partent les distances, et les directions que suit le pointeur. */
  readonly base?: Pt;
  /**
   * Là où se comptent les distances, si ce n'est pas au point de base. ⚠ Un trou se déplace
   * dans sa vue, même pris par un point de la marge, qui n'est pas à la même échelle.
   */
  readonly lieu?: Pt;
  /** Directions à suivre, en plus de l'horizontale et de la verticale. */
  readonly axes?: readonly Suivi[];
  /**
   * Ce à quoi se prend le pointeur, si ce n'est pas tout : une ligne de cote s'aligne
   * sur ses voisines, et le côté où l'on décale ne se prend à rien.
   */
  readonly accroche?: 'cotes' | 'rien';
  /** Ce que l'on trace sans l'avoir encore posé : le pointeur s'y prend aussi. */
  readonly ebauche?: readonly DrawEntity[];
  /** Ce que l'on obtiendrait en validant ici, avec ce qui est déjà écrit à la ligne de commande. */
  readonly apercu?: (v: Visee2d, ecrit: string) => Apercu;
}

export type Reponse =
  | { readonly type: 'point'; readonly visee: Visee2d }
  /** Une fenêtre tirée, et les objets qu'elle touche. */
  | { readonly type: 'fenetre'; readonly f: Bbox; readonly objets: readonly string[] }
  | Tapee;

/** Réglages des outils, gardés d'une commande et d'une planche à l'autre. Longueurs réelles, sauf mention. */
export interface Reglages {
  readonly calque: Layer;
  /** Hauteur des textes et des repères (mm papier). */
  readonly hauteurTexte: number;
  readonly angleTexte: number;
  readonly rayon: number;
  readonly pan: readonly [number, number];
  readonly decalage: number;
  /** Écartement des hachures (mm papier), et leur inclinaison. */
  readonly hachure: { readonly pas: number; readonly angle: number };
  readonly cotes: number;
}

/** Ce que devient un objet : ces entités-ci, ou rien. */
export interface Changement {
  readonly cle: string;
  readonly par: readonly EntiteDessin[];
}

/** Des objets recopiés d'après d'autres, d'un seul tenant : une copie par modèle, dans le même ordre. */
export interface Recopie extends Omit<Lot, 'modeles'> {
  readonly modeles: readonly EntiteDessin[];
  readonly copies: readonly EntiteDessin[];
}

/** De combien une modification agrandit les objets qu'elle change, si elle le fait ; et ce qu'elle recopie (`poser.ts`). */
export interface Maniere extends Omit<Geste, 'copies'> {
  readonly copies?: readonly Recopie[];
}

/** Ce qu'une modification a laissé derrière elle. */
export interface Ecrit {
  /** Clés des objets nouveaux. */
  readonly neuves: readonly string[];
  /** Où est passé chaque objet changé. */
  readonly suite: ReadonlyMap<string, readonly string[]>;
}

/** Ce que Ctrl+C a retenu : les objets eux-mêmes, qui se collent sur une autre planche. */
export interface Papiers {
  readonly copies: readonly Copie[];
  /** Les mêmes, fonds compris, tels qu'ils étaient sur leur planche ; et ce qui les y mesurait. */
  readonly modeles: readonly EntiteDessin[];
  readonly regle: Regle;
  /** Le point par lequel on les tient. */
  readonly base: Pt;
  /** Échelle de la vue d'où ils viennent, si elle en a une. Chacun porte la sienne : on peut en prendre dans plusieurs. */
  readonly echelle: number | null;
  /** La planche où on les a pris. */
  readonly de: Pick<Sheet, 'id' | 'format'>;
}

/** Ce dont une commande dispose. */
export interface Poste {
  planche(): Planche;
  selection(): readonly string[];
  choisir(cles: Iterable<string>): void;
  /** La sélection d'avant. */
  precedente(): readonly string[];
  /**
   * Change des objets, en ajoute et en recopie, et l'inscrit dans l'historique. La sélection suit
   * ce qu'ils deviennent. `null` si rien ne change.
   */
  ecrire(libelle: string, changements: readonly Changement[], nouvelles?: readonly EntiteDessin[], maniere?: Maniere): Ecrit | null;
  /** Rend ces objets tels que la planche les dessinait ; combien l'ont été. */
  rendre(cles: readonly string[]): number;
  /** Écrit une ligne dans le journal. */
  dire(message: string): void;
  /** Ce que vise le pointeur à cet instant. */
  visee(): Visee2d | null;
  reglages(): Reglages;
  regler(x: Partial<Reglages>): void;
  annuler(): void;
  retablir(): void;
  pressePapiers(): Papiers | null;
  /** Retient les objets choisis, pour les coller ici ou sur une autre planche. */
  copierAuPressePapiers(): void;
  /** Dernière cote posée : la cote continue repart d'elle. */
  derniereCote(): string | null;
  readonly vue: {
    /** Cadre des objets, avec ce qui les entoure si on ne le demande pas au plus juste ; un rectangle de la feuille ; ou la feuille entière. */
    cadrer(quoi: readonly string[] | Bbox | null, cadrage?: Cadrage): void;
  };
}

/** Un bout de conversation, qui rend ce qu'il a appris. */
export type Dialogue<T> = Generator<Demande, T, Reponse>;
export type Commande = Dialogue<void>;
export type Faire = (poste: Poste) => Commande;
