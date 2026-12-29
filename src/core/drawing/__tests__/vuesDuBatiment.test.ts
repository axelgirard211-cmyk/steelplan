import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { gabaritLibre } from '../../build/gabarit';
import type { StructuralModel } from '../../build/types';
import { runChecks } from '../../checks/index';
import { changer } from '../../edition3d/proprietes';
import { contourJarret } from '../../geometry/jarret';
import type { Member } from '../../geometry/member';
import type { Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { buildingLength, frameStations } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';
import { fenetreDe } from '../layout';
import { segmentCoupeBoite, traitsDeLaScene } from '../encombrement';
import { distanceAuSegment } from '../geometrie2d';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';
import { sheetElevations } from '../sheets/elevations';
import { sheetCoupe } from '../sheets/ensemble';
import { sheetFacade, type Face } from '../sheets/facades';
import { sheetPlan } from '../sheets/plan';
import { coinsDe, pointsDe, textesBarres } from './textesSuperposes';

/**
 * LES VUES DU BÂTIMENT — plan, coupes, façades : les premières planches du dossier.
 *
 * ⚠ Ce sont celles que le client ouvre d'abord. Le niveau de l'égout s'y écrivait
 * en travers du poteau, la portée à cinq centimètres du dessin, le trait de coupe
 * passait sous la bulle de sa file, et les potelets de pignon n'étaient pas au plan.
 */

const P = DEFAULT_PROJECT;
const FACES: readonly Face[] = ['avant', 'arriere', 'ouest', 'est'];
const LONG_PANS: readonly Face[] = ['avant', 'arriere'];
const OPTS = { page: 1, total: 60, meta: P.meta };

type Texte = Extract<DrawEntity, { kind: 'texte' }>;
type Cercle = Extract<DrawEntity, { kind: 'cercle' }>;

const textes = (s: Sheet): Texte[] => s.scene.entities.filter((e): e is Texte => e.kind === 'texte' && e.layer !== 'cartouche');
const ecrits = (s: Sheet): string[] => textes(s).map((e) => e.texte);
const lignes = (s: Sheet) => s.scene.entities.filter((e): e is Extract<DrawEntity, { kind: 'ligne' }> => e.kind === 'ligne');
const distance = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
const distance3 = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Repères portés par une bulle, de gauche à droite puis de bas en haut. */
function bulles(s: Sheet, rayon = 4): { cercle: Cercle; texte: string }[] {
  return s.scene.entities.flatMap((e) => {
    if (e.kind !== 'cercle' || e.layer !== 'reperage' || Math.abs(e.r - rayon) > 0.01) return [];
    const t = textes(s).find((x) => distance(x.at, e.c) < 0.1);
    return t ? [{ cercle: e, texte: t.texte }] : [];
  });
}

/** Emprise des pièces dessinées (hors sol, axes et cotes). */
function ouvrage(s: Sheet): { x0: number; x1: number; y0: number; y1: number } {
  const pts = s.scene.entities.flatMap((e) => (e.kind === 'polyligne' && e.fermee && (e.layer === 'contour' || e.layer === 'contour-fin') && e.points.length >= 4 ? e.points : []));
  return { x0: Math.min(...pts.map((q) => q.x)), x1: Math.max(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), y1: Math.max(...pts.map((q) => q.y)) };
}

const boite = (t: Texte): { x0: number; x1: number; y0: number; y1: number } => {
  const c = coinsDe(t);
  return { x0: Math.min(...c.map((q) => q.x)), x1: Math.max(...c.map((q) => q.x)), y0: Math.min(...c.map((q) => q.y)), y1: Math.max(...c.map((q) => q.y)) };
};

const avecPortail: ProjectParams = {
  ...P,
  ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items: [{ id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 }] },
};
const gabarit = (id: string): ProjectParams => (TEMPLATES.find((t) => t.id === id) as (typeof TEMPLATES)[number]).build();

