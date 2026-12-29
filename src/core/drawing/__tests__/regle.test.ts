import { describe, expect, it } from 'vitest';
import type { CoteDessin } from '../annotations';
import { homothetie, rotationAutour, symetrie, transformer, translation, type Affine } from '../geometrie2d';
import { longueurDe, surfaceDe } from '../mesures2d';
import { Regle, regleDe } from '../regle';
import { elementsEditables, empreintes, reecrire, retouchesVides, type EntiteDessin, type RetouchesDePlanche } from '../retouches';
import { DrawScene, pt, type DrawEntity, type Pt } from '../scene';
import type { VueSituee } from '../vues2d';
import { LONGUEUR_DE_LA_BARRE, plancheAVues } from './plancheAVues';

const S = plancheAVues();
const cles = empreintes(S.scene.entities);
const regle = regleDe(S, undefined, cles);

const PLATINE = [1, 2] as const;
const BARRE = [3, 4] as const;

/** Les entités de ces rangs, menées par `t`. */
function mener(rangs: readonly number[], t: Affine, r: RetouchesDePlanche = retouchesVides(S.id)): RetouchesDePlanche {
  const origines = new Set(rangs.map((k) => cles[k]));
  const els = elementsEditables(S, r).filter((el) => origines.has(el.ref.type === 'generee' ? el.ref.cle : r.ajouts.find((a) => a.id === (el.ref as { id: string }).id)?.origine));
  return reecrire(r, els.map((el) => ({ el, par: [transformer(el.source, t)] }))).retouches;
}
const composee = (...l: readonly Affine[]) => (p: Pt): Pt => l.reduce((q, t) => t.point(q), p);
const suite = (t: Affine, u: Affine): Affine => ({ point: composee(t, u), rotation: u.rotation + (u.miroir ? -1 : 1) * t.rotation, facteur: t.facteur * u.facteur, miroir: t.miroir !== u.miroir });

const proches = (a: Pt, b: Pt, d = 6): void => {
  expect(a.x).toBeCloseTo(b.x, d);
  expect(a.y).toBeCloseTo(b.y, d);
};

describe('mesurer sur une planche', () => {
  it('à l’échelle de la vue où l’on est', () => {
    expect(regle.longueur(pt(0, 0), pt(30, 40))).toBeCloseTo(1000, 9);
    expect(regle.longueur(pt(120, 0), pt(160, 0))).toBeCloseTo(400, 9);
    expect(regle.chemin(pt(160, 60), pt(120, 0))).toEqual(pt(-400, -600));
  });

  it('dans la marge, à celle de la vue la plus proche', () => {
    expect(regle.echelle(pt(170, 30))).toBe(10);
    expect(regle.echelle(pt(118, 30))).toBe(10);
    expect(regle.echelle(pt(102, 30))).toBe(20);
    expect(regle.situe(pt(118, 30))).toBe(false);
    // Un trait qui sort de la platine se mesure encore comme elle.
    expect(regle.longueur(pt(160, 60), pt(160, 70))).toBeCloseTo(100, 9);
  });

  it('d’une vue contenue dans une autre, à celle de la plus petite', () => {
    const [grande, petite] = [{ echelle: 50, zone: { min: pt(0, 0), max: pt(100, 100) } }, { echelle: 5, zone: { min: pt(10, 10), max: pt(30, 30) } }].map((v) => ({ ...v, retour: translation(0, 0) }));
    const r = new Regle({ echelle: 50 }, [petite!, grande!]);
    expect(r.echelle(pt(20, 20))).toBe(5);
    expect(r.echelle(pt(50, 20))).toBe(50);
    // De l'une à l'autre, on mesure dans celle qui les contient toutes les deux.
    expect(r.longueur(pt(20, 20), pt(50, 20))).toBeCloseTo(1500, 9);
  });

  it('sans vue annoncée, à l’échelle de la planche', () => {
    const r = new Regle({ echelle: 25 });
    expect(r.longueur(pt(0, 0), pt(3, 4))).toBeCloseTo(125, 9);
    expect(r.echelles).toEqual([25]);
  });

  it('un tableau n’a pas d’échelle, et n’en prive pas ce qui est autour', () => {
    const vue = (echelle: number, x0: number, x1: number, sansEchelle?: true): VueSituee => ({ echelle, ...(sansEchelle ? { sansEchelle } : {}), zone: { min: pt(x0, 0), max: pt(x1, 100) }, retour: translation(0, 0) });
    const r = new Regle({ echelle: 50 }, [vue(20, 0, 100), vue(1, 120, 200, true)]);
    expect(r.annonce(pt(150, 50))).toEqual({ echelle: 1, sansEchelle: true });
    expect(r.longueur(pt(120, 0), pt(160, 0))).toBeCloseTo(40, 9);
    // Juste à côté de lui, et loin de l'élévation : c'est encore elle qui compte.
    expect(r.annonce(pt(118, 50))).toEqual({ echelle: 20 });
    expect(r.annonce(pt(210, 50))).toEqual({ echelle: 20 });
    expect(r.echelles).toEqual([20]);
    // Une planche qui n'a que des tableaux, hors d'eux, se mesure à la sienne ; et n'en a pas, si elle n'en a pas.
    const seul = [vue(1, 0, 100, true)];
    expect(new Regle({ echelle: 50 }, seul).annonce(pt(150, 50))).toEqual({ echelle: 50 });
    expect(new Regle({ echelle: 50 }, seul).echelles).toEqual([50]);
    expect(new Regle({ echelle: 1, sansEchelle: true }, seul).echelles).toEqual([]);
  });
});

