import { Repertoire, type CommandeNommee } from '../../dao/repertoire';
import type { Faire } from './conversation';
import { cote, coteContinue, coteDAngle, coteDeDiametre, coteDeRayon, coteDroite } from './coter';
import { ajuster, chanfreiner, couper, decomposer, joindre, modifierLeTexte, prolonger, raccorder } from './faconner';
import { aligner, copier, decaler, deplacer, echelle, etirer, miroir, reseau, rotation } from './mouvoir';
import { aire, annuler, chercher, coller, copierLesProprietes, effacer, mesurer, precedente, rendre, retablir, retenir, semblables, tout, zoom } from './organiser';
import { arc, cercle, ecrireUnTexte, hachurer, ligne, polygone, polyligne, rectangle, repere } from './tracer';

/** LES COMMANDES DES PLANCHES. */
export interface Commande2d extends CommandeNommee {
  readonly faire: Faire;
}

export const COMMANDES: readonly Commande2d[] = [
  { nom: 'ligne', libelle: 'Ligne', alias: ['L', 'LI', 'LINE'], aide: 'Trace des segments bout à bout, chacun modifiable seul.', faire: ligne },
  { nom: 'polyligne', libelle: 'Polyligne', alias: ['PL', 'PO', 'POLYLIGN', 'PLINE', 'CONTOUR'], aide: 'Trace un contour d’un seul tenant, ouvert ou fermé.', faire: polyligne },
  { nom: 'rectangle', libelle: 'Rectangle', alias: ['REC', 'RECTANG'], aide: 'Par deux coins, par son centre, ou « largeur,hauteur ».', faire: rectangle },
  { nom: 'polygone', libelle: 'Polygone', alias: ['PG', 'POLYGON', 'POLYGONE'], aide: 'Un polygone régulier, par son centre et un sommet ou un côté.', faire: polygone },
  { nom: 'cercle', libelle: 'Cercle', alias: ['C', 'CIRCLE'], aide: 'Par son centre et son rayon, un diamètre, ou trois points.', faire: cercle },
  { nom: 'arc', libelle: 'Arc', alias: ['A', 'ARC'], aide: 'Par trois points, ou par son centre.', faire: arc },
  { nom: 'texte', libelle: 'Texte', alias: ['T', 'TX', 'DT', 'TEXT', 'MTEXT'], aide: 'Écrit une ou plusieurs lignes.', faire: ecrireUnTexte },
  { nom: 'repere', libelle: 'Repère', alias: ['LR', 'LE', 'LIGNEREP', 'LEADER', 'FLECHE'], aide: 'Une flèche, une ligne, et ce qu’elle désigne.', faire: repere },
  { nom: 'hachurer', libelle: 'Hachurer', alias: ['H', 'HA', 'HATCH', 'HACHURES'], aide: 'Hachure ce qu’enferment les traits choisis, trous exclus.', faire: hachurer },

  { nom: 'cote', libelle: 'Cote', alias: ['COT', 'DAL', 'COTALI', 'DIMALIGNED', 'DIM'], aide: 'Cote entre deux points, ou la longueur d’un trait.', faire: cote },
  { nom: 'cotedroite', libelle: 'Cote droite', alias: ['DLI', 'COTLIN', 'DIMLINEAR'], aide: 'Cote horizontale ou verticale, selon l’endroit où on la pose.', faire: coteDroite },
  { nom: 'cotecontinue', libelle: 'Cote continue', alias: ['CCO', 'DCO', 'COTCONT', 'DIMCONTINUE'], aide: 'Enchaîne des cotes sur la même ligne.', faire: coteContinue },
  { nom: 'coterayon', libelle: 'Cote de rayon', alias: ['CRA', 'DRA', 'COTRAYON', 'DIMRADIUS'], aide: 'Le rayon d’un cercle ou d’un arc.', faire: coteDeRayon },
  { nom: 'cotediametre', libelle: 'Cote de diamètre', alias: ['CDI', 'DDI', 'COTDIA', 'DIMDIAMETER'], aide: 'Le diamètre d’un trou.', faire: coteDeDiametre },
  { nom: 'coteangle', libelle: 'Cote d’angle', alias: ['CAN', 'DAN', 'COTANG', 'DIMANGULAR'], aide: 'L’angle de deux traits.', faire: coteDAngle },

  { nom: 'deplacer', libelle: 'Déplacer', alias: ['D', 'M', 'DEP', 'MOVE'], aide: 'Déplace les objets choisis.', faire: deplacer },
  { nom: 'copier', libelle: 'Copier', alias: ['CO', 'CP', 'COPIE', 'COPY'], aide: 'Copie les objets choisis, autant de fois que l’on clique.', faire: copier },
  { nom: 'rotation', libelle: 'Rotation', alias: ['RO', 'ROT', 'TOURNER', 'ROTATE'], aide: 'Tourne autour d’un point, d’un angle tapé ou montré.', faire: rotation },
  { nom: 'miroir', libelle: 'Miroir', alias: ['MI', 'MIR', 'SYMETRIE', 'MIRROR'], aide: 'Retourne les objets de l’autre côté d’un axe.', faire: miroir },
  { nom: 'etirer', libelle: 'Étirer', alias: ['ET', 'S', 'STRETCH'], aide: 'Tire les sommets pris dans une fenêtre ; les autres restent.', faire: etirer },
  { nom: 'echelle', libelle: 'Échelle', alias: ['EC', 'SC', 'SCALE'], aide: 'Agrandit ou réduit, d’un facteur ou jusqu’à une longueur.', faire: echelle },
  { nom: 'reseau', libelle: 'Réseau', alias: ['RE', 'AR', 'ARRAY'], aide: 'Répète les objets en ligne, en rangées ou autour d’un point.', faire: reseau },
  { nom: 'decaler', libelle: 'Décaler', alias: ['DEC', 'O', 'OFFSET', 'PARALLELE'], aide: 'Copie un trait en parallèle, à une distance donnée.', faire: decaler },
  { nom: 'aligner', libelle: 'Aligner', alias: ['AL', 'ALIGN'], aide: 'Amène un ou deux points d’un objet sur d’autres.', faire: aligner },
  { nom: 'effacer', libelle: 'Effacer', alias: ['E', 'EF', 'ERASE', 'SUPPRIMER', 'DELETE'], aide: 'Retire les objets choisis de la planche.', faire: effacer },

  { nom: 'ajuster2d', libelle: 'Ajuster', alias: ['AJ', 'TR', 'TRIM'], aide: 'Retire le morceau de trait cliqué, entre ceux qui le croisent.', faire: ajuster },
  { nom: 'prolonger', libelle: 'Prolonger', alias: ['PR', 'EX', 'EXTEND'], aide: 'Allonge un trait jusqu’au premier qu’il rencontre.', faire: prolonger },
  { nom: 'raccorder2d', libelle: 'Raccorder', alias: ['RA', 'RAC', 'F', 'FILLET', 'CONGE'], aide: 'Arrondit un angle ; au rayon 0, le rend vif.', faire: raccorder },
  { nom: 'chanfreiner', libelle: 'Chanfreiner', alias: ['CHA', 'CHANFREIN', 'CHAMFER'], aide: 'Abat un angle de deux distances.', faire: chanfreiner },
  { nom: 'couper2d', libelle: 'Couper', alias: ['CU', 'BR', 'COUPURE', 'BREAK'], aide: 'Coupe un trait en un point, ou en retire un morceau.', faire: couper },
  { nom: 'joindre2d', libelle: 'Joindre', alias: ['J', 'JOIN'], aide: 'Fait un seul contour de traits qui se touchent.', faire: joindre },
  { nom: 'decomposer', libelle: 'Décomposer', alias: ['X', 'DECOMPOS', 'EXPLODE'], aide: 'Défait un contour, une cote ou des hachures en traits simples.', faire: decomposer },
  { nom: 'editer', libelle: 'Corriger un texte', alias: ['ED', 'DDEDIT', 'EDTEXTE', 'TEXTEDIT'], aide: 'Récrit un texte, un repère ou le chiffre d’une cote.', faire: modifierLeTexte },

  { nom: 'copierprop', libelle: 'Copier les propriétés', alias: ['CPROP', 'MA', 'COPIERPROP', 'MATCHPROP'], aide: 'Donne à d’autres objets le calque et la taille du premier.', faire: copierLesProprietes },
  { nom: 'rendre', libelle: 'Remettre d’origine', alias: ['RG', 'RENDRE', 'REMETTRE'], aide: 'Défait les retouches des objets choisis.', faire: rendre },
  { nom: 'semblables', libelle: 'Semblables', alias: ['SEM', 'SELECTSIMILAR'], aide: 'Choisit tous les objets du même genre.', faire: semblables },
  { nom: 'chercher', libelle: 'Chercher', alias: ['RECH', 'FIND', 'QSELECT'], aide: 'Trouve un repère ou un mot sur la planche.', faire: chercher },
  { nom: 'mesurer', libelle: 'Distance', alias: ['DI', 'DIST', 'DISTANCE', 'MESURER'], aide: 'Mesure entre deux points, à l’échelle de la vue où ils sont.', faire: mesurer },
  { nom: 'aire', libelle: 'Aire', alias: ['AA', 'AREA', 'SURFACE', 'PERIMETRE'], aide: 'Aire et périmètre d’un contour, trous déduits.', faire: aire },
  { nom: 'zoom', libelle: 'Zoom', alias: ['Z', 'ZOOM'], aide: 'Cadre une fenêtre, la sélection, ou toute la feuille.', faire: zoom },

  { nom: 'tout', libelle: 'Tout choisir', alias: ['TOUT', 'ALL', 'SELTOUT'], aide: 'Choisit tout le dessin, sans le cadre ni le cartouche de la feuille.', faire: tout, discrete: true },
  { nom: 'precedente', libelle: 'Sélection d’avant', alias: ['P', 'PRECEDENT', 'PREVIOUS'], aide: 'Reprend la sélection d’avant.', faire: precedente, discrete: true },
  { nom: 'retenir', libelle: 'Copier au presse-papiers', alias: ['COPIERPRESS', 'COPYCLIP'], aide: 'Retient les objets choisis, pour les coller ici ou sur une autre planche.', faire: retenir, discrete: true },
  { nom: 'coller', libelle: 'Coller', alias: ['COLLER', 'COLLERPRESS', 'PASTECLIP'], aide: 'Pose une copie de ce que Ctrl+C a retenu, même d’une autre planche.', faire: coller, discrete: true },
  { nom: 'annuler', libelle: 'Annuler', alias: ['U', 'ANNULER', 'UNDO'], aide: 'Revient en arrière d’une modification.', faire: annuler, discrete: true },
  { nom: 'retablir', libelle: 'Rétablir', alias: ['RET', 'RETABLIR', 'REDO'], aide: 'Refait ce qui vient d’être annulé.', faire: retablir, discrete: true },
];

export const REPERTOIRE = new Repertoire(COMMANDES);

export type { Apercu, Changement, Commande, Demande, Ecrit, Faire, Maniere, Papiers, Poste, Reglages, Reponse, Visee2d } from './conversation';
