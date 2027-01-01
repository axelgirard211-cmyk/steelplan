import { describe, expect, it } from 'vitest';
import { agrandir, aRefaire, enParagraphes, posee, type Copie, type Place } from '../autreEchelle';
import { emprise, homothetie } from '../geometrie2d';
import { traitsDe, type EntiteDessin } from '../retouches';
import { pt, type Bbox } from '../scene';

type Texte = Extract<EntiteDessin, { readonly kind: 'texte' }>;
type Ligne = Extract<EntiteDessin, { readonly kind: 'ligne' }>;
const mot = (x: number, y: number, texte: string, n: Partial<Texte> = {}): Texte => ({ kind: 'texte', at: pt(x, y), texte, hauteur: 2.5, ancrage: 'gauche', ligneDeBase: 'bas', rotation: 0, gras: false, layer: 'texte', ...n });
const trait = (x0: number, y0: number, x1: number, y1: number, echelle?: number): Ligne => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour', ...(echelle === undefined ? {} : { echelle }) }) as Ligne;
const copies = (...l: EntiteDessin[]): Copie[] => l.map((entite) => ({ entite, fond: null }));
const places = (...l: EntiteDessin[]): Place[] => l.map((entite) => ({ entite, fond: null, boite: emprise(traitsDe(entite)) }));
/** Où tombent ces textes, le dessin refait `k` fois plus grand autour de l'origine. */
const ou = (k: number, ...l: EntiteDessin[]): (readonly [number, number])[] =>
  enParagraphes(copies(...l)).flatMap((c) => posee(c, homothetie(pt(0, 0), k)).flatMap((e) => (e.kind === 'texte' ? [[Math.round(e.at.x * 1e6) / 1e6, Math.round(e.at.y * 1e6) / 1e6] as const] : [])));

describe('les lignes d’un paragraphe', () => {
  it('gardent leur écart et leur hauteur : c’est la première qui suit le dessin', () => {
    const l = [mot(10, 20, 'PL1 — ép. 20', { hauteur: 3.5, gras: true }), mot(10, 15, '4 × Ø22'), mot(10, 11, 'S355')];
    expect(ou(0.5, ...l)).toEqual([[5, 10], [5, 5], [5, 1]]);
    expect(ou(2, ...l)).toEqual([[20, 40], [20, 35], [20, 31]]);
    expect(enParagraphes(copies(...l)).flatMap((c) => posee(c, homothetie(pt(0, 0), 2))).map((e) => (e as Texte).hauteur)).toEqual([3.5, 2.5, 2.5]);
  });

  it('écrites de bas en haut aussi', () => {
    // Montant, le texte passe à la ligne vers la droite.
    expect(ou(0.5, mot(10, 20, 'un', { rotation: 90 }), mot(14, 20, 'deux', { rotation: 90 }))).toEqual([[5, 10], [9, 10]]);
  });

  it('ni deux textes éloignés, décalés ou tenus par un autre bord, ni les chiffres de deux cotes', () => {
    const seul = (e: Texte): void => expect(ou(0.5, mot(10, 20, 'un'), e)[1]).toEqual([e.at.x / 2, e.at.y / 2]);
    seul(mot(10, 15, 'rang suivant'));
    seul(mot(12, 16, 'en retrait'));
    seul(mot(10, 16, 'centré', { ancrage: 'centre' }));
    seul(mot(10, 24, 'au-dessus'));
    expect(ou(0.5, mot(10, 20, '190', { layer: 'cotation' }), mot(10, 16, '174', { layer: 'cotation' }))).toEqual([[5, 10], [5, 8]]);
  });

  it('⚠ un filet entre deux textes en fait deux rangs d’un tableau : chacun reste dans le sien', () => {
    const [haut, bas] = [mot(10, 20, 'TR1'), mot(10, 16, 'PO1')];
    expect(ou(2, trait(0, 19, 60, 19), haut, bas)).toEqual([[20, 40], [20, 32]]);
    const cadre: EntiteDessin = { kind: 'polyligne', points: [pt(0, 23), pt(60, 23), pt(60, 19), pt(0, 19)], fermee: true, layer: 'contour' };
    expect(ou(2, haut, bas, cadre)).toEqual([[20, 40], [20, 32]]);
  });

  it('leur fond blanc les suit', () => {
    const fond: EntiteDessin = { kind: 'remplissage', contour: [pt(9, 15), pt(30, 15), pt(30, 19), pt(9, 19)], trous: [], gris: 1, layer: 'texte' };
    const [, c] = enParagraphes([{ entite: mot(10, 20, 'un'), fond: null }, { entite: mot(10, 16, 'deux'), fond }]);
    const [f, e] = posee(c as Copie, homothetie(pt(0, 0), 0.5));
    expect(e).toMatchObject({ at: { x: 5, y: 6 } });
    expect((f as Extract<EntiteDessin, { kind: 'remplissage' }>).contour).toEqual([pt(4, 5), pt(25, 5), pt(25, 9), pt(4, 9)]);
  });
});

