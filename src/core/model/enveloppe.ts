/**
 * ENVELOPPE — couverture et bardage, le « clos-couvert ».
 *
 * ⚠ Jusqu'ici la couverture n'existait que comme une charge : 0,20 kN/m² posés
 * sur les pannes, sans que personne ne sache de quoi. Le prix affiché s'arrêtait
 * à l'acier, et l'entreprise refaisait à la main, sur un tableur, les mètres
 * carrés de bac, les longueurs à commander et les mètres de façonnés — toutes
 * choses que la géométrie du bâtiment donne déjà.
 *
 * On ne saisit donc que ce que la géométrie ne dit pas : le système retenu, sa
 * teinte, les façades fermées. Le reste — surfaces, bacs, faîtages, rives,
 * fixations — se déduit (voir `build/enveloppe` et `bom/enveloppe`).
 */

/** Systèmes de couverture et de bardage connus du logiciel. */
export type SystemeEnveloppeId =
  | 'bac-63'
  | 'bac-75'
  | 'bac-63-regulateur'
  | 'sandwich-40'
  | 'sandwich-60'
  | 'sandwich-80'
  | 'sandwich-100'
  | 'sandwich-120'
  | 'double-peau'
  | 'etancheite';

export type EmploiEnveloppe = 'couverture' | 'bardage';

export interface SystemeEnveloppe {
  readonly id: SystemeEnveloppeId;
  readonly nom: string;
  /** Désignation courte, pour une planche ou une ligne de tableau. */
  readonly court: string;
  readonly emplois: readonly EmploiEnveloppe[];
  /** Masse surfacique (kg/m²), à comparer à la charge permanente saisie. */
  readonly masse: number;
  /** Épaisseur hors tout, nervures non comprises (mm) : elle place les façonnés. */
  readonly epaisseur: number;
  /**
   * Épaisseur nominale de la tôle vissée sur les pannes ou les lisses (mm), ou 0
   * quand la question ne se pose pas : un panneau sandwich n'est pas une tôle, et
   * le plateau d'un double peau va de poteau à poteau. Elle dit si la peau peut
   * compter comme maintien d'une panne mince (voir `checks/semelleLibre`).
   */
  readonly tole: number;
  /** Largeur utile d'un élément posé (mm), recouvrement déduit. */
  readonly largeurUtile: number;
  /** Plus grande longueur livrée (mm) ; au-delà, on recoupe sur un appui. */
  readonly longueurMax: number;
  /** Recouvrement transversal entre deux éléments d'un même rampant (mm). */
  readonly recouvrement: number;
  /** Fixations principales par élément et par appui. */
  readonly fixationsParAppui: number;
  /** Entraxe des vis de couture sur les recouvrements longitudinaux (mm) ; 0 : emboîtement, aucune. */
  readonly pasCouture: number;
  /** Pente minimale usuelle (%), 0 en bardage. */
  readonly penteMin: number;
}

/**
 * Catalogue GÉNÉRIQUE.
 *
 * ⚠ Ce ne sont pas les produits d'un fabricant : ce sont les familles que tous
 * proposent, avec des masses et des longueurs relevées sur leurs fiches (bac
 * nervuré : 6,03 kg/m² en 63/100, 7,18 en 75/100, livré jusqu'à 12 m ; panneau
 * PIR : 10,8 à 13,8 kg/m² de 40 à 120 mm, livré jusqu'à 13,60 m, pente d'au
 * moins 5 %). La portée admissible entre appuis, elle, dépend du profil exact :
 * elle se lit sur la fiche du fabricant et n'est PAS vérifiée ici.
 */
export const SYSTEMES_ENVELOPPE: readonly SystemeEnveloppe[] = [
  bac('bac-63', 'Bac acier nervuré 63/100, simple peau', 'Bac 63/100', 6.03, 0.63),
  bac('bac-63-regulateur', 'Bac acier 63/100 avec régulateur de condensation', 'Bac 63/100 + régulateur', 6.2, 0.63, ['couverture']),
  bac('bac-75', 'Bac acier nervuré 75/100, simple peau', 'Bac 75/100', 7.18, 0.75),
  panneau('sandwich-40', 40, 10.76),
  panneau('sandwich-60', 60, 11.52),
  panneau('sandwich-80', 80, 12.28),
  panneau('sandwich-100', 100, 13.04),
  panneau('sandwich-120', 120, 13.78),
  {
    id: 'double-peau',
    nom: 'Bardage double peau : plateau, laine minérale et bac 63/100',
    court: 'Double peau',
    emplois: ['bardage'],
    masse: 18,
    epaisseur: 150,
    tole: 0,
    largeurUtile: 1000,
    longueurMax: 12000,
    recouvrement: 200,
    fixationsParAppui: 3,
    pasCouture: 500,
    penteMin: 0,
  },
  {
    id: 'etancheite',
    nom: 'Bac support 75/100, isolant et étanchéité',
    court: 'Bac + étanchéité',
    emplois: ['couverture'],
    masse: 31,
    epaisseur: 150,
    tole: 0.75,
    largeurUtile: 1000,
    longueurMax: 12000,
    recouvrement: 100,
    fixationsParAppui: 3,
    pasCouture: 500,
    penteMin: 3,
  },
];

