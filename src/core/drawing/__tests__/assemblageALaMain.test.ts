import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { auCoeur, contient } from '../../geometry/polygone';
import type { Pt2 } from '../../geometry/section';
import type { Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import { piecesALaMain, type Retouches3d, type ToleLibre } from '../../model/retouches3d';
import { TEMPLATES } from '../../model/templates';
import { bordDeTole, enveloppeConvexe } from '../bord';
import { aireDe } from '../geometrie2d';
import { pt, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { buildSheets } from '../buildSheets';
import { planDeVues } from '../sheets/coupes';
import { elementsAFabriquer, implantations, type ElementFabrication } from '../sheets/element';
import { sheetFabrication } from '../sheets/fabrication';

/**
 * CE QUE LA MAIN A POSÉ, SUR LE PLAN D'ASSEMBLAGE.
 *
 * ⚠ Les pièces du générateur sont des rectangles, posés toujours pareil : le plan pouvait
 * les résumer. Une équerre dessinée à la main y sortait en trapèze, sans vue qui dise son
 * sens, ou rangée « idem » avec une autre qui ne lui ressemblait pas.
 */

const [X, Y, Z]: Vec3[] = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }];
const EN_L: Pt2[] = [{ y: 0, z: 0 }, { y: 300, z: 0 }, { y: 300, z: 80 }, { y: 80, z: 80 }, { y: 80, z: 400 }, { y: 0, z: 400 }];
/** Du nu de l'âme de l'IPE 400, et posée dessus. */
const NU = 4.3;

const tole = (id: string, x: Partial<ToleLibre>): ToleLibre => ({
  id, nature: 'libre', nuance: 'S235', epaisseur: 12, contour: EN_L, trous: [], porteur: '2-PG',
  origine: { x: 2000, y: 0, z: 200 }, u: Z as Vec3, v: X as Vec3, libelle: 'Équerre', ...x,
});

const poteau = (retouches: Partial<Retouches3d>): { e: ElementFabrication; planche: Sheet; aLaMain: ReadonlySet<string> } => {
  const p = { ...D, retouches3d: { ...D.retouches3d, ...retouches } };
  const e = elementsAFabriquer(buildProject(p)).find((x) => x.membre.id === '2-PG') as ElementFabrication;
  const aLaMain = piecesALaMain(p.retouches3d);
  return { e, aLaMain, planche: sheetFabrication(e, { page: 1, total: 1, meta: p.meta, finition: p.finition, aLaMain }) };
};
const textes = (s: Sheet): string[] => s.scene.entities.flatMap((x) => (x.kind === 'texte' ? [x.texte] : []));
const titres = (s: Sheet): string[] => textes(s).filter((t) => /^(VUE|COUPE) [A-Z]/.test(t) && !/^VUE DE/.test(t));
const contours = (s: Sheet): (readonly Pt[])[] => s.scene.entities.flatMap((x) => (x.kind === 'polyligne' && x.fermee ? [x.points] : []));
/** Contours du dessin qui ont la forme de l'équerre, à l'échelle donnée. */
const equerres = (s: Sheet, echelle: number): (readonly Pt[])[] =>
  contours(s).filter((l) => l.length === EN_L.length && Math.abs(Math.abs(aireDe(l)) * echelle ** 2 - (300 * 80 + 80 * 320)) < 1);

describe('le bord d’une tôle projetée', () => {
  const L = EN_L.map((q) => pt(q.y, q.z));
  const decalee = (dx: number, dy: number): [Pt[], Pt[]] => [L, L.map((q) => pt(q.x + dx, q.y + dy))];

  it('garde son encoche de face, et se lit comme un plat par la tranche', () => {
    expect(bordDeTole(decalee(0, 0))).toEqual(L);
    expect(aireDe(enveloppeConvexe(L))).toBeGreaterThan(1.5 * aireDe(L));
    const tranche = L.map((q) => pt(0, q.y));
    expect(aireDe(bordDeTole([tranche, tranche.map((q) => pt(12, q.y))]))).toBeCloseTo(12 * 400);
  });

  it('suit l’enveloppe quand rien n’y rentre', () => {
    const carre = [pt(0, 0), pt(100, 0), pt(100, 100), pt(0, 100)];
    expect(aireDe(bordDeTole([carre, carre.map((q) => pt(q.x + 5, q.y))]))).toBeCloseTo(105 * 100);
  });

  it('se désigne dans le métal, jamais dans l’encoche', () => {
    const vise = { y: 200, z: 250 };
    expect(contient(EN_L, vise)).toBe(false);
    expect(contient(EN_L, auCoeur(EN_L, vise))).toBe(true);
    expect(auCoeur(EN_L, { y: 40, z: 200 })).toEqual({ y: 40, z: 200 });
  });
});

