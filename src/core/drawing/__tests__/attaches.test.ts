import { describe, expect, it } from 'vitest';
import type { Annotation, CoteDAngle, CoteDeRayon, CoteDessin, Repere } from '../annotations';
import { lachee } from '../attaches';
import { translation, transformer } from '../geometrie2d';
import { poser } from '../poser';
import { regleDe } from '../regle';
import { cleDeRef, elementsEditables, empreintes, reecrire, retouchesVides, valider, type EntiteDessin, type RetouchesDePlanche } from '../retouches';
import { DrawScene, pt, type DrawEntity, type Pt } from '../scene';
import type { Sheet } from '../sheet';

/**
 * UNE COTE POSÉE À LA MAIN NE SUIT PAS LE MODÈLE.
 *
 * ⚠ Elle est en millimètres de papier, et son chiffre avec elle. Le bâtiment s'allonge, le
 * dessin bouge dessous ; elle annonçait toujours l'ancienne longueur, au même endroit, et
 * partait à l'atelier parmi les bonnes. Elle retient donc sur quoi elle est prise.
 */

/** Une barre en long, percée d'un trou, et l'axe d'un poteau qui la croise. */
function barre({ longueur = 100, hauteur = 10, trou = 30, rayon = 1.1, y = 50, autour = [] as readonly DrawEntity[] } = {}): Sheet {
  const s = new DrawScene();
  s.rectangle(pt(20, y), pt(20 + longueur, y + hauteur));
  s.trou(pt(20 + trou, y + hauteur / 2), rayon, 0.5);
  s.ligne(pt(60, y - 20), pt(60, y + 30), 'axe');
  for (const e of autour) s.entite(e);
  return { id: 'b', kind: 'detail', titre: 'b', format: 'A3', echelle: 20, scene: s };
}

const cote = (a: Pt, b: Pt): CoteDessin => ({ kind: 'cote', a, b, decalage: 8, texte: '', layer: 'cotation', echelle: 0 });
const rayonDe = (c: Pt, r: number): CoteDeRayon => ({ kind: 'cote-rayon', c, r, vers: pt(c.x + 8, c.y + 8), diametre: true, texte: '', layer: 'cotation', echelle: 0 });
const angleEn = (sommet: Pt, a: Pt, b: Pt): CoteDAngle => ({ kind: 'cote-angle', sommet, a, b, r: 5, texte: '', layer: 'cotation' });
const fleche = (...points: Pt[]): Repere => ({ kind: 'repere', points, texte: 'à percer', hauteur: 2.5, layer: 'texte' });

let n = 0;
const id = (): string => `t${++n}`;
/** Écrit comme le fait l'éditeur : les cotes lisent leur échelle, et ce sur quoi elles sont prises. */
function ecrire(s: Sheet, r: RetouchesDePlanche, change: (e: EntiteDessin) => EntiteDessin | null, nouvelles: readonly EntiteDessin[] = []): RetouchesDePlanche {
  const cles = empreintes(s.scene.entities);
  const touches = elementsEditables(s, r).flatMap((el) => {
    const par = el.ref.type === 'ajout' ? change(el.source) : null;
    return par ? [{ el, par: [par] }] : [];
  });
  const x = reecrire(r, touches, nouvelles, id);
  const ecrits = new Map<string, EntiteDessin | null>([
    ...touches.flatMap(({ el }) => (x.suite.get(cleDeRef(el.ref)) ?? []).map((cle) => [cle.slice(2), el.source] as const)),
    ...x.neuves.map((cle) => [cle.slice(2), null] as const),
  ]);
  return poser(regleDe(s, r, cles), s, x.retouches, ecrits, cles);
}
const poserSur = (s: Sheet, ...l: Annotation[]): RetouchesDePlanche => ecrire(s, retouchesVides(s.id), () => null, l);
const aRevoir = (s: Sheet, r: RetouchesDePlanche): number => elementsEditables(s, r).filter((x) => x.aRevoir).length;

const S = barre();