const plan = (p: ProjectParams, m: StructuralModel = buildProject(p)): Sheet => {
  const f = frameStations(p.grid);
  return sheetPlan(m, p, [{ lettre: 'A', x: f[2] ?? 0 }, { lettre: 'B', x: 0 }], { ...OPTS, meta: p.meta });
};
const coupe = (p: ProjectParams, file = 2): Sheet => sheetCoupe(buildProject(p), p, file, 'A', { ...OPTS, meta: p.meta });
const facade = (p: ProjectParams, face: Face): Sheet => sheetFacade(buildProject(p), p, face, { ...OPTS, meta: p.meta });

describe('vue en plan', () => {
  it('repère chaque file, chiffres en travers et lettres en long', () => {
    expect(bulles(plan(P)).map((b) => b.texte).sort()).toEqual(['1', '2', '3', '4', '5', '6', 'A', 'B']);
  });

  it('montre tous les porteurs, potelets et montants d’ouverture compris', () => {
    const m = buildProject(avecPortail);
    const porteurs: readonly Member['role'][] = ['poteau', 'potelet', 'chevetre'];
    const debout = m.members.filter((x) => porteurs.includes(x.role) && Math.hypot(x.start.x - x.end.x, x.start.y - x.end.y) < 1);
    expect(new Set(debout.map((x) => x.role)).size).toBe(3);
    expect(plan(avecPortail, m).scene.entities.filter((e) => e.kind === 'hachure')).toHaveLength(debout.length);
  });

  it('cote la portée, et les potelets qui la divisent', () => {
    const t = ecrits(plan(P));
    expect(t).toContain('20000');
    expect(t.filter((x) => x === '5000')).toHaveLength(4);
  });

  it('prend l’A2 quand il permet le 1:100, et garde l’A3 quand il y suffit', () => {
    const grand = plan(P);
    expect([grand.format, grand.echelle]).toEqual(['A2', 100]);
    const petit = plan(gabarit('auvent-monopente'));
    expect([petit.format, petit.echelle]).toEqual(['A3', 100]);
  });

  it('sort les traits de coupe du bâtiment, à l’écart des bulles et des cotes', () => {
    for (const t of TEMPLATES) {
      const s = plan(t.build());
      const bati = ouvrage(s);
      const lettres = textes(s).filter((e) => e.hauteur === 4);
      expect(lettres, t.id).toHaveLength(4);
      for (const l of lettres) expect(l.at.y < bati.y0 - 3 || l.at.y > bati.y1 + 3, `${t.id} : ${l.texte}`).toBe(true);
      for (const { cercle, texte } of bulles(s)) {
        for (const e of lignes(s).filter((x) => x.layer === 'contour')) {
          const pres = Math.min(distance(e.a, cercle.c), distance(e.b, cercle.c));
          expect(pres, `${t.id} : un trait de coupe sous la bulle ${texte}`).toBeGreaterThan(cercle.r);
        }
      }
    }
  });
});

