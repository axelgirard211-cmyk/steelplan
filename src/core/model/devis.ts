/**
 * DEVIS CLIENT — ce que le chiffrage ne dit pas.
 *
 * ⚠ Le chiffrage donnait un prix de revient et ses quantités, pour soi. Répondre
 * à un client demandait encore de recopier ces chiffres dans un traitement de
 * texte : c'est là qu'on oublie un lot, qu'on se trompe de TVA, ou qu'on envoie
 * une marge par mégarde. Le devis se rédige ici, à partir des mêmes montants ;
 * on ne saisit que ce que le modèle ignore — à qui, quand, à quelles conditions.
 *
 * Ce qui décrit l'ENTREPRISE n'est pas ici : c'est le même texte sur tous les
 * devis, il est mémorisé sur le poste (voir `io/entreprise`).
 */

/** Lots de l'ouvrage, dans l'ordre où un devis les présente. */
export type Lot = 'charpente' | 'traitement' | 'chantier' | 'couverture' | 'bardage' | 'fermetures';

export const LOTS: readonly { readonly id: Lot; readonly titre: string }[] = [
  { id: 'charpente', titre: 'Charpente métallique' },
  { id: 'traitement', titre: 'Traitement de surface' },
  { id: 'chantier', titre: 'Transport et montage' },
  { id: 'couverture', titre: 'Couverture' },
  { id: 'bardage', titre: 'Bardage' },
  { id: 'fermetures', titre: 'Portails, portes et châssis' },
];

/** Sort d'un lot : dans le prix, proposé à part, ou laissé à d'autres. */
export type StatutLot = 'compris' | 'option' | 'exclu';
export const STATUTS_LOT: readonly StatutLot[] = ['compris', 'option', 'exclu'];

/**
 * TVA facturée par l'entreprise, due par le client quand on est sous-traitant
 * d'une entreprise de bâtiment, ou non applicable en franchise en base.
 */
export type RegimeTva = 'normal' | 'autoliquidation' | 'franchise';
export const REGIMES_TVA: readonly RegimeTva[] = ['normal', 'autoliquidation', 'franchise'];

export interface DevisParams {
  readonly numero: string;
  /** Date d'émission (AAAA-MM-JJ) ; vide : le jour où l'on sort le devis. */
  readonly date: string;
  /** Durée de validité de l'offre (jours). */
  readonly validite: number;
  /** Objet du devis ; vide : rédigé d'après le bâtiment. */
  readonly objet: string;
  readonly adresseClient: string;
  readonly adresseChantier: string;
  /** Délai d'exécution ; vide : « à convenir à la commande ». */
  readonly delai: string;
  readonly lots: Readonly<Record<Lot, StatutLot>>;
  /** Quantités et prix unitaires au devis ; sinon, un seul montant par lot. */
  readonly prixUnitaires: boolean;
  /** Remise commerciale sur les lots compris (%). */
  readonly remise: number;
  readonly regimeTva: RegimeTva;
  /** Taux de TVA (%). */
  readonly tva: number;
  /** Acompte à la commande (% du montant à payer). */
  readonly acompte: number;
  /** Règlement du solde. */
  readonly reglement: string;
  /** Ce que valent les sections chiffrées, et ce qui reste à étudier ; vide : rien n'est écrit. */
  readonly etudes: string;
  /** Une exclusion par ligne ; ce qui n'est pas chiffré s'y ajoute de soi-même. */
  readonly nonCompris: string;
  /** Précisions au client, une par ligne. */
  readonly precisions: string;
  /**
   * Déchets du chantier : quantité estimée, tri, lieu de dépôt, coût — le tout
   * exigé au devis de travaux par l'article D. 541-45-1 du code de l'environnement.
   */
  readonly dechets: string;
}

export const DEVIS_PAR_DEFAUT: DevisParams = {
  numero: '',
  date: '',
  validite: 30,
  objet: '',
  adresseClient: '',
  adresseChantier: '',
  delai: '',
  lots: {
    charpente: 'compris',
    traitement: 'compris',
    chantier: 'compris',
    couverture: 'compris',
    bardage: 'compris',
    fermetures: 'compris',
  },
  prixUnitaires: true,
  remise: 0,
  regimeTva: 'normal',
  tva: 20,
  acompte: 30,
  reglement: 'Solde à la réception des travaux, par virement, à 30 jours.',
  etudes:
    'Sections issues d’un pré-dimensionnement aux Eurocodes sous les charges indiquées. La note de calcul d’exécution les confirmera avant la fabrication.',
  nonCompris: [
    'Étude de sol, fondations, massifs, longrines et dallage',
    'Permis de construire et démarches administratives',
    'Raccordement des eaux pluviales, réseaux et électricité',
    'Désenfumage et protection contre l’incendie',
  ].join('\n'),
  precisions: '',
  dechets: '',
};
