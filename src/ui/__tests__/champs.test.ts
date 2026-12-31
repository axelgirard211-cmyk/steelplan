/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

const SOURCES = import.meta.glob<string>('../**/*.tsx', { query: '?raw', import: 'default', eager: true });

describe('champs numériques', () => {
  it('ont une seule définition, qui attend la fin de la frappe : aucune fiche ne refait la sienne', () => {
    /*
     * ⚠ Ouvertures, barres libres et finition avaient gardé leur propre champ, qui
     * appliquait chaque touche : un portail de « 4000 » passait par 4, 40 et 400, soit
     * trois bâtiments faux et quatre étapes d'annulation pour une seule valeur.
     */
    expect(Object.keys(SOURCES).length).toBeGreaterThan(40);
    const fautives = Object.entries(SOURCES).filter(([fichier, texte]) => !fichier.endsWith('/champs.tsx') && texte.includes('type="number"'));
    expect(fautives.map(([fichier]) => fichier)).toEqual([]);
  });
});
