import type { Rangee } from '../dao/BarreDOutils';
import type { Amorces } from '../dao/LigneDeCommande';
import type { Choix } from '../dao/MenuDuClicDroit';

/** Où l'écran d'édition 3D range ses commandes : la barre d'outils, et le menu du clic droit. */
export const RANGEES: readonly Rangee[] = [
  { titre: 'Dessiner', noms: ['barre', 'tole', 'rectangle', 'platine', 'raidisseur', 'souder', 'ouverture'] },
  { titre: 'Modifier', noms: ['deplacer', 'copier', 'rotation', 'miroir', 'etirer', 'reseau', 'decaler', 'aligner', 'effacer'] },
  { titre: 'Façonner', noms: ['ajuster', 'raccorder', 'couper', 'joindre', 'longueur', 'percer', 'gruger'] },
  { titre: 'Propriétés', noms: ['changer', 'copierprop', 'rendre'] },
  { titre: 'Trouver et mesurer', noms: ['semblables', 'chercher', 'mesurer'] },
  { titre: 'Voir', noms: ['isoler', 'masquer', 'afficher', 'zoom', 'plan'] },
  { titre: 'Historique', noms: ['annuler', 'retablir'] },
];

export const MENU: Choix = {
  surLaSelection: [
    ['deplacer', 'copier', 'rotation', 'miroir', 'etirer', 'ajuster'],
    ['semblables', 'isoler', 'masquer', 'zoom'],
    ['rendre', 'effacer'],
  ],
  dansLeVide: [
    ['barre', 'tole', 'percer'],
    ['coller', 'tout', 'precedente'],
    ['afficher', 'zoom', 'annuler', 'retablir'],
  ],
};

export const AMORCES: Amorces = {
  champ: 'Tapez une commande, ou cliquez une pièce',
  journal: 'D déplace, CO copie, B trace une barre, U annule. Tapez ? pour toutes les commandes ; le clic droit ouvre le menu.',
  auDoigt: 'Touchez une pièce, puis un outil.',
};
