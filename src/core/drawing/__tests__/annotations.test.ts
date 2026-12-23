import { describe, expect, it } from 'vitest';
import { lireRetouches } from '../../io/lireRetouches';
import { inscription, traitsDAnnotation, valeurDe, type Annotation, type CoteDAngle, type CoteDeRayon, type CoteDessin, type Repere } from '../annotations';
import { rotationAutour, symetrie, transformer } from '../geometrie2d';
import { traitsDe } from '../retouches';
import { pt, type DrawEntity, type Pt } from '../scene';

const net = <T,>(x: T): T => JSON.parse(JSON.stringify(x, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 + 0 : v))) as T;
const cote = (x: Partial<CoteDessin> = {}): CoteDessin => ({ kind: 'cote', a: pt(0, 0), b: pt(30, 40), decalage: 10, texte: '', layer: 'cotation', echelle: 10, ...x });
const rayon = (x: Partial<CoteDeRayon> = {}): CoteDeRayon => ({ kind: 'cote-rayon', c: pt(0, 0), r: 20, vers: pt(30, 0), diametre: false, texte: '', layer: 'cotation', echelle: 5, ...x });
const angle = (x: Partial<CoteDAngle> = {}): CoteDAngle => ({ kind: 'cote-angle', sommet: pt(0, 0), a: pt(20, 0), b: pt(0, 20), r: 12, texte: '', layer: 'cotation', ...x });
const repere: Repere = { kind: 'repere', points: [pt(0, 0), pt(10, 10)], texte: 'Souder en atelier', hauteur: 2.5, layer: 'texte' };

const textes = (l: readonly DrawEntity[]): string[] => l.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));
const lignes = (l: readonly DrawEntity[]): [Pt, Pt][] => l.flatMap((e) => (e.kind === 'ligne' ? [[e.a, e.b] as [Pt, Pt]] : []));

describe('ce que mesure une cote', () => {
  it('donne la longueur alignée, horizontale ou verticale, à l’échelle de la vue qu’elle mesure', () => {
    expect(valeurDe(cote())).toBeCloseTo(500, 9);
    expect(valeurDe(cote({ direction: 0 }))).toBeCloseTo(300, 9);
    expect(valeurDe(cote({ direction: Math.PI / 2 }))).toBeCloseTo(400, 9);
  });

  it('compte ce qu’une vue interrompue saute entre ses points', () => {
    const saut = pt(6000, 0);
    expect(valeurDe(cote({ direction: 0, saut }))).toBeCloseTo(6300, 9);
    expect(valeurDe(cote({ direction: Math.PI / 2, saut }))).toBeCloseTo(400, 9);
    expect(valeurDe(cote({ saut }))).toBeCloseTo(Math.hypot(6300, 400), 9);
  });

  it('mesure à sa taille un trou dessiné plus gros que nature', () => {
    expect(inscription(rayon({ r: 0.4, reel: 0.22, diametre: true, echelle: 50 }))).toBe('Ø22');
  });

  it('écrit le rayon, le diamètre et l’angle comme sur un plan', () => {
    expect(inscription(rayon())).toBe('R100');
    expect(inscription(rayon({ diametre: true, r: 2.2 }))).toBe('Ø22');
    expect(inscription(angle())).toBe('90°');
    expect(inscription(angle({ b: pt(20, 5) }))).toBe('14°');
    expect(inscription(angle({ b: pt(20, 7) }))).toBe('19,3°');
  });

  it('compte l’angle rentrant quand on le prend dans l’autre sens', () => {
    expect(valeurDe(angle({ a: pt(0, 20), b: pt(20, 0) }))).toBeCloseTo(270, 9);
  });

  it('laisse le dernier mot au texte imposé', () => {
    expect(textes(traitsDAnnotation(cote({ texte: '4 × 80' })))).toEqual(['4 × 80']);
    expect(textes(traitsDAnnotation(rayon({ texte: 'R typ.' })))).toEqual(['R typ.']);
  });
});

