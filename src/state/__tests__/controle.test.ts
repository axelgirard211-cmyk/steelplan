import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import type { Ouverture } from '../../core/model/ouvertures';
import { rubriqueDe, type Issue } from '../../core/model/validate';
import { useProjectStore } from '../store';

/**
 * CONTRÔLE DU MODÈLE — il voit aussi ce que le bâtiment n'a pas pu recevoir.
 *
 * ⚠ Un portail que le poteau d'un entraxe changé vient couper sortait du bâtiment
 * sans que le contrôle en dise rien : « Aucune anomalie détectée », étape cochée.
 */

const portail: Ouverture = { id: 'OU1', face: 'long-pan-gauche', type: 'portail', position: 1000, largeur: 4000, hauteur: 4500, allege: 0 };
const store = () => useProjectStore.getState();
const surOuvertures = (): Issue[] => store().issues.filter((i) => rubriqueDe(i.path) === 'Ouvertures');

beforeEach(() => {
  store().loadProject({ ...DEFAULT_PROJECT, ouvertures: { ...DEFAULT_PROJECT.ouvertures, enabled: true, items: [portail] } });
});

describe('contrôle du modèle — ouvertures', () => {
  it('ne dit rien d’une ouverture posée', () => {
    expect(surOuvertures()).toEqual([]);
  });

  it('signale celle qu’un changement de trame fait sortir du bâtiment, avec sa raison', () => {
    store().edit('Entraxe', (d) => void (d.grid.baySpacing = 4000));
    const [i, ...autres] = surOuvertures();
    expect(autres).toEqual([]);
    expect(i?.level).toBe('avertissement');
    expect(i?.message).toMatch(/^Ouverture OU1 ni percée ni dessinée — rencontre le poteau de la file 2 à 4,00 m/);
  });

  it('suit l’annulation et le rétablissement', () => {
    store().edit('Entraxe', (d) => void (d.grid.baySpacing = 4000));
    store().undo();
    expect(surOuvertures()).toEqual([]);
    store().redo();
    expect(surOuvertures()).toHaveLength(1);
  });

  it('le dit dès l’ouverture d’un fichier', () => {
    store().loadProject({ ...store().project, grid: { ...DEFAULT_PROJECT.grid, baySpacing: 4000 } });
    expect(surOuvertures()).toHaveLength(1);
  });

  it('attend une trame juste pour juger les ouvertures', () => {
    store().edit('Entraxe', (d) => void (d.grid.baySpacing = 0));
    expect(store().issues.filter((i) => i.level === 'erreur').map((i) => i.path)).toEqual(['grid.baySpacing']);
    expect(surOuvertures()).toEqual([]);
  });
});