describe('deux vues qui se recouvrent', () => {
  // Un détail au 1:5, de deux traits, dans une élévation au 1:50 dont un trait le traverse.
  const trait = (x0: number, y0: number, x1: number, y1: number): DrawEntity => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer: 'contour' });
  const s = new DrawScene();
  s.rectangle(pt(0, 0), pt(100, 100));
  s.entite(trait(12, 20, 28, 20));
  s.vue(0, { echelle: 50 });
  s.entite(trait(10, 10, 10, 30));
  s.entite(trait(30, 10, 30, 30));
  s.vue(2, { echelle: 5 });
  const sheet = { ...S, id: 'recouvertes', echelle: 50, scene: s };
  const r = regleDe(sheet, undefined, empreintes(s.entities));

  it('entre les traits, la plus petite compte ; sur un trait, celle qui l’a tracé', () => {
    expect(r.echelle(pt(20, 25))).toBe(5);
    expect(r.echelle(pt(20, 20))).toBe(50);
    expect(r.echelle(pt(10, 25))).toBe(5);
    expect(s.entities.map((e) => r.de(e))).toEqual([50, 50, 5, 5]);
  });

  it('un trait effacé ne compte plus', () => {
    const cles = empreintes(s.entities);
    const sans = regleDe(sheet, { ...retouchesVides('recouvertes'), masques: [cles[1] as string] }, cles);
    expect(sans.echelle(pt(20, 20))).toBe(5);
  });
});