describe('les traits d’une cote', () => {
  it('pose la ligne d’une cote horizontale à la bonne hauteur, une attache par point', () => {
    const l = lignes(net(traitsDAnnotation(cote({ direction: 0, decalage: 60 }))));
    // Attaches verticales, chacune depuis son point et jusqu'au-delà de la ligne de cote.
    expect(l).toContainEqual([pt(0, 1.5), pt(0, 62)]);
    expect(l).toContainEqual([pt(30, 41.5), pt(30, 62)]);
    expect(l.some(([a, b]) => a.y === 60 && b.y === 60)).toBe(true);
  });

  it('cote vers le bas sans croiser ses attaches', () => {
    const l = lignes(net(traitsDAnnotation(cote({ direction: 0, decalage: -20 }))));
    expect(l).toContainEqual([pt(0, -1.5), pt(0, -22)]);
    expect(l).toContainEqual([pt(30, 38.5), pt(30, -22)]);
  });

  it('écrit une cote verticale de bas en haut', () => {
    const t = traitsDAnnotation(cote({ direction: Math.PI / 2, decalage: 20 })).find((e) => e.kind === 'texte') as Extract<DrawEntity, { kind: 'texte' }>;
    expect(t).toMatchObject({ texte: '400', rotation: 90 });
  });

  it('prolonge les côtés trop courts jusqu’à l’arc d’un angle', () => {
    const court = lignes(net(traitsDAnnotation(angle({ a: pt(5, 0) }))));
    expect(court).toEqual([[pt(6, 0), pt(13.5, 0)]]);
    expect(lignes(traitsDAnnotation(angle()))).toEqual([]);
  });

  it('mène un repère de sa pointe à son texte, avec un tiret au bout', () => {
    const t = traitsDAnnotation(repere);
    expect(lignes(t)).toEqual([[pt(0, 0), pt(10, 10)], [pt(10, 10), pt(14, 10)]]);
    expect(t.find((e) => e.kind === 'texte')).toMatchObject({ at: pt(15, 10), ancrage: 'gauche', layer: 'texte' });
    const gauche = traitsDAnnotation({ ...repere, points: [pt(0, 0), pt(-10, 10), pt(-20, 10)] });
    expect(gauche.find((e) => e.kind === 'texte')).toMatchObject({ at: pt(-21, 10), ancrage: 'droite' });
  });
});

describe('une annotation transformée mesure la même chose', () => {
  const toutes: readonly Annotation[] = [cote(), cote({ direction: 0 }), cote({ direction: Math.PI / 2, decalage: -7 }), rayon(), rayon({ diametre: true }), angle(), angle({ a: pt(0, 20), b: pt(20, 0) }), repere];
  /** Points des traits, hors textes et flèches : ce que l'on voit de la cote. */
  const dessin = (l: readonly DrawEntity[], f: (p: Pt) => Pt): string[] =>
    l
      .flatMap((e) => (e.kind === 'ligne' ? [[f(e.a), f(e.b)]] : []))
      .map((s) => JSON.stringify(net(s).sort((p, q) => p.x - q.x || p.y - q.y)))
      .sort();

  it.each([
    ['tournée', rotationAutour(pt(5, 5), 0.7)],
    ['retournée', symetrie(pt(3, 0), pt(8, 20))],
  ])('%s : les traits sont ceux de l’original, transformés', (_, t) => {
    for (const e of toutes) {
      const e2 = transformer(e, t) as Annotation;
      expect(valeurDe(e2)).toBeCloseTo(valeurDe(e), 6);
      // Le tiret d'un rayon et d'un repère reste horizontal : il ne tourne pas avec le reste.
      if (e.kind === 'cote' || e.kind === 'cote-angle') expect(dessin(traitsDe(e2), (p) => p)).toEqual(dessin(traitsDe(e), t.point));
    }
  });
});

describe('enregistrement', () => {
  it('relit chaque annotation telle quelle', () => {
    const entites: readonly Annotation[] = [cote(), cote({ direction: 0, saut: pt(6000, 0) }), rayon({ diametre: true }), rayon({ reel: 11 }), angle(), repere];
    const r = [{ planche: 'p', ajouts: entites.map((entite, i) => ({ id: `r${i}`, entite, origine: '' })), masques: [] }];
    expect(lireRetouches(JSON.parse(JSON.stringify(r)), 'retouches')).toEqual(r);
  });

  it('refuse une cote abîmée, en disant laquelle', () => {
    const r = [{ planche: 'p', ajouts: [{ id: 'r', entite: { ...angle(), r: 'grand' }, origine: '' }], masques: [] }];
    expect(() => lireRetouches(r, 'retouches')).toThrow(/ajouts\[0\]\.entite\.r/);
  });
});
