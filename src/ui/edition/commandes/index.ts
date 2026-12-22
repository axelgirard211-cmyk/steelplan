import type { Faire } from './conversation';
import { ajuster, couper, gruger, joindre, longueur, percer, raccorder } from './faconner';
import { aligner, copier, decaler, deplacer, etirer, miroir, reseau, rotation } from './mouvoir';
import {
  afficher,
  annuler,
  changer,
  chercher,
  coller,
  copierLesProprietes,
  echelle,
  effacer,
  isoler,
  masquer,
  planDeTravail,
  precedente,
  rendre,
  retablir,
  semblables,
  tout,
  zoom,
} from './organiser';
import { barre, mesurer, platine, raidisseur, rectangle, souder, tole } from './tracer';

/**
 * LES COMMANDES, sous les noms qu'un dessinateur tape sans y penser : ceux d'AutoCAD
 * en français, et leurs équivalents anglais.
 */
export type Groupe = 'dessiner' | 'modifier' | 'faconner' | 'organiser';

export const LIBELLE_GROUPE: Readonly<Record<Groupe, string>> = {
  dessiner: 'Dessiner',
  modifier: 'Modifier',
  faconner: 'Façonner',
  organiser: 'Organiser',
};

export interface Commande3d {
  readonly nom: string;
  readonly libelle: string;
  readonly groupe: Groupe;
  /** Le premier est celui que l'on montre. */
  readonly alias: readonly string[];
  readonly aide: string;
  readonly faire: Faire;
  /** Elle n'a pas de bouton : elle se tape, ou se passe d'elle-même. */
  readonly discrete?: true;
}