describe('coupe', () => {
  it('écrit la pente dans l’unité saisie, et sa correspondance', () => {
    const pente = (g: Partial<ProjectParams['grid']>): string[] => ecrits(coupe({ ...P, grid: { ...P.grid, ...g } })).filter((x) => x.startsWith('pente'));
    expect(pente({})).toEqual(['pente 10 % (5,7°)']);
    expect(pente({ slope: 7.5 })).toEqual(['pente 7,5 % (4,3°)']);
    // ⚠ « 10 » saisi en degrés s'écrivait « pente 10 % » : 17,6 % en réalité.
    expect(pente({ slopeUnit: 'degres' })).toEqual(['pente 10° (17,6 %)']);
    expect(pente({ asymmetric: true, slope: 5, slopeRight: 25 })).toEqual(['pente 5 % (2,9°)', 'pente 25 % (14,0°)']);
  });

  it('rappelle les profils du portique coupé, et non ceux des réglages', () => {
    const rappel = (p: ProjectParams, file: number): string[] => ecrits(coupe(p, file)).filter((x) => /^(Poteaux|Traverses|Membrures|Treillis) /.test(x));
    expect(rappel(P, 2)).toEqual(['Poteaux IPE 400', 'Traverses IPE 360']);
    expect(rappel(gabarit('ferme-treillis'), 2)).toEqual(['Poteaux HEA 300', 'Membrures L 120x120x12 / L 100x100x10', 'Treillis L 100x100x10 / L 70x70x7']);
    // ⚠ Le pignon distinct s'annonçait aux profils des portiques courants, la retouche à ceux d'avant.
    const distinct = { ...P, frame: { ...P.frame, distinctGableFrame: true, gableColumnProfile: 'HEA 260', gableRafterProfile: 'IPE 300' } };
    expect(rappel(distinct, 0)).toEqual(['Poteaux HEA 260', 'Traverses IPE 300']);
    expect(rappel(distinct, 2)).toEqual(['Poteaux IPE 400', 'Traverses IPE 360']);
    const m = buildProject(P);
    const un = m.members.find((b) => b.role === 'poteau' && Math.abs(b.start.x - 12_000) < 1)!;
    const renforce = { ...P, ...changer(P, m, [un.id], { profil: 'HEA 300' }) };
    expect(rappel(renforce, 2)).toEqual(['Poteaux HEA 300 / IPE 400', 'Traverses IPE 360']);
    expect(rappel(renforce, 1)).toEqual(['Poteaux IPE 400', 'Traverses IPE 360']);
  });

  it('écrit la pente dans un blanc, au-dessus des pannes', () => {
    // Sur un versant qui monte vers la droite, la fin du texte tombait sur une panne.
    for (const t of TEMPLATES) {
      for (const file of [0, 1]) {
        const s = coupe(t.build(), file);
        const traits = traitsDeLaScene(s.scene);
        for (const e of textes(s).filter((x) => x.texte.startsWith('pente'))) {
          expect(traits.filter(([a, b]) => segmentCoupeBoite(a, b, boite(e))), `${t.id}, file ${file + 1}`).toEqual([]);
        }
      }
    }
  });

  it('cote le passage libre d’un portique courant, pas d’un pignon que ses potelets remplissent', () => {
    const DE_PASSAGE = /entre poteaux$|sous (jarret|traverse|ferme)$/;
    const passage = (p: ProjectParams, file = 2): string[] => ecrits(coupe(p, file)).filter((x) => DE_PASSAGE.test(x));
    expect(passage(P)).toEqual(['19600 entre poteaux', '5460 sous jarret']);
    expect(passage(gabarit('ferme-treillis'))).toEqual(['17710 entre poteaux', '4571 sous ferme']);
    // Le côté bas d'un bâtiment à une pente, où pend le jarret le plus gênant.
    expect(passage(gabarit('auvent-monopente'))).toEqual(['7730 entre poteaux', '3696 sous jarret']);
    expect(passage(P, 0)).toEqual([]);

    for (const t of TEMPLATES) {
      const p = t.build();
      const s = coupe(p);
      const { largeur, hauteur } = gabaritLibre(buildProject(p));
      const traits = traitsDeLaScene(s.scene);
      const longueurs = lignes(s).filter((e) => e.layer === 'cotation').map((e) => distance(e.a, e.b) * s.echelle);
      for (const v of [largeur, hauteur]) expect(Math.min(...longueurs.map((l) => Math.abs(l - v))), `${t.id} : ${v}`).toBeLessThan(1);
      for (const e of textes(s).filter((x) => DE_PASSAGE.test(x.texte))) {
        expect(traits.filter(([a, b]) => segmentCoupeBoite(a, b, boite(e))), `${t.id} : ${e.texte}`).toEqual([]);
      }
    }
  });

  it('montre la ferme d’un bâtiment à treillis, cornières jumelées comprises', () => {
    // ⚠ Posées de part et d'autre du gousset, elles étaient « hors du plan » : la
    // coupe d'une halle à treillis montrait deux poteaux et des pannes en l'air.
    const p = gabarit('ferme-treillis');
    const m = buildProject(p);
    const x = frameStations(p.grid)[2] as number;
    const reperes = (role: Member['role']): string[] => [...new Set(m.members.filter((b) => b.role === role && Math.abs(b.start.x - x) < 60).map((b) => b.assemblage))].sort();
    // Les deux cornières d'une paire se superposent : une étiquette, leurs deux repères.
    const nommes = ecrits(coupe(p)).flatMap((x) => x.split(' / '));
    for (const role of ['membrure-sup', 'membrure-inf', 'diagonale', 'montant'] as const) {
      expect(reperes(role).length, role).toBeGreaterThan(0);
      for (const r of reperes(role)) expect(nommes, role).toContain(r);
    }
    expect(ecrits(coupe(p))).toContain('2 L 100x100x10');
  });

  it('montre la palée dans le plan du pignon, sans les lisses qui passent devant', () => {
    const e = ecrits(coupe(P, 0));
    expect(e.some((x) => x.startsWith('CV'))).toBe(true);
    const m = buildProject(P);
    const dePignon = m.members.filter((x) => x.role === 'lisse' && Math.abs(x.start.x - x.end.x) < 1).map((x) => x.assemblage);
    expect(dePignon.length).toBeGreaterThan(0);
    for (const l of dePignon) expect(e).not.toContain(l);
  });

  it('dessine chaque jarret sous sa traverse, comme il se découpe : en coupe, en façade et en élévation', () => {
    for (const id of ['vierge', 'hangar-agricole', 'batiment-industriel']) {
      const p = gabarit(id);
      const m = buildProject(p);
      const files = frameStations(p.grid);
      const [ouest, courante, est] = [0, files[1] ?? 0, files[files.length - 1] ?? 0];
      const vues: readonly (readonly [string, Sheet, readonly number[]])[] = [
        ['coupe', coupe(p, 1), [courante]],
        ['pignon ouest', facade(p, 'ouest'), [ouest]],
        ['pignon est', facade(p, 'est'), [est]],
        ['élévations', sheetElevations(m, p, { ...OPTS, meta: p.meta }), [ouest, est]],
      ];
      for (const [nom, s, xs] of vues) {
        const triangles = s.scene.entities.flatMap((e) => (e.kind === 'polyligne' && e.fermee && e.points.length === 3 ? [e.points] : []));
        const jarrets = m.haunches.filter((h) => xs.some((x) => Math.abs(h.root.x - x) < 1));
        expect(jarrets.length, `${id}, ${nom}`).toBeGreaterThanOrEqual(2 * xs.length);
        for (const j of jarrets) {
          const k = contourJarret(j);
          const cotes = [distance3(k.haut, k.bas), distance3(k.bas, k.pointe), distance3(k.pointe, k.haut)].map((l) => l / s.echelle);
          const memes = triangles.filter((c) => cotes.every((l, i) => Math.abs(distance(c[i] as Pt, c[(i + 1) % 3] as Pt) - l) < 0.01));
          // Les jarrets d'un même repère ont les mêmes côtés : autant de contours que de pièces.
          expect(memes.length, `${id}, ${nom}, ${j.id}`).toBe(jarrets.filter((h) => h.mark === j.mark).length);
        }
      }
    }
  });

  it('rappelle les profils de la file qu’elle coupe', () => {
    // ⚠ La coupe du pignon portait « Traverses IPE 360 » au-dessus d'une « TR1 · IPE 270 ».
    const frame = { ...P.frame, columnProfile: 'HEB 300', rafterProfile: 'IPE 360', distinctGableFrame: true, gableColumnProfile: 'IPE 300', gableRafterProfile: 'IPE 270' };
    const rappel = (p: ProjectParams, file: number): string[] => ecrits(coupe(p, file)).filter((x) => /^(Poteaux|Traverses) /.test(x));
    for (const file of [0, P.grid.nBays]) expect(rappel({ ...P, frame }, file), `file ${file + 1}`).toEqual(['Poteaux IPE 300', 'Traverses IPE 270']);
    expect(rappel({ ...P, frame }, 1)).toEqual(['Poteaux HEB 300', 'Traverses IPE 360']);
    const ferme = gabarit('ferme-treillis');
    const surFerme = { ...ferme, frame: { ...ferme.frame, columnProfile: 'HEB 300', distinctGableFrame: true, gableColumnProfile: 'IPE 300' } };
    expect(rappel(surFerme, 0)).toEqual(['Poteaux IPE 300']);
    expect(rappel(surFerme, 1)).toEqual(['Poteaux HEB 300']);
  });

  it('porte ses files et son sol', () => {
    const s = coupe(P);
    expect(bulles(s).map((b) => b.texte).sort()).toEqual(['A', 'B']);
    const o = ouvrage(s);
    const sol = lignes(s).filter((l) => l.layer === 'contour' && Math.abs(l.a.y - l.b.y) < 0.01 && Math.abs(l.a.y - o.y0) < 1);
    expect(Math.max(...sol.map((l) => Math.abs(l.b.x - l.a.x)))).toBeGreaterThan(o.x1 - o.x0);
  });
});

