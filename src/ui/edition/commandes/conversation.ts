import type { Apercu } from '../../../core/edition3d/apercu';
import type { Retouche } from '../../../core/edition3d/carnet';
import type { Designation } from '../../../core/edition3d/mouvoir';
import type { PlanDeTravail } from '../../../core/edition3d/plan';
import type { Suivi, Visee } from '../../../core/edition3d/visee';
import type { StructuralModel } from '../../../core/build/types';
import type { SteelGradeId } from '../../../core/catalog/types';
import type { MemberRole } from '../../../core/geometry/member';
import type { Vec3 } from '../../../core/math/vec3';
import type { ProjectParams } from '../../../core/model/project';
import type { Question, Tapee } from '../../dao/conversation';

/**
 * COMMANDES D'ÉDITION 3D — chacune est une conversation (`dao/conversation.ts`) : ce
 * qu'elle peut demander, ce qu'on lui répond, et ce dont elle dispose.
 */

export type { Apercu, BarreDApercu } from '../../../core/edition3d/apercu';

export type { Option } from '../../dao/conversation';

/** Ce qu'une commande demande, et ce que l'écran montre en attendant. */
export interface Demande extends Question {
  /**
   * Ce que fait la main : pointer un point du modèle, désigner une pièce, choisir
   * des pièces, tirer une fenêtre autour d'abouts, ou rien — la réponse se tape.
   */
  readonly attend: 'point' | 'piece' | 'selection' | 'abouts' | 'valeur';
  /** D'où partent les distances, et les axes que suit le pointeur. */
  readonly base?: Vec3;
  /** Directions à suivre, en plus de celles du bâtiment. */
  readonly axes?: readonly Suivi[];
  /** Plan où tombe un point libre ; `face` : celui de la face visée. */
  readonly plan?: PlanDeTravail | 'face';
  /** Ce que l'on obtiendrait en validant ici. */
  readonly apercu?: (v: Visee) => Apercu;
}

export type Reponse =
  | { readonly type: 'point'; readonly visee: Visee }
  /** Abouts pris dans une fenêtre, et pièces prises entières. */
  | { readonly type: 'abouts'; readonly designation: Designation }
  | Tapee;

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
  /** Où se lisent deux valeurs tapées, et en travers de quoi l'on tourne : X et Y dès que la vue plonge un peu. */
  plan(): PlanDeTravail;
  /** Où tombe un point montré dans le vide. */
  planDuPointeur(): PlanDeTravail;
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
