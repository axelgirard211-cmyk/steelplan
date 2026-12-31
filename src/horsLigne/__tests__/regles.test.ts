import { describe, expect, it } from 'vitest';
import { aOublier, fichierDemande, immuable, nomDuCache } from '../regles';

const PORTEE = 'https://exemple.fr/outils/steelplan/';
const FICHIERS = new Set(['index.html', 'assets/index-75U5Lw09.js', 'icones/icone-192.png']);

const demander = (chemin: string, plus: { navigation?: boolean; methode?: string } = {}): string | null =>
  fichierDemande({ methode: 'GET', navigation: false, ...plus, url: new URL(chemin, PORTEE).href }, PORTEE, FICHIERS);

describe('ce qui se sert depuis le poste', () => {
  it('l’adresse du dossier ouvre la page gardée, avec ou sans paramètres', () => {
    expect(demander('', { navigation: true })).toBe('index.html');
    expect(demander('index.html', { navigation: true })).toBe('index.html');
    expect(demander('?origine=bureau', { navigation: true })).toBe('index.html');
  });

  it('une autre page du même dossier reste au réseau', () => {
    expect(demander('notice.html', { navigation: true })).toBeNull();
  });

  it('les fichiers de la version se servent, les autres non', () => {
    expect(demander('icones/icone-192.png')).toBe('icones/icone-192.png');
    expect(demander('icones/inconnue.png')).toBeNull();
  });

  it('un module de la version d’avant se cherche aussi : une page encore ouverte peut le demander', () => {
    expect(demander('assets/PlansPanel-DCLxQG-o.js')).toBe('assets/PlansPanel-DCLxQG-o.js');
  });

  it('rien d’un autre site, d’un autre dossier, ni d’un envoi', () => {
    expect(demander('https://ailleurs.fr/outils/steelplan/index.html')).toBeNull();
    expect(demander('../autre/index.html', { navigation: true })).toBeNull();
    expect(demander('icones/icone-192.png', { methode: 'POST' })).toBeNull();
  });
});

describe('les noms qui portent leur empreinte', () => {
  it('se reconnaissent, tirets de l’empreinte compris', () => {
    expect(immuable('assets/index-75U5Lw09.js')).toBe(true);
    expect(immuable('assets/colorMaps-BALey-nP.js')).toBe(true);
  });

  it('ne se confondent pas avec les noms fixes', () => {
    expect(immuable('index.html')).toBe(false);
    expect(immuable('icones/icone-masquable-512.png')).toBe(false);
    expect(immuable('notice/index-75U5Lw09.js')).toBe(false);
  });
});

describe('les versions gardées', () => {
  const v = (n: string): string => nomDuCache(PORTEE, n);

  it('la précédente reste : une page ouverte tourne encore dessus', () => {
    expect(aOublier([v('a'), v('b')], PORTEE, v('b'))).toEqual([]);
    expect(aOublier([v('a'), v('b'), v('c')], PORTEE, v('c'))).toEqual([v('a')]);
  });

  it('celles d’un autre SteelPlan du même site ne sont pas touchées', () => {
    const voisin = nomDuCache('https://exemple.fr/essai/', 'x');
    expect(aOublier([voisin, v('a'), v('b'), v('c')], PORTEE, v('c'))).toEqual([v('a')]);
  });

  it('un dossier dont le nom commence pareil est un autre dossier', () => {
    const voisin = nomDuCache('https://exemple.fr/outils/steelplan/essai/', 'x');
    expect(aOublier([voisin, v('a'), v('b')], PORTEE, v('b'))).toEqual([]);
  });
});