describe('une équerre posée à la main sur un poteau', () => {
  const DE_FACE = tole('T1', {});
  const EN_TRAVERS = tole('T2', { origine: { x: 3500, y: NU, z: -180 }, u: Y as Vec3, v: Z as Vec3 });

  it('montre sa vraie forme en élévation, et dans sa coupe quand elle est en travers', () => {
    const { planche } = poteau({ tolesLibres: [DE_FACE, EN_TRAVERS] });
    // L'élévation au 1:20, et sa coupe au 1:10 : la feuille en a la place.
    expect(planche.echelle).toBe(20);
    expect(equerres(planche, 20)).toHaveLength(1);
    expect(equerres(planche, 10)).toHaveLength(1);
    expect(titres(planche).filter((t) => t.includes('TO1'))).toEqual(['VUE B — TO1 — 1:10']);
  });

  it('se cote au milieu de ce qu’elle occupe sur la barre', () => {
    const { e, planche } = poteau({ tolesLibres: [DE_FACE] });
    // De 2 000 à 2 400 : la moyenne de ses six sommets tombait à 2 160.
    expect(implantations(e).find((x) => x.pl.id === 'TOLE-T1')?.depuisAbout).toBeCloseTo(2200, 3);
    expect(textes(planche)).toContain('2200');
  });

  it('se voit du dessus quand elle y est à plat, ses trous et sa place en travers avec elle', () => {
    const plat = { origine: { x: 2600, y: -40, z: 206 }, u: X as Vec3, v: Y as Vec3 };
    const contour = [{ y: 0, z: 0 }, { y: 200, z: 0 }, { y: 260, z: 50 }, { y: 200, z: 100 }, { y: 0, z: 100 }];
    const sans = poteau({ tolesLibres: [tole('T1', { ...plat, contour })] }).planche;
    const avec = poteau({ tolesLibres: [tole('T1', { ...plat, contour, trous: [{ at: { y: 60, z: 50 }, d: 22 }] })] }).planche;
    const cercles = (s: Sheet): number => s.scene.entities.filter((x) => x.kind === 'cercle' && x.layer === 'contour').length;
    expect(textes(avec)).toContain('VUE DE DESSUS — 1:20');
    expect(cercles(avec)).toBeGreaterThan(cercles(sans));
    // De −40 à +60 de l'axe.
    expect(textes(avec)).toEqual(expect.arrayContaining(['40', '60']));
  });
});

describe('une pièce redessinée ne passe pas pour une autre', () => {
  const goussets = [150, 200, 250, 300, 350].map((l, i) =>
    tole(`T${i + 1}`, {
      contour: [{ y: 0, z: 0 }, { y: l, z: 0 }, { y: l, z: 80 }, { y: 80, z: 300 }, { y: 0, z: 300 }],
      origine: { x: 1500 + 700 * i, y: NU, z: -150 }, u: Y as Vec3, v: Z as Vec3,
    }));

  it('cinq goussets différents ont chacun leur coupe, et la planche s’agrandit pour qu’on les lise', () => {
    const { planche } = poteau({ tolesLibres: goussets });
    const l = titres(planche).filter((t) => t.includes('TO'));
    expect(l).toHaveLength(5);
    expect(l.filter((t) => t.includes('idem'))).toEqual([]);
    for (const t of titres(planche)) expect(Number(/1:(\d+)$/.exec(t)?.[1]), t).toBeLessThanOrEqual(20);
    expect(planche.format).not.toBe('A3');
  });

  it('un raidisseur encoché, face à un autre qui ne l’est pas, a la sienne', () => {
    const { e, aLaMain } = poteau({ toles: { '2-PG-RDBa': { contour: [{ y: -40, z: -186 }, { y: 40, z: -186 }, { y: 40, z: 0 }, { y: 0, z: 0 }, { y: 0, z: 186 }, { y: -40, z: 186 }] } } });
    const vues = planDeVues(e, aLaMain).coupes.filter((c) => c.objet.kind === 'tole' && c.objet.pl.kind === 'raidisseur');
    expect(new Map(vues.map((c) => [c.repere, c.idem]))).toEqual(new Map([['RD1', []], ['RD2', []]]));
  });

  it('la même tôle posée autrement a la sienne aussi', () => {
    const [a, b] = [tole('T1', { origine: { x: 2000, y: NU, z: -180 }, u: Y as Vec3, v: Z as Vec3 }), tole('T2', { origine: { x: 3500, y: NU, z: -60 }, u: Y as Vec3, v: Z as Vec3 })];
    const { e, aLaMain } = poteau({ tolesLibres: [a, b] });
    expect(planDeVues(e, aLaMain).coupes.filter((c) => c.repere === 'TO1')).toHaveLength(2);
  });
});