describe('quand la planche change d’échelle', () => {
  const refaits = (...l: EntiteDessin[]): string[] => aRefaire(enParagraphes(places(...l)), 20).map(({ entite: e }) => ('texte' in e && e.texte ? e.texte : e.kind));

  it('un tableau, un détail collé tel quel ne bougent pas, ni ce qui est écrit dessus', () => {
    // À gauche, le dessin de la planche ; à droite, un détail au 1:5 et son titre.
    const repere = (x: number, texte: string): EntiteDessin => ({ kind: 'repere', points: [pt(x, 100), pt(100, 130)], texte, hauteur: 2.5, layer: 'texte' });
    expect(refaits(trait(0, 100, 50, 100), mot(20, 101, 'TR1'), repere(50, 'soudé'), trait(150, 100, 200, 100, 5), mot(170, 101, 'DÉTAIL'), repere(150, 'percé'))).toEqual(['ligne', 'TR1', 'soudé']);
    // Une cote dit à quelle échelle elle mesure.
    const cote = (echelle: number): EntiteDessin => ({ kind: 'cote', a: pt(0, 0), b: pt(10, 0), decalage: 5, texte: `${echelle}`, layer: 'cotation', echelle });
    expect(refaits(cote(20), cote(5))).toEqual(['20']);
  });

  it('un texte suit le plus petit de ce qui l’entoure', () => {
    const cadre = (x0: number, y0: number, x1: number, y1: number, echelle?: number): EntiteDessin => ({ kind: 'polyligne', points: [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)], fermee: true, layer: 'contour', ...(echelle ? { echelle } : {}) });
    expect(refaits(cadre(0, 0, 100, 100), cadre(10, 10, 60, 30, 1), mot(12, 15, 'dans le tableau'), mot(70, 70, 'dans le dessin'))).toEqual(['polyligne', 'dans le dessin']);
  });

  it('des notes, loin de tout, restent où elles sont ; un paragraphe suit tout entier', () => {
    expect(refaits(trait(0, 100, 50, 100), mot(0, 60, 'NOTES'), mot(0, 56, 'Acier S235'))).toEqual(['ligne']);
    // Sa première ligne est près du trait, sa dernière en est loin.
    expect(refaits(trait(0, 100, 50, 100), mot(0, 76, 'un'), mot(0, 72, 'deux'), mot(0, 68, 'trois'))).toEqual(['ligne', 'un', 'deux', 'trois']);
    expect(refaits(mot(0, 60, 'NOTES'))).toEqual([]);
  });
});

describe('sur place', () => {
  const F: Bbox = { min: pt(0, 0), max: pt(200, 100) };
  const bouts = (l: readonly (readonly EntiteDessin[])[]): number[] => l.flat().flatMap((e) => (e.kind === 'ligne' ? [e.a.x, e.a.y, e.b.x, e.b.y] : []));

  it('le dessin grandit autour de son milieu, sans que les écritures y comptent', () => {
    expect(bouts(agrandir(copies(trait(90, 50, 110, 50), mot(120, 50, 'très loin à droite')), 2, F))).toEqual([80, 50, 120, 50]);
  });

  it('ce qui sortirait de la feuille y est ramené ; ce qui n’y tient plus se met au milieu', () => {
    expect(bouts(agrandir(copies(trait(10, 50, 50, 50)), 2, F))).toEqual([0, 50, 80, 50]);
    expect(bouts(agrandir(copies(trait(150, 90, 190, 90)), 2, F))).toEqual([120, 90, 200, 90]);
    expect(bouts(agrandir(copies(trait(10, 10, 60, 10)), 5, F))).toEqual([-25, 10, 225, 10]);
    // Posé hors de là exprès, il n'est pas ramené.
    expect(bouts(agrandir(copies(trait(-30, 50, 10, 50)), 2, F))).toEqual([-50, 50, 30, 50]);
  });
});
