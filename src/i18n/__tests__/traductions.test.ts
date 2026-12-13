import fr from '../fr.json';
import en from '../en.json';
import { traduire, LANGUES, type Cle } from '../index';
import { RACCOURCIS } from '../../ui/raccourcis';

const parametres = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();

describe('fichiers de traduction', () => {
  const traductions: Record<string, Record<string, string>> = { en };

  for (const [code, dico] of Object.entries(traductions)) {
    it(`${code}.json reprend exactement les clés de fr.json`, () => {
      expect(Object.keys(dico).sort()).toEqual(Object.keys(fr).sort());
    });

    it(`${code}.json garde les mêmes paramètres que fr.json`, () => {
      for (const [cle, texte] of Object.entries(fr)) {
        expect({ cle, p: parametres(dico[cle] ?? '') }).toEqual({ cle, p: parametres(texte) });
      }
    });

    it(`${code}.json ne laisse aucun texte vide`, () => {
      for (const [cle, texte] of Object.entries(dico)) expect({ cle, vide: texte.trim() === '' }).toEqual({ cle, vide: false });
    });
  }

  it('chaque langue proposée a son dictionnaire', () => {
    for (const { code } of LANGUES) expect(traduire(code, 'langue.libelle')).not.toBe('langue.libelle');
  });

  it('chaque raccourci a son libellé traduit', () => {
    for (const r of RACCOURCIS) {
      const cle = `raccourci.${r.id}` as Cle;
      expect(cle in fr).toBe(true);
      // La référence française reste celle de la déclaration des raccourcis.
      expect(traduire('fr', cle)).toBe(r.libelle);
      expect(`aide.groupe.${r.groupe}` in fr).toBe(true);
    }
  });
});

describe('traduire', () => {
  it('remplace les paramètres', () => {
    expect(traduire('fr', 'fichier.projetOuvert', { nom: 'Hangar' })).toBe('Projet « Hangar » ouvert.');
    expect(traduire('en', 'fichier.projetOuvert', { nom: 'Hangar' })).toBe('Project “Hangar” opened.');
  });

  it('laisse visible un paramètre non fourni plutôt que de l’effacer', () => {
    expect(traduire('fr', 'fichier.depuis.minutes')).toBe('il y a {n} min');
  });
});