export const COMMANDES: readonly Commande3d[] = [
  { nom: 'barre', libelle: 'Barre', groupe: 'dessiner', alias: ['B', 'L', 'LI', 'LIGNE', 'LINE', 'PO', 'POLYLIGN', 'POUTRE'], aide: 'Trace des barres bout à bout, de point en point.', faire: barre },
  { nom: 'tole', libelle: 'Tôle', groupe: 'dessiner', alias: ['T', 'TO', 'PLAT', 'GOUSSET'], aide: 'Dessine une tôle par ses sommets, contre la face que l’on clique.', faire: tole },
  { nom: 'rectangle', libelle: 'Tôle rectangulaire', groupe: 'dessiner', alias: ['REC', 'RECTANG', 'RECTANGLE'], aide: 'Une tôle par deux coins, ou par son centre.', faire: rectangle },
  { nom: 'platine', libelle: 'Platine', groupe: 'dessiner', alias: ['PLA', 'PLATINE'], aide: 'Soude une platine en bout de barre, et raccourcit la barre de son épaisseur.', faire: platine },
  { nom: 'raidisseur', libelle: 'Raidisseurs', groupe: 'dessiner', alias: ['RD', 'RAID', 'RAIDIR'], aide: 'Pose une paire de raidisseurs entre les semelles d’un profil en I.', faire: raidisseur },
  { nom: 'souder', libelle: 'Souder', groupe: 'dessiner', alias: ['SOU', 'SOUDURE', 'WELD'], aide: 'Dépose un cordon entre deux pièces.', faire: souder },

  { nom: 'deplacer', libelle: 'Déplacer', groupe: 'modifier', alias: ['D', 'M', 'DEP', 'MOVE'], aide: 'Déplace les pièces choisies ; ce qui tient à elles suit.', faire: deplacer },
  { nom: 'copier', libelle: 'Copier', groupe: 'modifier', alias: ['CO', 'CP', 'COPIE', 'COPY'], aide: 'Copie les pièces choisies, autant de fois que l’on clique.', faire: copier },
  { nom: 'rotation', libelle: 'Rotation', groupe: 'modifier', alias: ['RO', 'ROT', 'TOURNER', 'ROTATE'], aide: 'Tourne autour d’un axe, d’un angle tapé ou montré.', faire: rotation },
  { nom: 'miroir', libelle: 'Miroir', groupe: 'modifier', alias: ['MI', 'MIR', 'SYMETRIE', 'MIRROR'], aide: 'Retourne les pièces de l’autre côté d’un plan.', faire: miroir },
  { nom: 'etirer', libelle: 'Étirer', groupe: 'modifier', alias: ['ET', 'S', 'STRETCH'], aide: 'Tire les abouts pris dans une fenêtre ; l’autre bout reste.', faire: etirer },
  { nom: 'reseau', libelle: 'Réseau', groupe: 'modifier', alias: ['RE', 'AR', 'ARRAY'], aide: 'Répète les pièces en ligne, en rangées ou autour d’un axe.', faire: reseau },
  { nom: 'decaler', libelle: 'Décaler', groupe: 'modifier', alias: ['DEC', 'O', 'OFFSET', 'PARALLELE'], aide: 'Copie une pièce en parallèle, à une distance donnée.', faire: decaler },
  { nom: 'aligner', libelle: 'Aligner', groupe: 'modifier', alias: ['AL', 'ALIGN'], aide: 'Amène un, deux ou trois points d’une pièce sur d’autres.', faire: aligner },
  { nom: 'effacer', libelle: 'Effacer', groupe: 'modifier', alias: ['E', 'EF', 'ERASE', 'SUPPRIMER', 'DELETE'], aide: 'Retire les pièces choisies.', faire: effacer },

  { nom: 'ajuster', libelle: 'Ajuster', groupe: 'faconner', alias: ['AJ', 'TR', 'TRIM', 'PR', 'PROLONGE', 'EX', 'EXTEND'], aide: 'Coupe ou prolonge des barres jusqu’à une face.', faire: ajuster },
  { nom: 'raccorder', libelle: 'Raccorder', groupe: 'faconner', alias: ['RA', 'RAC', 'F', 'FILLET', 'ONGLET', 'CHA'], aide: 'Joint deux barres par leurs bouts, d’onglet ou d’équerre.', faire: raccorder },
  { nom: 'couper', libelle: 'Couper', groupe: 'faconner', alias: ['CU', 'BR', 'COUPURE', 'BREAK', 'SCINDER', 'SPLIT'], aide: 'Coupe une barre en deux, ou en retire un tronçon.', faire: couper },
  { nom: 'joindre', libelle: 'Joindre', groupe: 'faconner', alias: ['J', 'JOIN'], aide: 'Refait une seule barre de tronçons alignés.', faire: joindre },
  { nom: 'longueur', libelle: 'Longueur', groupe: 'faconner', alias: ['LO', 'LEN', 'MODIFLONG', 'LENGTHEN'], aide: 'Donne à une barre une longueur exacte, ou l’allonge de tant.', faire: longueur },
  { nom: 'percer', libelle: 'Percer', groupe: 'faconner', alias: ['PER', 'TROU', 'HOLE', 'C', 'CERCLE'], aide: 'Perce tout ce qui est serré sous le pointeur ; un boulon s’y met.', faire: percer },
  { nom: 'gruger', libelle: 'Gruger', groupe: 'faconner', alias: ['GR', 'GRUGEAGE', 'COPE', 'NOTCH'], aide: 'Retire une semelle au bout d’une barre.', faire: gruger },

  { nom: 'changer', libelle: 'Changer', groupe: 'organiser', alias: ['CH', 'MO', 'PROP', 'PROPRIETES', 'CHANGE'], aide: 'Change profil, nuance, épaisseur, perçage ou gorge de la sélection.', faire: changer },
  { nom: 'copierprop', libelle: 'Copier les propriétés', groupe: 'organiser', alias: ['CPROP', 'MA', 'COPIERPROP', 'MATCHPROP'], aide: 'Donne à d’autres pièces le profil et la nuance de la première.', faire: copierLesProprietes },
  { nom: 'semblables', libelle: 'Semblables', groupe: 'organiser', alias: ['SEM', 'SELECTSIMILAR'], aide: 'Choisit toutes les pièces du même genre.', faire: semblables },
  { nom: 'chercher', libelle: 'Chercher', groupe: 'organiser', alias: ['RECH', 'FIND', 'QSELECT', 'SELECTRAP'], aide: 'Choisit les pièces d’un repère ou d’un profil.', faire: chercher },
  { nom: 'mesurer', libelle: 'Distance', groupe: 'organiser', alias: ['DI', 'DIST', 'DISTANCE', 'MESURER'], aide: 'Mesure entre deux points, axe par axe.', faire: mesurer },
  { nom: 'isoler', libelle: 'Isoler', groupe: 'organiser', alias: ['ISO', 'ISOLER', 'ISOLATE'], aide: 'Ne montre que la sélection.', faire: isoler },
  { nom: 'masquer', libelle: 'Masquer', groupe: 'organiser', alias: ['MAS', 'HIDE'], aide: 'Cache la sélection.', faire: masquer },
  { nom: 'afficher', libelle: 'Tout afficher', groupe: 'organiser', alias: ['AFF', 'SHOW', 'UNISOLATE'], aide: 'Remontre ce qui est isolé ou masqué.', faire: afficher },
  { nom: 'zoom', libelle: 'Zoom', groupe: 'organiser', alias: ['Z', 'ZOOM'], aide: 'Cadre la sélection, ou tout le bâtiment.', faire: zoom },
  { nom: 'plan', libelle: 'Plan de travail', groupe: 'organiser', alias: ['SCU', 'UCS', 'PT'], aide: 'Choisit le plan où tombe un point cliqué dans le vide.', faire: planDeTravail },
  { nom: 'rendre', libelle: 'Rendre au générateur', groupe: 'organiser', alias: ['RG', 'RENDRE'], aide: 'Défait les retouches des pièces choisies.', faire: rendre },

  { nom: 'tout', libelle: 'Tout choisir', groupe: 'organiser', alias: ['TOUT', 'ALL', 'SELTOUT'], aide: 'Choisit toutes les pièces.', faire: tout, discrete: true },
  { nom: 'precedente', libelle: 'Sélection d’avant', groupe: 'organiser', alias: ['P', 'PRECEDENT', 'PREVIOUS'], aide: 'Reprend la sélection d’avant.', faire: precedente, discrete: true },
  { nom: 'coller', libelle: 'Coller', groupe: 'modifier', alias: ['COLLER', 'PASTECLIP'], aide: 'Pose une copie de ce que Ctrl+C a retenu.', faire: coller, discrete: true },
  { nom: 'annuler', libelle: 'Annuler', groupe: 'organiser', alias: ['U', 'ANNULER', 'UNDO'], aide: 'Revient en arrière d’une modification.', faire: annuler, discrete: true },
  { nom: 'retablir', libelle: 'Rétablir', groupe: 'organiser', alias: ['RET', 'RETABLIR', 'REDO'], aide: 'Refait ce qui vient d’être annulé.', faire: retablir, discrete: true },
  { nom: 'echelle', libelle: 'Échelle', groupe: 'modifier', alias: ['EC', 'SC', 'ECHELLE', 'SCALE'], aide: 'Un profil du commerce ne se met pas à l’échelle.', faire: echelle, discrete: true },
];