describe('la gamme et le plan parlent de la même coupe', () => {
  // La ferme a des équerres de lisse entre les semelles du poteau : cachées, elles ont leur coupe.
  const ferme = TEMPLATES.find((t) => t.id === 'ferme-treillis')!.build();
  const equerresDe = (retouches: Partial<Retouches3d>): { plan: string[]; gamme: string[] } => {
    const p = { ...ferme, retouches3d: { ...ferme.retouches3d, ...retouches } };
    const m = buildProject(p);
    const repere = elementsAFabriquer(m).find((e) => e.membre.id === '0-PG')!.repere;
    const planches = buildSheets(m, p);
    const [plan, gammes] = [planches.find((s) => s.id === `fabrication-${repere}`)!, planches.filter((s) => s.id.startsWith('gammes'))];
    const lignes = gammes.flatMap(textes);
    const debut = lignes.findIndex((t) => t.startsWith(`Assemblage ${repere} `));
    const fin = lignes.findIndex((t, i) => i > debut && t.startsWith('Assemblage '));
    return {
      plan: titres(plan).filter((t) => t.includes('EQ1')),
      gamme: lignes.slice(debut, fin < 0 ? undefined : fin).filter((t) => /^— EQ1 × .*implantées/.test(t)),
    };
  };
  const nommee = ({ plan, gamme }: { plan: string[]; gamme: string[] }): void => {
    expect(plan).toHaveLength(1);
    expect(gamme).toHaveLength(1);
    expect(gamme[0]).toContain(`coupe ${/^COUPE (\S+)/.exec(plan[0]!)![1]}`);
  };

  it('sans retouche', () => nommee(equerresDe({})));

  // Les coupes se nomment du pied vers la tête : trois goussets différents sous la première équerre.
  it('et quand des goussets posés à la main ont pris chacun une lettre avant elle', () => {
    const gousset = (id: string, l: number, x: number): ToleLibre => tole(id, {
      porteur: '0-PG', contour: [{ y: 0, z: 0 }, { y: l, z: 0 }, { y: l, z: 60 }, { y: 0, z: 200 }],
      origine: { x, y: NU, z: -100 }, u: Y as Vec3, v: Z as Vec3,
    });
    nommee(equerresDe({ tolesLibres: [gousset('T1', 60, 300), gousset('T2', 80, 500), gousset('T3', 70, 700)] }));
  });
});

describe('le format de la planche', () => {
  const halle = TEMPLATES.find((t) => t.id === 'batiment-industriel')!.build();

  it('reste l’A3 du dossier, sauf pour une traverse de vingt-cinq mètres qui y sortait au 1:200', () => {
    const p = { ...halle, grid: { ...halle.grid, roofType: 'monopente' as const } };
    const planches = elementsAFabriquer(buildProject(p)).map((e) => sheetFabrication(e, { page: 1, total: 1, meta: p.meta, finition: p.finition }));
    for (const s of planches) expect(s.echelle, s.id).toBeLessThanOrEqual(100);
    const agrandies = planches.filter((s) => s.format !== 'A3');
    expect(agrandies.length).toBeGreaterThan(0);
    for (const s of agrandies) expect([s.id.slice(0, 14), s.format]).toEqual(['fabrication-TR', 'A2']);
  });
});
