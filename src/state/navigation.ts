import { create } from 'zustand';
import type { Poste } from '../core/drawing/postes';

/**
 * NAVIGATION ENTRE LES VUES — de la pièce cliquée en 3D à sa planche en 2D.
 *
 * Hors du projet : ouvrir une planche ne modifie rien et ne s'annule pas.
 */

export type Onglet = 'projet' | 'vue3d' | 'plans' | 'edition' | 'variantes' | 'nomenclatures' | 'verifications' | 'catalogue';

/**
 * Les ÉTAPES du travail — ce que montre la barre de navigation.
 *
 * Sept onglets à plat obligeaient à savoir où chercher. Ils restent, mais
 * rangés sous quatre étapes : concevoir, vérifier, dessiner, fabriquer. Le
 * catalogue de profils est un outil de consultation, hors du parcours.
 */
export type Etape = 'concevoir' | 'verifier' | 'plans' | 'fabriquer';

/** Chaque étape, dans l'ordre du travail, avec l'onglet sur lequel elle s'ouvre. */
export const ETAPES: readonly { readonly id: Etape; readonly entree: Onglet }[] = [
  { id: 'concevoir', entree: 'projet' },
  { id: 'verifier', entree: 'verifications' },
  { id: 'plans', entree: 'plans' },
  { id: 'fabriquer', entree: 'nomenclatures' },
];

const ETAPE_PAR_ONGLET: Readonly<Record<Onglet, Etape | null>> = {
  projet: 'concevoir',
  vue3d: 'concevoir',
  edition: 'concevoir',
  variantes: 'concevoir',
  verifications: 'verifier',
  plans: 'plans',
  nomenclatures: 'fabriquer',
  catalogue: null,
};

/** L'étape à laquelle appartient un onglet ; `null` pour les outils. */
export function etapeDe(o: Onglet): Etape | null {
  return ETAPE_PAR_ONGLET[o];
}

export function estOnglet(v: string): v is Onglet {
  return Object.prototype.hasOwnProperty.call(ETAPE_PAR_ONGLET, v);
}

/** Les listes et documents de l'étape Fabriquer. */
export type VueFabriquer =
  | 'debit'
  | 'toles'
  | 'boulons'
  | 'soudures'
  | 'colisage'
  | 'changements'
  | 'enveloppe'
  | 'chiffrage'
  | 'devis'
  | 'synthese';

export interface Demande2d {
  readonly planche: string;
  /** Repères à montrer sur la planche : la vue s'y cadre et les sélectionne. */
  readonly reperes: readonly string[];
  /** Montrer plutôt ce que le modèle, en changeant, y a laissé à revoir. */
  readonly aRevoir?: boolean;
}

export type ModeEdition = '3d' | '2d';

interface Navigation {
  onglet: Onglet;
  demande2d: Demande2d | null;
  /** Rubrique de l'onglet Projet à montrer — celle où se corrige une erreur. */
  rubrique: { readonly titre: string; readonly n: number } | null;
  /** Ouvre l'onglet Projet sur la rubrique, qui s'éclaire. */
  allerA(titre: string): void;
  setOnglet(o: Onglet): void;
  /** Ouvre la planche en 2D dans la page d'édition, cadrée sur les repères. */
  voirEn2d(planche: string, reperes: readonly string[]): void;
  /** Ouvre la planche en 2D sur les retouches qu'il faut y revoir. */
  revoirEn2d(planche: string): void;
  /** Ce que montre la page d'édition, retrouvé au retour : le modèle, ou une planche. */
  modeEdition: ModeEdition;
  choisirModeEdition(m: ModeEdition): void;
  /** Ouvre la page d'édition sur le modèle en 3D. */
  modifierEn3d(): void;
  /**
   * Dossier ouvert dans l'onglet Plans : un poste, le dossier complet, ou
   * `null` tant qu'aucun n'est choisi. Gardé d'un onglet à l'autre : revenir
   * aux plans ne fait pas rechoisir.
   */
  postePlans: Poste | 'tous' | null;
  choisirPoste(p: Poste | 'tous' | null): void;
  /** Liste ouverte dans l'étape Fabriquer, retrouvée au retour. */
  vueFabriquer: VueFabriquer;
  choisirVueFabriquer(v: VueFabriquer): void;
}

export const useNavigation = create<Navigation>((set, get) => ({
  onglet: 'projet',
  demande2d: null,
  rubrique: null,
  allerA: (titre) => set({ onglet: 'projet', rubrique: { titre, n: (get().rubrique?.n ?? 0) + 1 } }),
  setOnglet: (onglet) => set({ onglet }),
  // Un objet neuf à chaque demande : redemander la même planche la rouvre, cadrée de nouveau.
  voirEn2d: (planche, reperes) => set({ onglet: 'edition', modeEdition: '2d', demande2d: { planche, reperes } }),
  revoirEn2d: (planche) => set({ onglet: 'edition', modeEdition: '2d', demande2d: { planche, reperes: [], aRevoir: true } }),
  modeEdition: '3d',
  choisirModeEdition: (modeEdition) => set({ modeEdition }),
  modifierEn3d: () => set({ onglet: 'edition', modeEdition: '3d' }),
  postePlans: null,
  choisirPoste: (postePlans) => set({ postePlans }),
  vueFabriquer: 'debit',
  choisirVueFabriquer: (vueFabriquer) => set({ vueFabriquer }),
}));