const cle = (s: string): string =>
  s
    .trim()
    .replace(/^[_'.-]+/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();

const PAR_NOM: ReadonlyMap<string, Commande3d> = new Map(COMMANDES.flatMap((c) => [c.nom, c.libelle, ...c.alias].map((a) => [cle(a), c] as const)));

/** La commande que désigne ce qui a été tapé : un alias, ou le début d'un seul nom. */
export function trouverCommande(texte: string): Commande3d | null {
  const t = cle(texte);
  if (t === '') return null;
  const exacte = PAR_NOM.get(t);
  if (exacte) return exacte;
  const debuts = new Set([...PAR_NOM].filter(([k]) => t.length >= 3 && k.startsWith(t)).map(([, c]) => c));
  const [seule] = debuts;
  return debuts.size === 1 && seule ? seule : null;
}

/**
 * Les commandes que ce début peut désigner, la plus probable d'abord : celle dont
 * c'est l'alias, puis celles dont un nom commence ainsi, puis celles qui en parlent.
 */
export function suggerer(texte: string, maxi = 7): Commande3d[] {
  const t = cle(texte);
  if (!/^[A-Z]/.test(t)) return [];
  const exacte = PAR_NOM.get(t);
  const rang = (c: Commande3d): number => {
    if (c === exacte) return 0;
    if (cle(c.libelle).startsWith(t)) return 1;
    if (c.alias.some((a) => cle(a).startsWith(t))) return 2;
    return t.length >= 3 && cle(`${c.libelle} ${c.aide}`).includes(t) ? 3 : Infinity;
  };
  return COMMANDES.map((c) => ({ c, r: rang(c) }))
    .filter((x) => x.r < Infinity)
    .sort((a, b) => a.r - b.r)
    .slice(0, maxi)
    .map((x) => x.c);
}

export const commande = (nom: string): Commande3d => {
  const c = COMMANDES.find((x) => x.nom === nom);
  if (!c) throw new Error(`commande inconnue : ${nom}`);
  return c;
};

export { Conversation } from './conversation';
export type { Apercu, BarreDApercu, Commande, Demande, Faire, Option, Poste, Reglages, Reponse } from './conversation';