describe('une cote de longueur', () => {
  const dUnBoutALAutre = poserSur(S, cote(pt(20, 50), pt(120, 50)));

  it('tient tant que la planche se régénère à l’identique, ou change ailleurs', () => {
    expect(aRevoir(barre(), dUnBoutALAutre)).toBe(0);
    expect(aRevoir(barre({ trou: 45, autour: [{ kind: 'ligne', a: pt(200, 10), b: pt(240, 10), layer: 'contour' }] }), dUnBoutALAutre)).toBe(0);
  });

  it('est à revoir dès que la barre s’allonge, même si son trait passe encore sous elle', () => {
    // ⚠ À 120, la barre plus longue passe toujours : la cote y touche un trait, mais ce n'est plus un bout.
    expect(aRevoir(barre({ longueur: 110 }), dUnBoutALAutre)).toBe(1);
    expect(aRevoir(barre({ longueur: 90 }), dUnBoutALAutre)).toBe(1);
  });

  it('voit un millimètre au 1:100', () => {
    expect(aRevoir(barre({ longueur: 100.01 }), dUnBoutALAutre)).toBe(1);
  });

  it('est à revoir si la vue a glissé sur la feuille', () => {
    expect(aRevoir(barre({ y: 53 }), dUnBoutALAutre)).toBe(1);
  });

  it('prise en travers, ne regarde que ses deux traits', () => {
    const hauteur = poserSur(S, cote(pt(85, 50), pt(85, 60)));
    // Plus longue, la barre a toujours la même hauteur.
    expect(aRevoir(barre({ longueur: 110 }), hauteur)).toBe(0);
    expect(aRevoir(barre({ hauteur: 12 }), hauteur)).toBe(1);
  });

  it('prise à un trou, ou à un croisement, le suit des yeux', () => {
    const auTrou = poserSur(S, cote(pt(20, 50), pt(50, 55)));
    expect(aRevoir(barre({ rayon: 1.3 }), auTrou)).toBe(0);
    expect(aRevoir(barre({ trou: 35 }), auTrou)).toBe(1);
    const aLAxe = poserSur(S, cote(pt(20, 50), pt(60, 50)));
    expect(aRevoir(barre({ longueur: 110 }), aLAxe)).toBe(0);
    expect(aRevoir(barre({ y: 51 }), aLAxe)).toBe(1);
  });

  it('posée sur le papier, ou sur ce que la main a tracé, ne tient à rien', () => {
    const enLAir = poserSur(S, cote(pt(150, 90), pt(170, 90)));
    expect(enLAir.ajouts[0]?.tient).toBeUndefined();
    expect(aRevoir(barre({ longueur: 110 }), enLAir)).toBe(0);
    const surLaMain = ecrire(S, retouchesVides('b'), () => null, [{ kind: 'ligne', a: pt(150, 90), b: pt(170, 90), layer: 'contour' }, cote(pt(150, 90), pt(170, 90))]);
    expect(aRevoir(barre({ longueur: 110 }), surLaMain)).toBe(0);
  });
});

describe('les autres annotations', () => {
  it('un diamètre tient à son cercle : sa place, et sa taille', () => {
    const r = poserSur(S, rayonDe(pt(50, 55), 1.1));
    expect(aRevoir(barre({ longueur: 110 }), r)).toBe(0);
    expect(aRevoir(barre({ rayon: 1.3 }), r)).toBe(1);
    expect(aRevoir(barre({ trou: 35 }), r)).toBe(1);
  });

  it('un angle tient à ses deux côtés, où que passe son arc', () => {
    const pente = (dy: number): readonly DrawEntity[] => [{ kind: 'ligne', a: pt(140, 50), b: pt(180, 50 + dy), layer: 'contour' }, { kind: 'ligne', a: pt(140, 50), b: pt(180, 50), layer: 'contour' }];
    const s = barre({ autour: pente(4) });
    // L'arc passe au-delà des traits : ses bouts ne touchent rien.
    const r = poserSur(s, angleEn(pt(140, 50), pt(200, 50), pt(200, 56)));
    expect(aRevoir(barre({ autour: pente(4), longueur: 110 }), r)).toBe(0);
    expect(aRevoir(barre({ autour: pente(6) }), r)).toBe(1);
  });

  it('un repère tient à ce que montre sa flèche', () => {
    const r = poserSur(S, fleche(pt(50, 55), pt(60, 80)));
    expect(aRevoir(barre({ longueur: 110 }), r)).toBe(0);
    expect(aRevoir(barre({ trou: 35 }), r)).toBe(1);
  });
});

describe('ce que la main en fait ensuite', () => {
  const r = poserSur(S, cote(pt(20, 50), pt(120, 50)));
  const longue = barre({ longueur: 110 });

  it('pousser sa ligne ne la remet pas d’aplomb : ses origines n’ont pas bougé', () => {
    const poussee = ecrire(longue, r, (e) => (e.kind === 'cote' ? { ...e, decalage: 15 } : null));
    expect(aRevoir(longue, poussee)).toBe(1);
  });

  it('tirer son origine jusqu’au nouveau bout la remet d’aplomb, et elle tient à lui', () => {
    const tiree = ecrire(longue, r, (e) => (e.kind === 'cote' ? { ...e, b: pt(130, 50) } : null));
    expect(aRevoir(longue, tiree)).toBe(0);
    expect(aRevoir(barre({ longueur: 120 }), tiree)).toBe(1);
  });

  it('la déplacer ailleurs la prend sur ce qui s’y trouve', () => {
    const ailleurs = ecrire(S, r, (e) => transformer(e, translation(0, 10)));
    expect(aRevoir(S, ailleurs)).toBe(0);
    expect(aRevoir(barre({ hauteur: 12 }), ailleurs)).toBe(1);
  });

  it('vérifiée, elle n’est plus à revoir ; et le redevient si le modèle change encore', () => {
    const vue = valider(ecrire(longue, r, (e) => (e.kind === 'cote' ? { ...e, b: pt(131, 50) } : null)), longue);
    expect(aRevoir(longue, vue)).toBe(0);
    const garde = valider(r, longue);
    expect(aRevoir(longue, garde)).toBe(0);
    // Son origine gauche est toujours au bout de la barre : c'est elle qui en répond désormais.
    expect(aRevoir(barre({ longueur: 110, y: 52 }), garde)).toBe(1);
  });
});

it('un dossier d’avant ne dit pas à quoi tiennent ses cotes : elles ne sont pas à revoir', () => {
  const avant: RetouchesDePlanche = { planche: 'b', ajouts: [{ id: 'x', entite: { ...cote(pt(20, 50), pt(120, 50)), echelle: 20 }, origine: '' }], masques: [] };
  expect(aRevoir(barre({ longueur: 110 }), avant)).toBe(0);
  expect(lachee(avant.ajouts[0]!, barre({ longueur: 110 }))).toBe(false);
});
