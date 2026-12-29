import { describe, expect, it } from 'vitest';
import { buildBom } from '../../../core/bom/index';
import { buildProject } from '../../../core/build/buildProject';
import { runChecks } from '../../../core/checks/index';
import { LONGUEUR_DE_LA_BARRE, plancheAVues } from '../../../core/drawing/__tests__/plancheAVues';
import { inscription, type Annotation } from '../../../core/drawing/annotations';
import { buildSheets } from '../../../core/drawing/buildSheets';
import { emprise } from '../../../core/drawing/geometrie2d';
import { longueurDe, rayonDe } from '../../../core/drawing/mesures2d';
import type { EntiteDessin } from '../../../core/drawing/retouches';
import type { Bbox, DrawEntity } from '../../../core/drawing/scene';
import type { Sheet } from '../../../core/drawing/sheet';
import { TEMPLATES } from '../../../core/model/templates';
import { essai, feuille, pres, type Essai } from './essai';

/**
 * UNE PLANCHE À PLUSIEURS ÉCHELLES. Une platine s'y dessine au 1:10 à côté d'une
 * élévation au 1:20, une barre de douze mètres y saute ce qui n'a rien à montrer : ce que
 * la main y mesure, y tape ou y colle doit rester vrai.
 */
type Trait<K extends EntiteDessin['kind']> = Extract<EntiteDessin, { readonly kind: K }>;
const lu = (e: Essai): string => inscription(e.dernier() as Annotation);

