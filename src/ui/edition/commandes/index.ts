import { Repertoire, type CommandeNommee } from '../../dao/repertoire';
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
import { ouverture } from './ouvrir';
import { barre, mesurer, platine, raidisseur, rectangle, souder, tole } from './tracer';

/** LES COMMANDES DE L'ÉDITION 3D. */
export interface Commande3d extends CommandeNommee {
  readonly faire: Faire;
}

export const COMMANDES: readonly Commande3d[] = [
  { nom: 'barre', libelle: 'Barre', alias: ['B', 'L', 'LI', 'LIGNE', 'LINE', 'PO', 'POLYLIGN', 'POUTRE'], aide: 'Trace des barres bout à bout, de point en point.', faire: barre },
  { nom: 'tole', libelle: 'Tôle', alias: ['T', 'TO', 'PLAT', 'GOUSSET'], aide: 'Dessine une tôle par ses sommets, contre la face que l’on clique.', faire: tole },
  { nom: 'rectangle', libelle: 'Tôle rectangulaire', alias: ['REC', 'RECTANG', 'RECTANGLE'], aide: 'Une tôle par deux coins, ou par son centre.', faire: rectangle },
  { nom: 'platine', libelle: 'Platine', alias: ['PLA', 'PLATINE'], aide: 'Soude une platine en bout de barre, et raccourcit la barre de son épaisseur.', faire: platine },
  { nom: 'raidisseur', libelle: 'Raidisseurs', alias: ['RD', 'RAID', 'RAIDIR'], aide: 'Pose une paire de raidisseurs entre les semelles d’un profil en I.', faire: raidisseur },
  { nom: 'souder', libelle: 'Souder', alias: ['SOU', 'SOUDURE', 'WELD'], aide: 'Dépose un cordon entre deux pièces.', faire: souder },
  { nom: 'ouverture', libelle: 'Ouverture', alias: ['OU', 'OUV', 'PORTE', 'PORTAIL', 'FENETRE', 'CHASSIS', 'DOOR', 'WINDOW'], aide: 'Perce une façade d’un coin à l’autre : porte, portail ou châssis, avec son cadre.', faire: ouverture },

  { nom: 'deplacer', libelle: 'Déplacer', alias: ['D', 'M', 'DEP', 'MOVE'], aide: 'Déplace les pièces choisies ; ce qui tient à elles suit.', faire: deplacer },
  { nom: 'copier', libelle: 'Copier', alias: ['CO', 'CP', 'COPIE', 'COPY'], aide: 'Copie les pièces choisies, autant de fois que l’on clique.', faire: copier },
  { nom: 'rotation', libelle: 'Rotation', alias: ['RO', 'ROT', 'TOURNER', 'ROTATE'], aide: 'Tourne autour d’un axe, d’un angle tapé ou montré.', faire: rotation },
  { nom: 'miroir', libelle: 'Miroir', alias: ['MI', 'MIR', 'SYMETRIE', 'MIRROR'], aide: 'Retourne les pièces de l’autre côté d’un plan.', faire: miroir },
  { nom: 'etirer', libelle: 'Étirer', alias: ['ET', 'S', 'STRETCH'], aide: 'Tire les abouts pris dans une fenêtre ; l’autre bout reste.', faire: etirer },
  { nom: 'reseau', libelle: 'Réseau', alias: ['RE', 'AR', 'ARRAY'], aide: 'Répète les pièces en ligne, en rangées ou autour d’un axe.', faire: reseau },
  { nom: 'decaler', libelle: 'Décaler', alias: ['DEC', 'O', 'OFFSET', 'PARALLELE'], aide: 'Copie une pièce en parallèle, à une distance donnée.', faire: decaler },
  { nom: 'aligner', libelle: 'Aligner', alias: ['AL', 'ALIGN'], aide: 'Amène un, deux ou trois points d’une pièce sur d’autres.', faire: aligner },
  { nom: 'effacer', libelle: 'Effacer', alias: ['E', 'EF', 'ERASE', 'SUPPRIMER', 'DELETE'], aide: 'Retire les pièces choisies.', faire: effacer },

  { nom: 'ajuster', libelle: 'Ajuster', alias: ['AJ', 'TR', 'TRIM', 'PR', 'PROLONGE', 'EX', 'EXTEND'], aide: 'Coupe ou prolonge des barres jusqu’à une face.', faire: ajuster },
  { nom: 'raccorder', libelle: 'Raccorder', alias: ['RA', 'RAC', 'F', 'FILLET', 'ONGLET', 'CHA'], aide: 'Joint deux barres par leurs bouts, d’onglet ou d’équerre.', faire: raccorder },
  { nom: 'couper', libelle: 'Couper', alias: ['CU', 'BR', 'COUPURE', 'BREAK', 'SCINDER', 'SPLIT'], aide: 'Coupe une barre en deux, ou en retire un tronçon.', faire: couper },
  { nom: 'joindre', libelle: 'Joindre', alias: ['J', 'JOIN'], aide: 'Refait une seule barre de tronçons alignés.', faire: joindre },
  { nom: 'longueur', libelle: 'Longueur', alias: ['LO', 'LEN', 'MODIFLONG', 'LENGTHEN'], aide: 'Donne à une barre une longueur exacte, ou l’allonge de tant.', faire: longueur },
  { nom: 'percer', libelle: 'Percer', alias: ['PER', 'TROU', 'HOLE', 'C', 'CERCLE'], aide: 'Perce tout ce qui est serré sous le pointeur ; un boulon s’y met.', faire: percer },
  { nom: 'gruger', libelle: 'Gruger', alias: ['GR', 'GRUGEAGE', 'COPE', 'NOTCH'], aide: 'Retire une semelle au bout d’une barre.', faire: gruger },

  { nom: 'changer', libelle: 'Changer', alias: ['CH', 'MO', 'PROP', 'PROPRIETES', 'CHANGE'], aide: 'Change profil, nuance, épaisseur, perçage ou gorge de la sélection.', faire: changer },
  { nom: 'copierprop', libelle: 'Copier les propriétés', alias: ['CPROP', 'MA', 'COPIERPROP', 'MATCHPROP'], aide: 'Donne à d’autres pièces le profil et la nuance de la première.', faire: copierLesProprietes },
  { nom: 'semblables', libelle: 'Semblables', alias: ['SEM', 'SELECTSIMILAR'], aide: 'Choisit toutes les pièces du même genre.', faire: semblables },
  { nom: 'chercher', libelle: 'Chercher', alias: ['RECH', 'FIND', 'QSELECT', 'SELECTRAP'], aide: 'Choisit les pièces d’un repère ou d’un profil.', faire: chercher },
  { nom: 'mesurer', libelle: 'Distance', alias: ['DI', 'DIST', 'DISTANCE', 'MESURER'], aide: 'Mesure entre deux points, axe par axe.', faire: mesurer },
  { nom: 'isoler', libelle: 'Isoler', alias: ['ISO', 'ISOLER', 'ISOLATE'], aide: 'Ne montre que la sélection.', faire: isoler },
  { nom: 'masquer', libelle: 'Masquer', alias: ['MAS', 'HIDE'], aide: 'Cache la sélection.', faire: masquer },
  { nom: 'afficher', libelle: 'Tout afficher', alias: ['AFF', 'SHOW', 'UNISOLATE'], aide: 'Remontre ce qui est isolé ou masqué.', faire: afficher },
  { nom: 'zoom', libelle: 'Zoom', alias: ['Z', 'ZOOM'], aide: 'Cadre la sélection, ou tout le bâtiment.', faire: zoom },
  { nom: 'plan', libelle: 'Plan de travail', alias: ['SCU', 'UCS', 'PT'], aide: 'Choisit le plan où tombe un point cliqué dans le vide.', faire: planDeTravail },
  { nom: 'rendre', libelle: 'Rendre au générateur', alias: ['RG', 'RENDRE'], aide: 'Défait les retouches des pièces choisies.', faire: rendre },

  { nom: 'tout', libelle: 'Tout choisir', alias: ['TOUT', 'ALL', 'SELTOUT'], aide: 'Choisit toutes les pièces.', faire: tout, discrete: true },
  { nom: 'precedente', libelle: 'Sélection d’avant', alias: ['P', 'PRECEDENT', 'PREVIOUS'], aide: 'Reprend la sélection d’avant.', faire: precedente, discrete: true },
  { nom: 'coller', libelle: 'Coller', alias: ['COLLER', 'PASTECLIP'], aide: 'Pose une copie de ce que Ctrl+C a retenu.', faire: coller, discrete: true },
  { nom: 'annuler', libelle: 'Annuler', alias: ['U', 'ANNULER', 'UNDO'], aide: 'Revient en arrière d’une modification.', faire: annuler, discrete: true },
  { nom: 'retablir', libelle: 'Rétablir', alias: ['RET', 'RETABLIR', 'REDO'], aide: 'Refait ce qui vient d’être annulé.', faire: retablir, discrete: true },
  { nom: 'echelle', libelle: 'Échelle', alias: ['EC', 'SC', 'ECHELLE', 'SCALE'], aide: 'Un profil du commerce ne se met pas à l’échelle.', faire: echelle, discrete: true },
];

export const REPERTOIRE = new Repertoire(COMMANDES);

export type { Apercu, BarreDApercu, Commande, Demande, Faire, Option, Poste, Reglages, Reponse } from './conversation';