describe('coupes et façades', () => {
  const vues: [string, (p: ProjectParams) => Sheet][] = [
    ['coupe courante', (p) => coupe(p)],
    ['coupe de pignon', (p) => coupe(p, 0)],
    ...FACES.map((f): [string, (p: ProjectParams) => Sheet] => [`façade ${f}`, (p) => facade(p, f)]),
  ];

  for (const [nom, vue] of vues) {
    it(`${nom} : niveaux écrits hors du dessin, cotes juste dessous`, () => {
      for (const t of TEMPLATES) {
        const s = vue(t.build());
        const o = ouvrage(s);
        const niveaux = textes(s).filter((e) => /^[+−±]\d+,\d{3}$/.test(e.texte));
        expect(niveaux.length, t.id).toBeGreaterThanOrEqual(2);
        for (const n of niveaux) {
          const b = boite(n);
          expect(b.x1 < o.x0 - 1 || b.x0 > o.x1 + 1, `${t.id} : ${n.texte} sur le dessin`).toBe(true);
        }
        const portee = lignes(s).filter((l) => l.layer === 'cotation' && Math.abs(l.a.y - l.b.y) < 0.01 && l.a.y < o.y0 - 2);
        expect(o.y0 - Math.max(...portee.map((l) => l.a.y)), `${t.id} : la première cote est loin du dessin`).toBeLessThan(14);
      }
    });
  }

  it('ne donne au long pan haut d’un bâtiment à une pente que son propre égout', () => {
    // Le niveau de l'égout d'en face y tombait au milieu des poteaux, où rien ne se trouve.
    const niveaux = (f: Face): string[] => ecrits(facade(gabarit('auvent-monopente'), f)).filter((x) => /^[+−±]\d+,\d{3}$/.test(x));
    expect(niveaux('arriere')).toEqual(['±0,000', '+4,960']);
    expect(niveaux('avant')).toEqual(['±0,000', '+4,000', '+4,960']);
    expect(niveaux('ouest')).toEqual(['±0,000', '+4,000', '+4,960']);
  });

  it('écrit l’un au-dessus de l’autre deux niveaux que l’échelle rapproche', () => {
    // ⚠ Décalé vers le dehors, « +6,250 » barrait « +6,000 » de son trait et passait le cadre d'une feuille pleine.
    const s = facade({ ...P, grid: { ...P.grid, span: 10_000, slope: 5, slopeRight: 5 } }, 'avant');
    const n = textes(s).filter((e) => /^[+−±]\d+,\d{3}$/.test(e.texte)).sort((a, b) => a.at.y - b.at.y);
    expect(n.map((e) => e.texte)).toEqual(['±0,000', '+6,000', '+6,250']);
    expect(new Set(n.map((e) => e.at.x)).size).toBe(1);
    expect(n[2]!.at.y - n[1]!.at.y).toBeCloseTo(5, 6);
    expect(textesBarres(s.scene.entities).filter((x) => n.some((e) => e.texte === x))).toEqual([]);
  });

  it('trace le sol sous les quatre façades', () => {
    for (const f of FACES) {
      const s = facade(P, f);
      const o = ouvrage(s);
      const sol = lignes(s).filter((l) => l.layer === 'contour' && Math.abs(l.a.y - l.b.y) < 0.01);
      expect(Math.max(0, ...sol.map((l) => Math.abs(l.b.x - l.a.x))), f).toBeGreaterThan(o.x1 - o.x0);
    }
  });

  it('range le total sous la chaîne des travées, sur chaque long pan', () => {
    for (const f of LONG_PANS) {
      const s = textes(facade(P, f));
      const y = (v: string): number => Math.min(...s.filter((e) => e.texte === v && e.rotation === 0).map((e) => e.at.y));
      expect(y(`${buildingLength(P.grid)}`), f).toBeLessThan(y(`${P.grid.baySpacing}`));
    }
  });

  it('numérote les files dans le sens où on les voit', () => {
    const deGauche = (f: Face): string[] => bulles(facade(P, f)).sort((a, b) => a.cercle.c.x - b.cercle.c.x).map((b) => b.texte);
    expect(deGauche('avant')).toEqual(['1', '2', '3', '4', '5', '6']);
    expect(deGauche('arriere')).toEqual(['6', '5', '4', '3', '2', '1']);
    expect(deGauche('ouest')).toEqual(['B', 'A']);
    expect(deGauche('est')).toEqual(['A', 'B']);
  });
});