describe('sur un vrai dossier', () => {
  const p = (TEMPLATES[0] as (typeof TEMPLATES)[number]).build();
  const model = buildProject(p);
  const dossier = buildSheets(model, p, buildBom(p, model), runChecks(p, model));
  const planche = (id: string): Sheet => dossier.find((s) => s.id === id) as Sheet;

  it('le trou de la platine, dessinée à une autre échelle que l’élévation, garde son diamètre', () => {
    const s = planche('detail-genou');
    const platine = model.plates.find((pl) => pl.kind === 'platine-about');
    const trou = s.scene.entities.find((e) => e.kind === 'cercle' && e.layer === 'contour') as Extract<DrawEntity, { kind: 'cercle' }>;
    const e = essai(s);
    e.tape('CDI');
    // À quarante-cinq degrés : ailleurs, ses axes passent sur lui.
    e.clic(trou.c.x + trou.r * Math.SQRT1_2, trou.c.y + trou.r * Math.SQRT1_2);
    e.clic(trou.c.x + 20, trou.c.y + 20);
    expect(lu(e)).toBe(`Ø${platine?.holes[0]?.d}`);
  });

  it('ce que l’on cote sur la perspective d’une pièce prévient qu’elle n’est pas à l’échelle', () => {
    const s = dossier.find((x) => x.kind === 'fabrication') as Sheet;
    // Ses tableaux non plus : elle est dessinée la dernière.
    const vue = s.scene.vues.filter((v) => v.sansEchelle).at(-1) as { de: number };
    const arete = s.scene.entities.slice(vue.de).find((x) => x.kind === 'ligne') as Extract<DrawEntity, { kind: 'ligne' }>;
    const e = essai(s);
    e.tape('COT', `#${arete.a.x};${arete.a.y}`, `#${arete.b.x};${arete.b.y}`);
    expect(e.journal()).toMatch(/pas à l’échelle/);
    e.s.echapper();
    e.tape('DI', `#${arete.a.x};${arete.a.y}`, `#${arete.b.x};${arete.b.y}`);
    expect(e.journal()).toMatch(/Distance : cette vue n’est pas à l’échelle/);
  });

  const texteDit = (s: Sheet, mot: string): Trait<'texte'> => s.scene.entities.find((x) => x.kind === 'texte' && x.texte.startsWith(mot)) as Trait<'texte'>;

  it('un tableau n’a pas d’échelle ; autour de lui, on mesure comme la vue la plus proche', () => {
    const assemblage = dossier.find((x) => x.kind === 'fabrication') as Sheet;
    const debit = dossier.find((x) => x.kind === 'debit') as Sheet;
    for (const [s, mots] of [[planche('detail-genou'), ['Rep.', 'Dimensions']], [assemblage, ['Désignation', 'NOTES', 'Masse d’une pièce']], [debit, ['Nuance :']]] as const) {
      const { regle } = essai(s).planche();
      for (const mot of mots) {
        const { x, y } = texteDit(s, mot).at;
        expect(regle.annonce({ x, y: y + 0.5 }), `${s.id} ${mot}`).toEqual({ echelle: 1, sansEchelle: true });
      }
      // Sa marge n'est pas à lui.
      const { zone } = { zone: s.scene.vues.filter((v) => v.sansEchelle).map((v) => emprise(s.scene.entities.slice(v.de, v.a)))[0] as Bbox };
      expect(regle.annonce({ x: zone.min.x - 1, y: zone.min.y - 1 }).sansEchelle, s.id).toBeUndefined();
      expect(regle.echelles.every((k) => k > 1), s.id).toBe(true);
    }
  });

  it('copié tout entier à une autre échelle, un plan garde ses tableaux et ses détails à leur taille', () => {
    const s = planche('detail-genou');
    const e = essai(s);
    const avant = e.planche();
    e.tape('TOUT', 'COPIERPRESS');
    expect(e.s.pressePapiers()?.echelle).toBe(20);
    e.s.ouvrir(feuille([], 50, 'blanche'));
    e.tape('COLLER', 'M');
    const sources = avant.objets.filter((x) => x.source.layer !== 'cadre' && x.source.layer !== 'cartouche').map((x) => x.source);
    const poses = e.dessin();
    expect(poses).toHaveLength(sources.length);
    const { regle } = e.planche();
    let [refaits, tels] = [0, 0];
    sources.forEach((a, i) => {
      const b = poses[i] as EntiteDessin;
      expect(b.kind).toBe(a.kind);
      if (avant.regle.de(a) === 20) refaits++;
      else {
        // La platine au 1:10, la nomenclature : là où elles étaient, comme elles étaient.
        tels++;
        const [p, q] = [emprise([a as DrawEntity]), emprise([b as DrawEntity])];
        for (const coin of ['min', 'max'] as const) expect(Math.hypot(q[coin].x - p[coin].x, q[coin].y - p[coin].y)).toBeLessThan(1e-9);
      }
      const [la, lb] = [longueurDe(avant.regle.enVrai(a as DrawEntity)), longueurDe(regle.enVrai(b as DrawEntity))];
      // Un texte n'a pas de longueur ; un trait garde la sienne, en vrai.
      if (la !== null) expect(Math.abs((lb as number) - la), `${a.kind} ${i}`).toBeLessThan(1e-6 * la + 1e-6);
    });
    expect(refaits).toBeGreaterThan(100);
    expect(tels).toBeGreaterThan(100);
  });
});

