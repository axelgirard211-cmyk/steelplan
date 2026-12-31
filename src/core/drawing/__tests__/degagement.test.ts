import { describe, expect, it } from 'vitest';
import { aPeindre } from '../degagement';
import { DrawScene, pt, type DrawEntity } from '../scene';
import { coinsDe } from './textesSuperposes';

/**
 * TEXTES DÉGAGÉS — un trait s'interrompt au passage d'un nombre.
 *
 * ⚠ « 36000 » se lisait coupé en deux par l'axe de la file 4, « 84,3° » à
 * travers la semelle, « GC3 » sous le trait de la bulle voisine : près de deux
 * cents textes barrés dans le dossier d'un hangar.
 */

const natures = (l: readonly DrawEntity[]): string[] => l.map((e) => (e.kind === 'remplissage' && e.gris === 1 ? 'fond' : e.kind === 'texte' ? e.texte : e.kind));

describe('un texte traversé par un trait', () => {
  it('reçoit un fond de papier, et se peint en dernier', () => {
    const s = new DrawScene().texte(pt(10, 10), '36000').ligne(pt(12, 0), pt(12, 40), 'axe');
    expect(natures(aPeindre(s.entities))).toEqual(['ligne', 'fond', '36000']);
  });

  it('le reçoit aussi tourné, ou sur un cercle, un arc, une hachure', () => {
    const cas: [string, DrawScene][] = [
      ['tourné', new DrawScene().ligne(pt(0, 14), pt(20, 14)).texte(pt(10, 10), '36000', { rotation: 90 })],
      ['cercle', new DrawScene().cercle(pt(10, 10), 3).texte(pt(10, 10), 'GC34', { ancrage: 'centre', ligneDeBase: 'milieu' })],
      ['arc', new DrawScene().arc(pt(0, 0), 14, 0, Math.PI / 2).texte(pt(9, 9), '84,3°')],
      ['hachure', new DrawScene().hachure([pt(0, 0), pt(40, 0), pt(40, 40), pt(0, 40)], [], 30, 45).texte(pt(10, 10), 'béton')],
      ['tracé fermé', new DrawScene().rectangle(pt(0, 0), pt(12, 40)).texte(pt(10, 10), '36000')],
    ];
    for (const [nom, s] of cas) expect(natures(aPeindre(s.entities)), nom).toContain('fond');
  });

  it('a un fond qui déborde ses lettres, sans atteindre sa ligne de cote', () => {
    const s = new DrawScene().ligne(pt(12, 0), pt(12, 40)).texte(pt(10, 10), '36000');
    const fond = aPeindre(s.entities)[1] as Extract<DrawEntity, { kind: 'remplissage' }>;
    const lettres = coinsDe(s.entities[1] as Extract<DrawEntity, { kind: 'texte' }>);
    const [x, y] = [fond.contour.map((q) => q.x), fond.contour.map((q) => q.y)];
    expect(Math.min(...x)).toBeLessThan(Math.min(...lettres.map((q) => q.x)));
    expect(Math.max(...x)).toBeGreaterThan(Math.max(...lettres.map((q) => q.x)));
    expect(Math.max(...y)).toBeGreaterThan(Math.max(...lettres.map((q) => q.y)));
    // Le nombre se pose à 1 mm de sa ligne de cote : elle doit rester entière.
    expect(Math.min(...y)).toBeGreaterThan(9.2);
    expect(Math.min(...y)).toBeLessThan(10);
  });

  it('ne se fait pas effacer par le fond d’un voisin', () => {
    const s = new DrawScene().ligne(pt(0, 11), pt(40, 11)).texte(pt(10, 10), '12').texte(pt(12, 10), '34');
    expect(natures(aPeindre(s.entities))).toEqual(['ligne', 'fond', 'fond', '12', '34']);
  });
});

describe('un texte que rien ne traverse', () => {
  it('laisse la planche telle quelle', () => {
    const s = new DrawScene().ligne(pt(0, 0), pt(40, 0)).texte(pt(10, 1), '6000').ligne(pt(0, 20), pt(40, 20));
    expect(aPeindre(s.entities)).toBe(s.entities);
  });

  it('peut frôler un trait, ou se poser sur un gris clair', () => {
    const s = new DrawScene().ligne(pt(0, 10), pt(40, 10)).remplissage([pt(0, 0), pt(40, 0), pt(40, 40), pt(0, 40)], [], 0.85).texte(pt(10, 10), '6000');
    expect(natures(aPeindre(s.entities))).not.toContain('fond');
  });

  it('n’en reçoit pas deux quand la planche a déjà masqué le trait', () => {
    const s = new DrawScene().ligne(pt(0, 11), pt(40, 11)).remplissage([pt(8, 8), pt(30, 8), pt(30, 14), pt(8, 14)], [], 1, 'texte').texte(pt(10, 10), 'PO1A');
    expect(aPeindre(s.entities)).toBe(s.entities);
    // Tracé après le masque, le trait barre de nouveau le repère.
    s.ligne(pt(12, 0), pt(12, 40));
    expect(natures(aPeindre(s.entities))).toEqual(['ligne', 'fond', 'ligne', 'fond', 'PO1A']);
  });

  it('garde les filets du cartouche', () => {
    const s = new DrawScene().ligne(pt(12, 0), pt(12, 40), 'cartouche').ligne(pt(0, 11), pt(40, 11), 'cadre').texte(pt(10, 10), 'INDICE', { layer: 'cartouche' });
    expect(aPeindre(s.entities)).toBe(s.entities);
  });
});

describe('une bulle de repère', () => {
  const bulle = (s: DrawScene, x: number, repere: string): DrawScene =>
    s.cercle(pt(x, 10), 4, 'reperage').texte(pt(x, 10), repere, { ancrage: 'centre', ligneDeBase: 'milieu', layer: 'reperage' });

  it('cache tout ce qui passe derrière elle, tracé avant ou après', () => {
    const s = bulle(new DrawScene().ligne(pt(0, 10), pt(40, 10), 'axe'), 10, 'GC3').ligne(pt(8, 0), pt(8, 40));
    const peint = aPeindre(s.entities);
    // Les deux traits, le disque de papier, le cercle, puis le repère.
    expect(natures(peint)).toEqual(['ligne', 'ligne', 'fond', 'cercle', 'GC3']);
    const disque = peint[2] as Extract<DrawEntity, { kind: 'remplissage' }>;
    for (const q of disque.contour) expect(Math.hypot(q.x - 10, q.y - 10)).toBeCloseTo(4, 6);
  });

  it('garde son trait de rappel, qui s’arrête à son bord', () => {
    const s = bulle(new DrawScene(), 10, 'GC3').ligne(pt(10, 14), pt(10, 40), 'reperage');
    expect(aPeindre(s.entities)).toBe(s.entities);
  });

  it('n’est ni un trou de boulon, ni un cercle sans repère', () => {
    const trou = new DrawScene().ligne(pt(0, 10), pt(40, 10), 'axe').cercle(pt(10, 10), 4, 'contour');
    expect(aPeindre(trou.entities)).toBe(trou.entities);
    const cercle = new DrawScene().ligne(pt(0, 10), pt(40, 10), 'axe').cercle(pt(10, 10), 4, 'reperage');
    expect(aPeindre(cercle.entities)).toBe(cercle.entities);
  });
});
