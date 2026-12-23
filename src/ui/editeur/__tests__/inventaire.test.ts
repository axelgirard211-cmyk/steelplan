import { describe, expect, it } from 'vitest';
import { pt, type DrawEntity } from '../../../core/drawing/scene';
import { inventaire, type Inventaire } from '../inventaire';
import { Planche } from '../planche';
import { cadre, essai, feuille, ligne, mot, rond, type Essai } from './essai';

const faire = (e: Essai): Inventaire => {
  const { sheet, retouches } = e.planche();
  return inventaire(new Planche(sheet, retouches), new Planche(sheet, undefined));
};
/** Ce que l'on en lit : l'état, la nature, le nombre, et ce qui a changé. */
const lire = (e: Essai): string[] => faire(e).articles.map((a) => [a.etat, a.exemple.kind, a.nombre, ...a.changements].join(' '));

const fond = (x0: number, y0: number, x1: number, y1: number): DrawEntity => ({ kind: 'remplissage', contour: [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)], trous: [], gris: 1, layer: 'hachure' });

describe('ce que la main a fait sur une planche', () => {
  it('rien, tant que rien n’est touché', () => {
    const e = essai([ligne(10, 10, 50, 10)]);
    expect(faire(e)).toEqual({ articles: [], sansObjet: 0 });
  });

  it('se range par ce qui est tracé, changé, effacé', () => {
    const e = essai([ligne(10, 10, 50, 10), ligne(10, 20, 50, 20), rond(100, 100, 10), rond(150, 100, 10), mot(200, 200, 'P12')]);
    e.choisir(0, 1);
    e.tape('D', '0,0', '100,0');
    e.choisir(2);
    e.tape('E');
    e.choisir(3);
    e.tape('EDITER', 'P14');
    e.tape('L', '20,20', '60,20', '');
    expect(lire(e).sort()).toEqual(['change ligne 2 place', 'change texte 1 texte', 'efface cercle 1', 'trace ligne 1']);
    const [deplacees] = faire(e).articles.filter((a) => a.changements.includes('place'));
    expect(deplacees?.cles).toHaveLength(2);
    // Remises d'origine, elles sortent de la liste.
    e.s.remettre(deplacees?.origines ?? []);
    expect(lire(e).sort()).toEqual(['change texte 1 texte', 'efface cercle 1', 'trace ligne 1']);
    expect(e.dessin().slice(0, 2)).toEqual([ligne(10, 10, 50, 10), ligne(10, 20, 50, 20)]);
  });

  it('dit en quoi un objet n’est plus le même', () => {
    const e = essai([ligne(10, 10, 50, 10), cadre(100, 100, 140, 120), ligne(200, 10, 200, 90)]);
    // Tirée par un bout, elle change de forme ; coupée, elle fait deux morceaux.
    const poignee = { cle: e.planche().objets[0]?.cle as string };
    e.s.ecrire('Étirer', [{ ...poignee, par: [ligne(10, 10, 80, 10)] }]);
    e.s.ecrire('Calque', [{ cle: e.planche().objets[1]?.cle as string, par: [{ ...cadre(100, 100, 140, 120), layer: 'axe' }] }]);
    e.s.ecrire('Couper', [{ cle: e.planche().objets[2]?.cle as string, par: [ligne(200, 10, 200, 40), ligne(200, 60, 200, 90)] }]);
    expect(lire(e).sort()).toEqual(['change ligne 1 forme', 'change ligne 1 morceaux', 'change polyligne 1 calque']);
    expect(faire(e).articles.find((a) => a.changements.includes('morceaux'))?.cles).toHaveLength(2);
  });

  it('ne compte pas le fond d’un texte, et le remet avec lui', () => {
    const e = essai([ligne(190, 201, 230, 201), fond(199, 199, 207, 203.5), mot(200, 200, 'P12'), fond(99, 99, 107, 103.5), mot(100, 100, 'P13')]);
    expect(e.dessin()).toHaveLength(3);
    e.choisir(1);
    e.tape('E');
    e.choisir(1);
    e.tape('D', '0,0', '100,0');
    expect(lire(e).sort()).toEqual(['change texte 1 place', 'efface texte 1']);
    const { articles } = faire(e);
    expect(articles.map((a) => a.origines.length)).toEqual([2, 2]);
    e.s.remettre(articles.flatMap((a) => a.origines));
    expect(e.planche().retouches).toMatchObject({ ajouts: [], masques: [] });
  });

  it('met à part ce que le modèle a laissé sans support', () => {
    const e = essai([ligne(10, 10, 50, 10), ligne(10, 20, 50, 20), rond(100, 100, 10)]);
    e.choisir(0);
    e.tape('D', '0,0', '100,0');
    e.choisir(1);
    e.tape('E');
    // Le modèle change : les deux lignes ne sont plus où elles étaient.
    e.s.ouvrir(feuille([ligne(10, 11, 50, 11), ligne(10, 21, 50, 21), rond(100, 100, 10)]));
    expect(lire(e)).toEqual(['a-revoir ligne 1']);
    expect(faire(e).sansObjet).toBe(1);
    e.s.verifier();
    expect(lire(e)).toEqual(['trace ligne 1']);
    expect(faire(e).sansObjet).toBe(0);
  });

  it('compte aussi ce qu’un calque masqué cache', () => {
    const e = essai([ligne(10, 10, 50, 10)]);
    e.tape('L', '20,20', '60,20', '');
    e.s.masquer(new Set(['contour']));
    expect(e.dessin()).toHaveLength(0);
    expect(lire(e)).toEqual(['trace ligne 1']);
  });
});
