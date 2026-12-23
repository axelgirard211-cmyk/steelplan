import { describe, expect, it } from 'vitest';
import {
  coinsDuTexte,
  contenuDans,
  distanceA,
  homothetie,
  rotationAutour,
  symetrie,
  toucheLaFenetre,
  transformer,
  translation,
} from '../geometrie2d';
import { largeurTexte } from '../metriques';
import type { EntiteDessin } from '../retouches';
import { pt, type DrawEntity } from '../scene';

const ligne = (x0: number, y0: number, x1: number, y1: number): DrawEntity => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour' });
const proche = (a: number, b: number): void => expect(a).toBeCloseTo(b, 6);

describe('transformations', () => {
  it('déplace, tourne et met à l’échelle', () => {
    const l = transformer(ligne(0, 0, 10, 0), translation(5, 5)) as Extract<DrawEntity, { kind: 'ligne' }>;
    expect(l.a).toEqual(pt(5, 5));
    const r = transformer(ligne(0, 0, 10, 0), rotationAutour(pt(0, 0), Math.PI / 2)) as Extract<DrawEntity, { kind: 'ligne' }>;
    proche(r.b.x, 0);
    proche(r.b.y, 10);
    const c = transformer({ kind: 'cercle', c: pt(10, 0), r: 2, layer: 'contour' }, homothetie(pt(0, 0), 3));
    expect(c).toMatchObject({ c: { x: 30, y: 0 }, r: 6 });
  });

  const texte: Extract<DrawEntity, { kind: 'texte' }> = { kind: 'texte', at: pt(10, 5), texte: 'TR1', hauteur: 2.5, ancrage: 'gauche', ligneDeBase: 'bas', rotation: 0, gras: false, layer: 'texte' };

  it('tourne un texte avec la sélection, et l’agrandit avec elle', () => {
    expect(transformer(texte, rotationAutour(pt(0, 0), Math.PI / 2))).toMatchObject({ rotation: 90 });
    expect(transformer(texte, homothetie(pt(0, 0), 2))).toMatchObject({ hauteur: 5 });
  });

  it('écrit à l’endroit un texte symétrisé, et le tient par l’autre côté', () => {
    // Axe vertical : à droite de son point, il passe à gauche. Axe horizontal : au-dessus, il passe au-dessous.
    expect(transformer(texte, symetrie(pt(0, 0), pt(0, 10)))).toMatchObject({ at: { x: -10, y: 5 }, rotation: 0, ancrage: 'droite', ligneDeBase: 'bas' });
    expect(transformer(texte, symetrie(pt(0, 0), pt(10, 0)))).toMatchObject({ at: { x: 10, y: -5 }, rotation: 0, ancrage: 'gauche', ligneDeBase: 'haut' });
    // Le long d'une barre qui monte à 30°, il suit la barre symétrique, qui descend.
    expect(transformer({ ...texte, rotation: 30 }, symetrie(pt(0, 0), pt(0, 10)))).toMatchObject({ rotation: -30, ancrage: 'droite', ligneDeBase: 'bas' });
    // Écrit de bas en haut, il le reste.
    expect(transformer({ ...texte, rotation: 90 }, symetrie(pt(0, 0), pt(0, 10)))).toMatchObject({ rotation: 90, ancrage: 'gauche', ligneDeBase: 'haut' });
  });

  it('un texte symétrisé occupe la place exacte de son reflet', () => {
    for (const rotation of [0, 30, 90, -45, 180, 210]) {
      for (const ancrage of ['gauche', 'centre', 'droite'] as const) {
        for (const ligneDeBase of ['bas', 'milieu', 'haut'] as const) {
          for (const axe of [symetrie(pt(0, 0), pt(0, 1)), symetrie(pt(0, 0), pt(1, 0)), symetrie(pt(3, -2), pt(8, 5))]) {
            const t = { ...texte, rotation, ancrage, ligneDeBase };
            const m = transformer(t, axe) as typeof texte;
            const quoi = `${rotation} ${ancrage} ${ligneDeBase}`;
            const coins = (l: readonly { x: number; y: number }[]): string[] => l.map((p) => `${(Math.round(p.x * 1e6) / 1e6 + 0).toFixed(5)},${(Math.round(p.y * 1e6) / 1e6 + 0).toFixed(5)}`).sort();
            expect(coins(coinsDuTexte(m)), quoi).toEqual(coins(coinsDuTexte(t).map(axe.point)));
            expect(m.rotation > -90 && m.rotation <= 90, quoi).toBe(true);
            // Deux fois retourné, il est revenu d'où il venait.
            const deux = transformer(m, axe) as typeof texte;
            proche(deux.at.x, t.at.x);
            proche(deux.at.y, t.at.y);
          }
        }
      }
    }
  });

  it('inverse le sens d’un arc en miroir, sans changer son balayage', () => {
    const a: EntiteDessin = { kind: 'arc', c: pt(0, 0), r: 5, a0: 0, a1: Math.PI / 2, layer: 'contour' };
    const m = transformer(a, symetrie(pt(0, -1), pt(0, 1))) as Extract<DrawEntity, { kind: 'arc' }>;
    proche(Math.abs(m.a1 - m.a0), Math.PI / 2);
    proche(m.a1 - m.a0, -Math.PI / 2);
    // Le départ (5, 0) devient (−5, 0).
    proche(Math.cos(m.a0) * m.r, -5);
  });

  it('garde à une cote symétrisée sa ligne du même côté de l’objet', () => {
    const c: EntiteDessin = { kind: 'cote', a: pt(0, 0), b: pt(10, 0), decalage: 5, texte: '', layer: 'cotation', echelle: 20 };
    const m = transformer(c, symetrie(pt(0, -1), pt(0, 1))) as Extract<EntiteDessin, { kind: 'cote' }>;
    // Les extrémités s'échangent : a→b garde son sens de lecture, la cote son côté.
    proche(m.a.x, -10);
    proche(m.b.x, 0);
    proche(m.a.y, 0);
    expect(m.decalage).toBe(5);
  });

  it('agrandit aussi la vraie taille d’un trou, et ce qu’une vue saute entre les points d’une cote', () => {
    const trou: EntiteDessin = { kind: 'cercle', c: pt(10, 0), r: 0.4, reel: 0.22, layer: 'contour' };
    expect(transformer(trou, homothetie(pt(0, 0), 2))).toEqual({ ...trou, c: pt(20, 0), r: 0.8, reel: 0.44 });
    const c: EntiteDessin = { kind: 'cote', a: pt(0, 0), b: pt(10, 0), decalage: 5, texte: '', layer: 'cotation', echelle: 20, saut: pt(600, 0) };
    // Tournée d'un quart de tour, la vue saute vers le haut.
    const m = transformer(c, rotationAutour(pt(0, 0), Math.PI / 2)) as Extract<EntiteDessin, { kind: 'cote' }>;
    proche(m.saut?.x ?? NaN, 0);
    proche(m.saut?.y ?? NaN, 600);
  });
});

