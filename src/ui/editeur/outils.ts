import type { Rangee } from '../dao/BarreDOutils';
import type { Amorces } from '../dao/LigneDeCommande';
import type { Choix } from '../dao/MenuDuClicDroit';

/** Où l'éditeur de planches range ses commandes : la barre d'outils, et le menu du clic droit. */
export const RANGEES: readonly Rangee[] = [
  { titre: 'Dessiner', noms: ['ligne', 'polyligne', 'rectangle', 'polygone', 'cercle', 'arc', 'texte', 'repere', 'hachurer'] },
  { titre: 'Coter', noms: ['cote', 'cotedroite', 'cotecontinue', 'coterayon', 'cotediametre', 'coteangle'] },
  { titre: 'Modifier', noms: ['deplacer', 'copier', 'rotation', 'miroir', 'etirer', 'echelle', 'reseau', 'decaler', 'aligner', 'effacer'] },
  { titre: 'Façonner', noms: ['ajuster2d', 'prolonger', 'raccorder2d', 'chanfreiner', 'couper2d', 'joindre2d', 'decomposer', 'editer'] },
  { titre: 'Propriétés', noms: ['copierprop', 'rendre'] },
  { titre: 'Trouver et mesurer', noms: ['semblables', 'chercher', 'mesurer', 'aire'] },
  { titre: 'Voir', noms: ['zoom'] },
  { titre: 'Historique', noms: ['annuler', 'retablir'] },
];

export const MENU: Choix = {
  surLaSelection: [
    ['deplacer', 'copier', 'rotation', 'miroir', 'etirer', 'echelle'],
    ['editer', 'copierprop', 'semblables', 'zoom'],
    ['retenir', 'rendre', 'effacer'],
  ],
  dansLeVide: [
    ['ligne', 'texte', 'cote'],
    ['coller', 'tout', 'precedente'],
    ['zoom', 'annuler', 'retablir'],
  ],
};

export const AMORCES: Amorces = {
  champ: 'Tapez une commande, ou cliquez un objet',
  journal: 'L trace une ligne, COT cote, D déplace, CO copie, U annule. Tapez ? pour toutes les commandes ; le clic droit ouvre le menu.',
  auDoigt: 'Touchez un objet, puis un outil.',
};