describe('ce que l’on tape', () => {
  const trou = (e: Essai): Trait<'cercle'> => e.dessin().find((x) => x.kind === 'cercle') as Trait<'cercle'>;

  it('se compte à l’échelle de la vue où l’on est', () => {
    const e = essai(plancheAVues());
    e.tape('L', '#120,0', '@100,0', '');
    expect(e.dernier()).toMatchObject({ b: { x: 130, y: 0 } });
    e.tape('L', '#0,0', '@100,0', '');
    expect(e.dernier()).toMatchObject({ b: { x: 5, y: 0 } });
    e.tape('C', '#130,40', 'D', '22');
    expect((e.dernier() as Trait<'cercle'>).r).toBeCloseTo(1.1, 9);
  });

  it('et y reste quand le trait en sort', () => {
    const e = essai(plancheAVues());
    e.tape('PL', '#160,60', '@0,100', '@50,0', '');
    expect(e.dernier()).toMatchObject({ points: [{ x: 160, y: 60 }, { x: 160, y: 70 }, { x: 165, y: 70 }] });
  });

  it('traverse ce qu’une vue saute', () => {
    const e = essai(plancheAVues());
    e.tape('L', '#0,120', `@${LONGUEUR_DE_LA_BARRE},0`, '');
    expect(pres((e.dernier() as Trait<'ligne'>).b, 160, 120)).toBe(true);
  });

  it('un objet se déplace à l’échelle de sa vue, même pris par un point de la marge', () => {
    const e = essai(plancheAVues());
    e.choisir(2);
    e.tape('D', '#0,200', '@100,0');
    expect(pres(trou(e).c, 140, 10)).toBe(true);
    e.choisir(e.dessin().indexOf(trou(e)));
    e.tape('D');
    e.clic(50, 50);
    e.vise(50, 80);
    e.tape('200');
    expect(pres(trou(e).c, 140, 30)).toBe(true);
  });

  it('un écart, un arrondi se comptent dans la vue de l’objet cliqué', () => {
    const e = essai(plancheAVues());
    e.tape('DEC', '50');
    e.clic(140, 0);
    e.clic(140, 5);
    // 50 mm au 1:10 : 5 mm de papier, à l'intérieur de la platine.
    expect((e.dernier() as Trait<'polyligne'>).points[0]).toMatchObject({ x: 125, y: 5 });
    e.tape('');
    e.tape('RAC', 'R', '30');
    e.clic(121, 0);
    e.clic(120, 1);
    // Trois centimètres au 1:10.
    const platine = e.dessin()[1] as Trait<'polyligne'>;
    expect(platine.points.some((q) => Math.hypot(q.x - 123, q.y) < 1e-6)).toBe(true);
  });
});

describe('ce que l’on cote et mesure', () => {
  it('une barre interrompue a sa vraie longueur', () => {
    const e = essai(plancheAVues());
    e.tape('COT', '#0,120', '#160,120');
    e.clic(80, 112);
    expect(lu(e)).toBe(String(LONGUEUR_DE_LA_BARRE));
    e.tape('DI', '#0,120', '#160,130');
    expect(e.journal()).toMatch(/Distance 6\s083,3 mm — ΔX 6\s080, ΔY 200/);
    e.choisir(3);
    e.tape('AA');
    // 6,08 × 0,2 m.
    expect(e.journal()).toMatch(/Aire 1,216 m²/);
  });

  it('la cote tirée relit ce qu’elle mesure ; poussée dans la marge, elle garde ce qu’elle disait', () => {
    const e = essai(plancheAVues());
    e.tape('COT', '#0,120', '#160,120');
    e.clic(80, 112);
    e.choisir(5);
    e.tape('D', '#0,0', '#0,-200');
    expect(e.dernier()).toMatchObject({ a: { x: 0, y: -80 } });
    expect(lu(e)).toBe(String(LONGUEUR_DE_LA_BARRE));
  });

  it('le trou dessiné plus gros que nature se cote à sa taille', () => {
    const s = plancheAVues();
    s.scene.trou({ x: 50, y: 50 }, 0.2, 0.8);
    const e = essai(s);
    e.tape('CDI');
    e.clic(50.8, 50);
    e.clic(60, 60);
    // Dessinés trop petits pour se voir : 4 mm au 1:20 valent un rayon de 0,2, et non de 0,8.
    expect(lu(e)).toBe('Ø8');
  });
});