describe('désignation au pointeur', () => {
  it('encadre un texte à sa largeur vraie, pas au nombre de ses lettres', () => {
    // « illicite » et « WAGONNET » ont huit lettres : l'une tient deux fois dans l'autre.
    const large = (texte: string, gras = false): number => {
      const c = coinsDuTexte({ kind: 'texte', at: pt(5, 5), texte, hauteur: 2.5, ancrage: 'centre', ligneDeBase: 'milieu', rotation: 0, gras, layer: 'texte' });
      return c[1]!.x - c[0]!.x;
    };
    for (const texte of ['illicite', 'WAGONNET', '36000']) {
      expect(large(texte), texte).toBeCloseTo(largeurTexte(texte, 2.5), 9);
      expect(large(texte, true), texte).toBeCloseTo(largeurTexte(texte, 2.5, true), 9);
    }
    expect(large('WAGONNET')).toBeGreaterThan(2 * large('illicite'));
  });

  it('mesure la distance à chaque nature d’entité', () => {
    proche(distanceA(pt(5, 3), ligne(0, 0, 10, 0)), 3);
    proche(distanceA(pt(13, 0), { kind: 'cercle', c: pt(0, 0), r: 10, layer: 'contour' }), 3);
    const t: DrawEntity = { kind: 'texte', at: pt(0, 0), texte: 'ABCD', hauteur: 2, ancrage: 'gauche', ligneDeBase: 'bas', rotation: 0, gras: false, layer: 'texte' };
    expect(distanceA(pt(1, 1), t)).toBe(0);
    expect(distanceA(pt(1, 10), t)).toBeGreaterThan(5);
  });

  it('ne capte un masque que par son bord', () => {
    // ⚠ Sinon chaque clic posé sur un repère masqué sélectionnerait le masque.
    const m: DrawEntity = { kind: 'remplissage', contour: [pt(0, 0), pt(10, 0), pt(10, 10), pt(0, 10)], trous: [], gris: 1, layer: 'texte' };
    proche(distanceA(pt(5, 5), m), 5);
  });

  it('distingue la fenêtre (entièrement dedans) de la capture (touché)', () => {
    const f = { min: pt(0, 0), max: pt(10, 10) };
    const traversante = [ligne(-5, 5, 15, 5)];
    expect(contenuDans(traversante, f)).toBe(false);
    expect(toucheLaFenetre(traversante, f)).toBe(true);
    expect(contenuDans([ligne(2, 2, 8, 8)], f)).toBe(true);
    expect(toucheLaFenetre([ligne(20, 20, 30, 30)], f)).toBe(false);
  });
});