function bac(
  id: SystemeEnveloppeId,
  nom: string,
  court: string,
  masse: number,
  tole: number,
  emplois: readonly EmploiEnveloppe[] = ['couverture', 'bardage'],
): SystemeEnveloppe {
  return {
    id,
    nom,
    court,
    emplois,
    masse,
    epaisseur: 45,
    tole,
    largeurUtile: 1000,
    longueurMax: 12000,
    recouvrement: 200,
    fixationsParAppui: 3,
    pasCouture: 500,
    penteMin: 7,
  };
}

function panneau(id: SystemeEnveloppeId, ep: number, masse: number): SystemeEnveloppe {
  return {
    id,
    nom: `Panneau sandwich PIR ${ep} mm`,
    court: `Panneau ${ep} mm`,
    emplois: ['couverture', 'bardage'],
    masse,
    epaisseur: ep,
    tole: 0,
    largeurUtile: 1000,
    longueurMax: 13600,
    recouvrement: 200,
    fixationsParAppui: 2,
    pasCouture: 0,
    penteMin: 5,
  };
}

const PAR_ID = new Map(SYSTEMES_ENVELOPPE.map((s) => [s.id, s]));

export function systemeEnveloppe(id: SystemeEnveloppeId): SystemeEnveloppe {
  const s = PAR_ID.get(id);
  if (!s) throw new Error(`Système d’enveloppe inconnu : « ${id} »`);
  return s;
}

/** Identifiants admis pour un emploi, dans l'ordre du catalogue. */
export function systemesPour(emploi: EmploiEnveloppe): readonly SystemeEnveloppe[] {
  return SYSTEMES_ENVELOPPE.filter((s) => s.emplois.includes(emploi));
}

/* ------------------------------------------------------------------ */

/**
 * Teintes courantes des tôles laquées.
 *
 * L'équivalent écran est APPROCHÉ : une teinte se choisit sur le nuancier RAL,
 * jamais sur un moniteur.
 */
export const TEINTES_ENVELOPPE = [
  { ral: 'RAL 7016', nom: 'gris anthracite', ecran: '#383e42' },
  { ral: 'RAL 9006', nom: 'aluminium blanc', ecran: '#a1a1a0' },
  { ral: 'RAL 9002', nom: 'blanc gris', ecran: '#d7d5cb' },
  { ral: 'RAL 9010', nom: 'blanc pur', ecran: '#f1ede1' },
  { ral: 'RAL 7035', nom: 'gris clair', ecran: '#cbd0cc' },
  { ral: 'RAL 7022', nom: 'gris terre d’ombre', ecran: '#4c4a44' },
  { ral: 'RAL 5008', nom: 'bleu gris', ecran: '#2b3a44' },
  { ral: 'RAL 6005', nom: 'vert mousse', ecran: '#114232' },
  { ral: 'RAL 6011', nom: 'vert réséda', ecran: '#6c7c59' },
  { ral: 'RAL 8012', nom: 'brun rouge', ecran: '#66332b' },
  { ral: 'RAL 3009', nom: 'rouge oxyde', ecran: '#6d342d' },
  { ral: 'RAL 1015', nom: 'ivoire clair', ecran: '#e6d2b5' },
] as const;

export type TeinteRal = (typeof TEINTES_ENVELOPPE)[number]['ral'];

/** Couleur d'écran d'une teinte ; gris neutre si elle n'est pas au nuancier. */
export function couleurDeTeinte(ral: string): string {
  return TEINTES_ENVELOPPE.find((t) => t.ral === ral)?.ecran ?? '#9aa0a3';
}

/* ------------------------------------------------------------------ */

export interface CouvertureParams {
  readonly enabled: boolean;
  readonly systeme: SystemeEnveloppeId;
  readonly teinte: TeinteRal;
  /** Saillie de l'élément au-delà de la dernière panne ou du bardage, à l'égout (mm). */
  readonly saillieEgout: number;
  /** Gouttières et descentes d'eaux pluviales au pied des versants. */
  readonly gouttieres: boolean;
}

/**
 * Bardage. Les façades fermées se choisissent une à une : un appentis adossé
 * n'a pas de bardage sur le mur qui le porte, un hangar agricole reste ouvert.
 *
 * ⚠ Une façade SANS LISSES n'est jamais bardée, quoi qu'on coche : le bac n'y
 * trouverait rien où se fixer (`facadesBardees`).
 */
export interface BardageParams {
  readonly enabled: boolean;
  readonly systeme: SystemeEnveloppeId;
  readonly teinte: TeinteRal;
  readonly longPanGauche: boolean;
  readonly longPanDroit: boolean;
  readonly pignonOuest: boolean;
  readonly pignonEst: boolean;
}

export interface EnveloppeParams {
  readonly couverture: CouvertureParams;
  readonly bardage: BardageParams;
}

export const ENVELOPPE_PAR_DEFAUT: EnveloppeParams = {
  couverture: { enabled: true, systeme: 'bac-63', teinte: 'RAL 7016', saillieEgout: 150, gouttieres: true },
  bardage: {
    enabled: true,
    systeme: 'bac-63',
    teinte: 'RAL 9006',
    longPanGauche: true,
    longPanDroit: true,
    pignonOuest: true,
    pignonEst: true,
  },
};