describe('un objet qui change de vue', () => {
  const echelleDe = (x: EntiteDessin | undefined): number | undefined => (x && 'echelle' in x ? x.echelle : undefined);

  it('garde sa taille réelle, et se cote comme avant', () => {
    const e = essai(plancheAVues());
    e.choisir(2);
    e.tape('CO', '#130,10', '#50,50', '');
    const copie = e.dernier() as Trait<'cercle'>;
    expect(copie).toMatchObject({ c: { x: 50, y: 50 }, r: 1.1, echelle: 10 });
    e.tape('CDI');
    e.clic(51.1, 50);
    e.clic(60, 60);
    expect(lu(e)).toBe('Ø22');
    // Revenu dans une vue à son échelle, il n'a plus rien à retenir.
    e.choisir(5);
    e.tape('D', '#50,50', '#140,30');
    expect(echelleDe(e.dessin().find((x) => x.kind === 'cercle' && x.c.x === 140))).toBeUndefined();
  });

  it('n’en retient rien quand sa vue part avec lui', () => {
    const e = essai(plancheAVues());
    e.choisir(1, 2);
    e.tape('D', '#0,0', '#0,300');
    expect(e.dessin().map(echelleDe)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    e.tape('COT', '#120,300', '#160,300');
    e.clic(140, 290);
    expect(lu(e)).toBe('400');
    // Puis agrandie : elle se lit au 1:5, et fait toujours 400.
    e.choisir(1, 2);
    e.tape('EC', '#120,300', '2');
    expect(e.dessin().slice(0, 5).map(echelleDe)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    e.tape('COT', '#120,300', '#200,300');
    e.clic(140, 290);
    expect(lu(e)).toBe('400');
  });

  it('collé dans une autre vue, il en prend l’échelle ; ou garde sa taille sur le papier', () => {
    const e = essai(plancheAVues(), feuille([], 50, 'ailleurs'));
    e.choisir(1, 2);
    e.s.copierAuPressePapiers();
    e.tape('COLLER');
    e.clic(10, 10);
    const [cadre, rond] = e.dessin().slice(-2) as [Trait<'polyligne'>, Trait<'cercle'>];
    // 400 × 600 au 1:20.
    expect(cadre.points).toEqual([{ x: 10, y: 10 }, { x: 30, y: 10 }, { x: 30, y: 40 }, { x: 10, y: 40 }]);
    expect([echelleDe(cadre), echelleDe(rond)]).toEqual([undefined, undefined]);
    expect(2 * rayonDe(rond) * e.planche().regle.de(rond)).toBeCloseTo(22, 9);

    e.tape('COLLER', 'P');
    e.clic(10, 50);
    const grand = e.dessin().at(-2) as Trait<'polyligne'>;
    expect(grand.points[2]).toEqual({ x: 50, y: 110 });
    expect(echelleDe(grand)).toBe(10);
    expect(longueurDe(e.planche().regle.enVrai(grand))).toBeCloseTo(2000, 9);
  });

  it('la cote collée avec lui dit la même chose', () => {
    const e = essai(plancheAVues());
    e.tape('COT', '#0,120', '#160,120');
    e.clic(80, 112);
    e.choisir(3, 5);
    e.s.copierAuPressePapiers();
    e.s.ouvrir(feuille([], 50, 'ailleurs'));
    e.tape('COLLER');
    e.clic(100, 100);
    expect(e.dernier()).toMatchObject({ kind: 'cote', a: { x: 100, y: 100 }, b: { x: 164, y: 100 }, decalage: -8, echelle: 50 });
    expect(lu(e)).toBe(String(LONGUEUR_DE_LA_BARRE));
  });

  it('un détail tracé à son échelle dans un coin de la planche se cote comme tel', () => {
    const e = essai(plancheAVues());
    e.tape('REC', '#200,0', '#250,30');
    const cadre = e.planche().objets.at(-1) as { cle: string; source: EntiteDessin };
    e.s.ecrire('Échelle', [{ cle: cadre.cle, par: [{ ...cadre.source, echelle: 5 } as EntiteDessin] }]);
    e.tape('COT', '#200,0', '#250,0');
    e.clic(225, -10);
    expect(lu(e)).toBe('250');
    // Redite au 1:2, la cote suit.
    const encore = e.planche().objets.find((x) => x.cle === cadre.cle) as { cle: string; source: EntiteDessin };
    e.s.ecrire('Échelle', [{ cle: encore.cle, par: [{ ...encore.source, echelle: 2 } as EntiteDessin] }]);
    expect(lu(e)).toBe('100');
  });
});