describe('repères d’une façade', () => {
  /** Repères écrits en étiquette (gras, hors bulles), et leur point d'accroche. */
  const etiquettes = (s: Sheet): { repere: string; accroche: Pt }[] => {
    const points = s.scene.entities.filter((e): e is Cercle => e.kind === 'cercle' && e.layer === 'reperage' && e.r === 0.5);
    const noms = textes(s).filter((e) => e.layer === 'reperage' && e.gras && e.ancrage !== 'centre');
    expect(points).toHaveLength(noms.length);
    return noms.map((e, i) => ({ repere: e.texte, accroche: (points[i] as Cercle).c }));
  };
  const reperes = (l: readonly Member[]): string[] => [...new Set(l.map((m) => m.assemblage))].sort();

  it('ne nomme pas les pièces cachées derrière celles de la face', () => {
    const m = buildProject(P);
    const vus = etiquettes(facade(P, 'ouest')).map((e) => e.repere);
    // Poteaux et traverses des autres files sont derrière ceux du pignon.
    const dePignon = (role: Member['role']): string[] => reperes(m.members.filter((x) => x.role === role && Math.abs(x.start.x) < 1));
    expect(vus.filter((x) => x.startsWith('PO')).sort()).toEqual(dePignon('poteau'));
    expect(vus.filter((x) => x.startsWith('TR')).sort()).toEqual(dePignon('traverse'));
    // La palée de long pan est derrière le poteau d'angle.
    const longPan = reperes(m.members.filter((x) => x.role === 'contreventement' && Math.abs(x.start.y - x.end.y) < 1));
    expect(longPan.length).toBeGreaterThan(0);
    for (const x of longPan) expect(vus).not.toContain(x);
  });

  it('accroche chaque diagonale là où elle passe seule', () => {
    // ⚠ Accrochés au croisement de la palée, « CV4B » et « CV3B » désignaient les deux.
    let vues = 0;
    for (const f of FACES) {
      const s = facade(P, f);
      const contours = s.scene.entities.filter(
        (e): e is Extract<DrawEntity, { kind: 'polyligne' }> => e.kind === 'polyligne' && e.fermee && e.points.length === 4 && e.layer !== 'cadre',
      );
      for (const { repere, accroche } of etiquettes(s).filter((e) => e.repere.startsWith('CV'))) {
        expect(contours.filter((c) => dedans(c.points, accroche)).length, `${f} : ${repere}`).toBe(1);
        vues += 1;
      }
    }
    expect(vues).toBeGreaterThan(5);
  });

  /** Traits du dessin et de sa cotation, étiquettes et bulles non comprises. */
  const traits = (s: Sheet): (readonly [Pt, Pt])[] =>
    s.scene.entities.flatMap((e): (readonly [Pt, Pt])[] => {
      if (e.layer === 'reperage' || e.layer === 'cadre' || e.layer === 'cartouche') return [];
      if (e.kind === 'ligne') return [[e.a, e.b]];
      if (e.kind !== 'polyligne') return [];
      const bouts = e.points.slice(1).map((q, i) => [e.points[i] as Pt, q] as const);
      return e.fermee ? [...bouts, [e.points[e.points.length - 1] as Pt, e.points[0] as Pt]] : bouts;
    });

  it('écrit chaque repère dans un blanc du dessin, sans qu’une ligne de rappel barre un voisin', () => {
    // ⚠ « LI1 » touchait la semelle du poteau, « CO1 » s'écrivait sur la cote de niveau.
    const vues: [string, Sheet][] = [['coupe', coupe(P)], ['pignon', coupe(P, 0)], ...FACES.map((f): [string, Sheet] => [f, facade(P, f)])];
    for (const [nom, s] of vues) {
      const ecrites = textes(s).filter((e) => e.layer === 'reperage' && e.ancrage !== 'centre');
      expect(ecrites.length, nom).toBeGreaterThan(8);
      const rappels = lignes(s).filter((l) => l.layer === 'reperage');
      for (const e of ecrites) {
        const b = boite(e);
        expect(traits(s).filter(([u, w]) => segmentCoupeBoite(u, w, b)), `${nom} : ${e.texte} est barré`).toEqual([]);
        expect(rappels.filter((l) => segmentCoupeBoite(l.a, l.b, b)), `${nom} : une ligne de rappel barre ${e.texte}`).toEqual([]);
      }
    }
  });

  it('garde des lignes de rappel courtes, qui ne longent aucun trait', () => {
    // ⚠ Celle de « TR1D » descendait le long du potelet : on lisait le repère du potelet.
    for (const f of FACES) {
      const s = facade(P, f);
      const contours = traits(s);
      for (const l of lignes(s).filter((x) => x.layer === 'reperage')) {
        expect(distance(l.a, l.b), f).toBeLessThan(19);
        const milieu = { x: (l.a.x + l.b.x) / 2, y: (l.a.y + l.b.y) / 2 };
        const long = contours.filter(([u, w]) => distanceAuSegment(l.b, u, w) < 0.6 && distanceAuSegment(milieu, u, w) < 0.6);
        expect(long, `${f} : une ligne de rappel longe un trait en ${l.b.x.toFixed(0)}, ${l.b.y.toFixed(0)}`).toEqual([]);
      }
    }
  });

  it('écrit les repères des poteaux de rive à l’extérieur', () => {
    const s = facade(P, 'ouest');
    const o = ouvrage(s);
    const poteaux = textes(s).filter((e) => /^PO/.test(e.texte) && e.ancrage !== 'centre').map(boite);
    expect(poteaux).toHaveLength(2);
    for (const b of poteaux) expect(b.x1 < o.x0 || b.x0 > o.x1).toBe(true);
  });
});

