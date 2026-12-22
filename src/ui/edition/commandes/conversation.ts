import type { Retouche } from '../../../core/edition3d/carnet';
import type { Mouvement } from '../../../core/edition3d/mouvement';
import type { Designation } from '../../../core/edition3d/mouvoir';
import type { PlanDeTravail } from '../../../core/edition3d/plan';
import type { Suivi, Visee } from '../../../core/edition3d/visee';
import type { StructuralModel } from '../../../core/build/types';
import type { SteelGradeId } from '../../../core/catalog/types';
import type { MemberRole } from '../../../core/geometry/member';
import type { Vec3 } from '../../../core/math/vec3';
import type { ProjectParams } from '../../../core/model/project';

/**
 * COMMANDES D'ÉDITION 3D — chacune est une CONVERSATION.
 *
 * « Point de base ? » — un clic. « Point de destination ? » — « @0,0,500 ». Écrite
 * comme elle se tient, une commande demande, attend, demande encore, puis agit.
 * Elle ne connaît ni la souris, ni React, ni la 3D : elle rend des demandes et
 * reçoit des réponses, ce qui permet de la vérifier sans écran.
 */

/** Ce qu'une commande demande, et ce que l'écran montre en attendant. */
export interface Demande {
  /** Ce que dit la ligne de commande. */
  readonly invite: string;
  /**
   * Ce que fait la main : pointer un point du modèle, désigner une pièce, choisir
   * des pièces, tirer une fenêtre autour d'abouts, ou rien — la réponse se tape.
   */
  readonly attend: 'point' | 'piece' | 'selection' | 'abouts' | 'valeur';
  readonly options?: readonly Option[];
  /** Ce que vaut Entrée. */
  readonly defaut?: string;
  /** D'où partent les distances, et les axes que suit le pointeur. */
  readonly base?: Vec3;
  /** Directions à suivre, en plus de celles du bâtiment. */
  readonly axes?: readonly Suivi[];
  /** Plan où tombe un point libre ; `face` : celui de la face visée. */
  readonly plan?: PlanDeTravail | 'face';
  /** Ce que l'on obtiendrait en validant ici. */
  readonly apercu?: (v: Visee) => Apercu;
}

export interface Option {
  /** Ce qui se tape. */
  readonly mot: string;
  readonly libelle: string;
}

/** Ce qui se dessine par-dessus la vue. */
export interface Apercu {
  /** Les pièces choisies, menées par chacun de ces mouvements. */
  readonly mouvements?: readonly Mouvement[];
  /** Pièces que mènent ces mouvements ; la sélection, à défaut. */
  readonly pieces?: readonly string[];
  readonly barres?: readonly BarreDApercu[];
  /** Contours fermés : une tôle, un plan de symétrie. */
  readonly contours?: readonly (readonly Vec3[])[];
  readonly traits?: readonly (readonly [Vec3, Vec3])[];
  readonly cercles?: readonly { readonly centre: Vec3; readonly axe: Vec3; readonly rayon: number }[];
  /** Pièces à montrer du doigt : la limite choisie, la barre qui sera coupée. */
  readonly surligne?: readonly string[];
  /** Points retenus : les abouts à étirer, les sommets déjà posés. */
  readonly points?: readonly Vec3[];
  /** Ce qui se lit près du pointeur, à la place de la distance. */
  readonly texte?: string;
}

export interface BarreDApercu {
  readonly profil: string;
  readonly start: Vec3;
  readonly end: Vec3;
  /** Direction de la hauteur de section ; celle par défaut si elle manque. */
  readonly up?: Vec3;
  readonly miroir?: boolean;
}

export type Reponse =
  | { readonly type: 'point'; readonly visee: Visee }
  /** Abouts pris dans une fenêtre, et pièces prises entières. */
  | { readonly type: 'abouts'; readonly designation: Designation }
  | { readonly type: 'saisie'; readonly texte: string }
  | { readonly type: 'entree' };

/** Réglages des outils, gardés d'une commande à l'autre. */
export interface Reglages {
  readonly profil: string;
  readonly nuance: SteelGradeId;
  readonly role: MemberRole;
  readonly rotation: number;
  readonly epaisseur: number;
  readonly percage: number;
  /** On perce tout ce qui est serré ensemble, ou la seule pièce visée. */
  readonly traversant: boolean;
  readonly equerre: boolean;
  readonly jeu: number;
  readonly raccord: 'onglet' | 'equerre';
  readonly decalage: number;
}

/** Ce dont une commande dispose. */
export interface Poste {
  projet(): ProjectParams;
  modele(): StructuralModel;
  /** Pièces et boulons choisis. */
  selection(): readonly string[];
  choisir(ids: Iterable<string>): void;
  /** La sélection d'avant. */
  precedente(): readonly string[];
  /**
   * Fait une retouche, et l'inscrit dans l'historique. Rend ce que `faire` a rendu, ou
   * `null` si la retouche est refusée : la raison en est dite.
   */
  executer<T extends Retouche>(libelle: string, faire: (p: ProjectParams, m: StructuralModel) => T | null): T | null;
  /** Écrit une ligne dans le journal. */
  dire(message: string): void;
  /** Ce que vise le pointeur à cet instant. */
  visee(): Visee | null;
  plan(): PlanDeTravail;
  /** Le plan de travail choisi, ou `null` si l'on prend celui que l'on regarde de face. */
  planFixe(): PlanDeTravail | null;
  /** Fixe le plan de travail ; `null` : celui que l'on regarde de face. */
  fixerPlan(p: PlanDeTravail | null): void;
  reglages(): Reglages;
  regler(x: Partial<Reglages>): void;
  annuler(): void;
  retablir(): void;
  /** Ce que Ctrl+C a retenu, et le point par lequel on le tient. */
  pressePapiers(): { readonly ids: readonly string[]; readonly base: Vec3 } | null;
  readonly vue: {
    isoler(ids: readonly string[]): void;
    masquer(ids: readonly string[]): void;
    toutAfficher(): void;
    /** Cadre des pièces, ou le bâtiment. */
    cadrer(ids: readonly string[] | null): void;
  };
}

/** Un bout de conversation, qui rend ce qu'il a appris. */
export type Dialogue<T> = Generator<Demande, T, Reponse>;
export type Commande = Dialogue<void>;
export type Faire = (poste: Poste) => Commande;

/** Une commande en cours : la demande à l'écran, et de quoi y répondre. */
export class Conversation {
  private courante: Demande | null;

  constructor(private readonly fil: Commande) {
    this.courante = lire(fil.next());
  }

  get demande(): Demande | null {
    return this.courante;
  }

  /** Rend la demande suivante, ou `null` : la commande est finie. */
  repondre(r: Reponse): Demande | null {
    this.courante = lire(this.fil.next(r));
    return this.courante;
  }

  /** Échap : la commande s'arrête là ; ce qu'elle a fait reste fait. */
  abandonner(): void {
    this.fil.return();
    this.courante = null;
  }
}

const lire = (r: IteratorResult<Demande, void>): Demande | null => (r.done ? null : r.value);
