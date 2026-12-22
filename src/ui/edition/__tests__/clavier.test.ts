import { describe, expect, it } from 'vitest';
import { actionDe, type OuEnEstOn } from '../clavier';

const touche = (key: string, x: Partial<Record<'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...x });
const REPOS: OuEnEstOn = { vide: true, repos: true, libre: false };
const EN_COURS: OuEnEstOn = { vide: true, repos: false, libre: false };

describe('clavier de l’édition 3D', () => {
  it('écrit tout ce qui s’écrit, même un chiffre : il ne change plus d’onglet', () => {
    for (const k of ['d', '3', '@', ',', '?', 'é']) expect(actionDe(touche(k), REPOS)).toEqual({ type: 'ecrire' });
    expect(actionDe(touche('Shift'), REPOS)).toBeNull();
    expect(actionDe(touche('Tab'), REPOS)).toBeNull();
  });

  it('l’espace vaut Entrée, sauf dans un texte', () => {
    expect(actionDe(touche(' '), EN_COURS)).toEqual({ type: 'entree' });
    expect(actionDe(touche(' '), { ...EN_COURS, libre: true })).toEqual({ type: 'ecrire' });
    expect(actionDe(touche('Enter'), { ...EN_COURS, libre: true })).toEqual({ type: 'entree' });
  });

  it('Suppr efface la sélection au repos, et corrige la ligne sinon', () => {
    expect(actionDe(touche('Delete'), REPOS)).toEqual({ type: 'effacer' });
    expect(actionDe(touche('Backspace'), { ...REPOS, vide: false })).toBeNull();
    expect(actionDe(touche('Delete'), EN_COURS)).toBeNull();
  });

  it('Ctrl et Cmd se valent ; copier un texte tapé reste copier du texte', () => {
    expect(actionDe(touche('z', { ctrlKey: true }), REPOS)).toEqual({ type: 'annuler' });
    expect(actionDe(touche('Z', { metaKey: true, shiftKey: true }), REPOS)).toEqual({ type: 'retablir' });
    expect(actionDe(touche('y', { ctrlKey: true }), REPOS)).toEqual({ type: 'retablir' });
    expect(actionDe(touche('c', { metaKey: true }), REPOS)).toEqual({ type: 'copier' });
    expect(actionDe(touche('c', { metaKey: true }), { ...REPOS, vide: false })).toBeNull();
    expect(actionDe(touche('v', { ctrlKey: true }), EN_COURS)).toBeNull();
    // Enregistrer, imprimer, recharger : au navigateur et à l'application.
    for (const k of ['s', 'p', 'r']) expect(actionDe(touche(k, { ctrlKey: true }), REPOS)).toBeNull();
    // AltGr écrit « @ » sur un clavier français : la touche arrive avec Ctrl et Alt.
    expect(actionDe(touche('a', { altKey: true }), REPOS)).toBeNull();
  });

  it('les flèches tiennent un axe tant qu’un point est attendu', () => {
    expect(actionDe(touche('ArrowRight'), EN_COURS)).toEqual({ type: 'axe', axe: 'x' });
    expect(actionDe(touche('ArrowLeft'), EN_COURS)).toEqual({ type: 'axe', axe: 'y' });
    expect(actionDe(touche('ArrowUp'), EN_COURS)).toEqual({ type: 'axe', axe: 'z' });
    expect(actionDe(touche('ArrowUp'), REPOS)).toBeNull();
    expect(actionDe(touche('ArrowLeft'), { ...EN_COURS, vide: false })).toBeNull();
  });
});