describe('mise en page', () => {
  it('tient dans la fenêtre de dessin, du petit auvent à la halle de seize travées', () => {
    const projets: [string, ProjectParams][] = [
      ...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]),
      ['seize travées', { ...P, grid: { ...P.grid, nBays: 16 } }],
      ['quarante mètres', { ...P, grid: { ...P.grid, span: 40000, eaveHeight: 9000 } }],
      ['petit abri', { ...P, grid: { ...P.grid, nBays: 1, span: 6000, eaveHeight: 3000 } }],
    ];
    for (const [nom, p] of projets) {
      const m = buildProject(p);
      const vues = buildSheets(m, p, buildBom(p, m), runChecks(p, m)).filter((s) => s.id === 'plan' || s.id.startsWith('coupe-') || s.id.startsWith('facade-'));
      for (const s of vues) {
        const { min, max } = fenetreDe(s.format);
        for (const e of s.scene.entities) {
          if (e.layer === 'cadre' || e.layer === 'cartouche') continue;
          for (const q of pointsDe(e)) {
            const dehors = Math.max(min.x - q.x, q.x - max.x, min.y - q.y, q.y - max.y);
            expect(dehors, `${nom} / ${s.id} : ${e.kind} ${e.kind === 'texte' ? e.texte : ''} sort de ${dehors.toFixed(1)} mm`).toBeLessThan(3);
          }
        }
      }
    }
  });
});

function dedans(poly: readonly Pt[], q: Pt): boolean {
  let in_ = false;
  for (const [i, a] of poly.entries()) {
    const b = poly[(i + 1) % poly.length] as Pt;
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) in_ = !in_;
  }
  return in_;
}