describe('une vue interrompue', () => {
  it('compte ce qu’elle saute, et seulement si l’on passe par-dessus', () => {
    expect(regle.longueur(pt(0, 120), pt(160, 120))).toBeCloseTo(LONGUEUR_DE_LA_BARRE, 9);
    expect(regle.longueur(pt(0, 120), pt(50, 120))).toBeCloseTo(1000, 9);
    expect(regle.longueur(pt(76, 120), pt(160, 120))).toBeCloseTo(1680, 9);
    expect(regle.longueur(pt(70, 130), pt(76, 130))).toBeCloseTo(3000, 9);
    expect(regle.chemin(pt(160, 130), pt(0, 120))).toEqual(pt(-LONGUEUR_DE_LA_BARRE, -200));
  });

  it('mène où l’on demande, même au milieu de ce qu’elle saute', () => {
    // 1 400 mm avant la coupure ; 1 500 de plus, la moitié du saut.
    proches(regle.mener(pt(0, 120), pt(1400 + 1500, 0)), pt(73, 120));
    proches(regle.mener(pt(0, 120), pt(LONGUEUR_DE_LA_BARRE, 200)), pt(160, 130));
    proches(regle.aller(pt(160, 120), pt(-1, 0), LONGUEUR_DE_LA_BARRE), pt(0, 120));
    proches(regle.aller(pt(160, 120), pt(1, 0), -LONGUEUR_DE_LA_BARRE), pt(0, 120));
  });

  it('dit la vraie mesure de la barre entière', () => {
    const contour = S.scene.entities[3] as Extract<DrawEntity, { kind: 'polyligne' }>;
    const vrai = regle.enVrai(contour);
    expect(longueurDe(vrai)).toBeCloseTo(2 * (LONGUEUR_DE_LA_BARRE + 200), 6);
    expect(surfaceDe(vrai)).toBeCloseTo(LONGUEUR_DE_LA_BARRE * 200, 3);
  });
});

describe('une vue que la main a menée ailleurs dit toujours la même chose', () => {
  const tour = rotationAutour(pt(80, 60), 0.6);
  const mouvements: readonly (readonly [string, Affine])[] = [
    ['déplacée', translation(37, -61)],
    ['tournée', tour],
    ['retournée', symetrie(pt(10, 5), pt(60, 90))],
    ['agrandie', homothetie(pt(130, 80), 2.5)],
    ['retournée, tournée, puis réduite', suite(suite(symetrie(pt(0, 0), pt(1, 3)), tour), homothetie(pt(5, 5), 0.4))],
  ];

  it.each(mouvements)('%s', (_, t) => {
    for (const [rangs, a, b, l] of [
      [PLATINE, pt(120, 0), pt(160, 60), Math.hypot(400, 600)],
      [BARRE, pt(0, 120), pt(160, 130), Math.hypot(LONGUEUR_DE_LA_BARRE, 200)],
    ] as const) {
      const r = regleDe(S, mener(rangs, t), cles);
      const [A, B] = [t.point(a), t.point(b)];
      expect(r.longueur(A, B)).toBeCloseTo(l, 4);
      // Et l'on y va comme on y mesure.
      proches(r.mener(A, r.chemin(A, B)), B, 5);
      const d = Math.hypot(B.x - A.x, B.y - A.y);
      proches(r.aller(A, pt((B.x - A.x) / d, (B.y - A.y) / d), l), B, 5);
    }
  });

  it('même en deux fois, et tant que la plupart de ses traits ont suivi', () => {
    const deux = mener(BARRE, homothetie(pt(0, 0), 2), mener(BARRE, translation(10, 200)));
    expect(regleDe(S, deux, cles).longueur(pt(20, 640), pt(340, 640))).toBeCloseTo(LONGUEUR_DE_LA_BARRE, 6);
    // Un seul de ses deux traits parti : la vue est restée, et ses mesures aussi.
    const seul = mener([4], translation(0, 200));
    expect(regleDe(S, seul, cles).longueur(pt(0, 120), pt(160, 120))).toBeCloseTo(LONGUEUR_DE_LA_BARRE, 9);
  });
});

