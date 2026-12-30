/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

const SOURCES = import.meta.glob<string>(['../../**/*.{ts,tsx}', '!../../**/__tests__/**'], { query: '?raw', import: 'default', eager: true });

/** Le texte sans ses commentaires : seul compte ce que l'écran affiche. */
const sansCommentaires = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('renvois d’un écran à l’autre', () => {
  it('ne nomment aucun onglet que la barre ne montre plus', () => {
    // ⚠ Les quatre étapes ont remplacé les onglets, et l'assistant envoyait encore à « l'onglet Vérifications ».
    expect(Object.keys(SOURCES).length).toBeGreaterThan(200);
    const fautifs = Object.entries(SOURCES).flatMap(([f, s]) => [...sansCommentaires(s).matchAll(/onglets? «? ?(Projet|Vérifications?|Nomenclatures?|Vue 3D|Plans|Édition)/g)].map((m) => `${f} : ${m[0]}`));
    expect(fautifs).toEqual([]);
  });
});
