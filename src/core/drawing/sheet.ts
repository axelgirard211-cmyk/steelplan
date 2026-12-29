import type { Poste } from './postes';
import type { SheetFormat } from './layout';
import type { DrawScene } from './scene';

/** Nature d'une planche, qui détermine son titre et son ordre dans le dossier. */
export type SheetKind =
  | 'ensemble'
  | 'elevation'
  | 'coupe'
  | 'debit'
  | 'fabrication'
  | 'detail'
  | 'fondations'
  | 'montage'
  /** Calepinage et commande de la couverture et du bardage. */
  | 'enveloppe'
  | 'nomenclature'
  /** Documents de poste : calepinage, tôlerie, peinture, contrôle, colisage. */
  | 'atelier'
  /** Feuille blanche que le dessinateur a ajoutée (`planchesAjoutees.ts`). */
  | 'ajoutee'
  /** Page de garde d'un dossier de poste : elle accompagne le dossier, hors numérotation. */
  | 'bordereau';

export interface Sheet {
  readonly id: string;
  readonly kind: SheetKind;
  readonly titre: string;
  readonly format: SheetFormat;
  /** Dénominateur de l'échelle normalisée retenue. */
  readonly echelle: number;
  /** Tableaux, ou pièces chacune à son échelle : la planche n'en annonce aucune. */
  readonly sansEchelle?: true;
  readonly scene: DrawScene;
  /**
   * Postes destinataires, quand la planche les connaît mieux que la table de
   * diffusion (voir `destinataires`).
   */
  readonly postes?: readonly Poste[];
  /** Empreinte du modèle d'aujourd'hui, sur une planche ajoutée : les autres en sont tirées, et le suivent. */
  readonly modele?: string;
}