describe('un objet qui a gardé son échelle', () => {
  const cadre = (x: number, y: number, l: number, h: number, echelle: number): EntiteDessin => ({ kind: 'polyligne', points: [pt(x, y), pt(x + l, y), pt(x + l, y + h), pt(x, y + h)], fermee: true, layer: 'contour', echelle });
  const r = new Regle({ echelle: 20 }, [], [cadre(0, 0, 100, 100, 10), cadre(20, 20, 10, 10, 2), { kind: 'ligne', a: pt(200, 0), b: pt(200, 50), layer: 'contour', echelle: 5 }]);

  it('mesure ce qui est sur lui, et ce qu’il entoure', () => {
    expect(r.longueur(pt(0, 0), pt(100, 0))).toBeCloseTo(1000, 9);
    expect(r.echelle(pt(50, 50))).toBe(10);
    expect(r.echelle(pt(25, 25))).toBe(2);
    expect(r.echelle(pt(150, 50))).toBe(20);
    // Une ligne n'entoure rien.
    expect(r.echelle(pt(200, 25))).toBe(5);
    expect(r.echelle(pt(202, 25))).toBe(20);
  });

  it('n’entoure que ce qui est dans sa forme, et non dans la boîte autour', () => {
    const triangle: EntiteDessin = { kind: 'polyligne', points: [pt(0, 0), pt(100, 0), pt(0, 100)], fermee: true, layer: 'contour', echelle: 5 };
    const t = new Regle({ echelle: 20 }, [], [triangle]);
    expect(t.echelle(pt(20, 20))).toBe(5);
    expect(t.echelle(pt(80, 80))).toBe(20);
  });

  it('se mesure à ceux de même échelle, là où une autre vue les recouvre tous les deux', () => {
    const ligne = (x: number, echelle?: number): EntiteDessin => ({ kind: 'ligne', a: pt(x, 20), b: pt(x, 80), layer: 'contour', ...(echelle ? { echelle } : {}) });
    const vue: VueSituee = { echelle: 20, zone: { min: pt(60, 0), max: pt(100, 100) }, retour: translation(0, 0) };
    const [sortie, restee] = [ligne(10, 20), ligne(70)];
    const l = new Regle({ echelle: 50 }, [vue], [cadre(0, 0, 100, 100, 10), sortie, restee], new Map([[restee, vue]]));
    expect(l.longueur(pt(10, 50), pt(70, 50))).toBeCloseTo(1200, 9);
  });

  it('se lit et se règle en vrai', () => {
    const l: Extract<EntiteDessin, { kind: 'ligne' }> = { kind: 'ligne', a: pt(200, 0), b: pt(200, 50), layer: 'contour', echelle: 5 };
    expect(longueurDe(r.enVrai(l))).toBeCloseTo(250, 9);
    proches(r.deLongueur(l, 100).b, pt(200, 20));
    // Réduite à un point, elle repart vers la droite.
    proches(r.deLongueur({ ...l, b: l.a }, 100).b, pt(220, 0));
    expect(r.de({ ...l, echelle: 7 })).toBe(7);
  });
});

describe('une cote relit ce qu’elle mesure', () => {
  const cote = (a: Pt, b: Pt, x: Partial<CoteDessin> = {}): CoteDessin => ({ kind: 'cote', a, b, decalage: 8, texte: '', layer: 'cotation', echelle: 0, ...x });

  it('à l’échelle de sa vue, et avec ce que celle-ci saute', () => {
    expect(regle.mesurer(cote(pt(120, 0), pt(160, 0)))).toMatchObject({ echelle: 10 });
    expect(regle.mesurer(cote(pt(120, 0), pt(160, 0)))).not.toHaveProperty('saut');
    const barre = regle.mesurer(cote(pt(0, 120), pt(160, 120)));
    expect(barre).toMatchObject({ echelle: 20, saut: { x: 3000 - 120, y: 0 } });
    // Tirée en deçà de la coupure, elle n'a plus rien à sauter.
    expect(regle.mesurer({ ...barre, b: pt(60, 120) })).not.toHaveProperty('saut');
  });

  it('poussée dans la marge, elle garde ce qu’elle disait', () => {
    const c = cote(pt(300, 125), pt(340, 125), { echelle: 10 });
    expect(regle.mesurer(c)).toBe(c);
    // Une cote d'un ancien dossier n'a rien à garder : elle prend l'échelle de la vue la plus proche.
    expect(regle.mesurer({ ...c, echelle: 0 })).toMatchObject({ echelle: 20 });
  });
});
