import { beforeEach, describe, expect, it } from 'vitest';
import { demanderReprise, lireReprise, quitter } from '../reprise';

class Memoire {
  private readonly m = new Map<string, string>();
  getItem = (k: string): string | null => this.m.get(k) ?? null;
  setItem = (k: string, v: string): void => void this.m.set(k, v);
  removeItem = (k: string): void => void this.m.delete(k);
}

let store: Storage;
beforeEach(() => {
  store = new Memoire() as unknown as Storage;
});

describe('quitter la page', () => {
  it('demande confirmation tant que le travail n’est pas dans un fichier', () => {
    expect(quitter({ modifie: true, garde: true, onglet: 'plans' }, store)).toBe('confirmer');
    expect(quitter({ modifie: false, garde: true, onglet: 'plans' }, store)).toBe('partir');
    expect(lireReprise(store)).toBeNull();
  });

  it('pour une mise à jour, part sans question et reprend au même onglet', () => {
    demanderReprise();
    expect(quitter({ modifie: true, garde: true, onglet: 'plans' }, store)).toBe('partir');
    expect(lireReprise(store)).toBe('plans');
  });

  it('la reprise ne vaut qu’une fois : rouvrir plus tard repose la question', () => {
    demanderReprise();
    quitter({ modifie: true, garde: true, onglet: 'plans' }, store);
    lireReprise(store);
    expect(lireReprise(store)).toBeNull();
  });

  it('si la sauvegarde a échoué, la mise à jour ne passe pas outre', () => {
    demanderReprise();
    expect(quitter({ modifie: true, garde: false, onglet: 'plans' }, store)).toBe('confirmer');
    expect(lireReprise(store)).toBeNull();
  });

  it('une mise à jour refusée ne rend pas muette la fermeture suivante', () => {
    demanderReprise();
    quitter({ modifie: true, garde: false, onglet: 'plans' }, store);
    expect(quitter({ modifie: true, garde: true, onglet: 'plans' }, store)).toBe('confirmer');
  });
});

describe('au retour', () => {
  it('un onglet que cette version ne connaît plus ramène à la saisie', () => {
    store.setItem('steelplan.reprise', 'onglet-disparu');
    expect(lireReprise(store)).toBe('projet');
  });

  it('sans stockage, rien à reprendre et aucune panne', () => {
    expect(lireReprise(null)).toBeNull();
    demanderReprise();
    expect(quitter({ modifie: true, garde: true, onglet: 'plans' }, null)).toBe('confirmer');
  });
});
