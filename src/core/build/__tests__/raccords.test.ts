import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { cutAngleDeg, cutLengths, fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import { add, dot, scale, sub, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { rafterLength } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { getTemplate } from '../../model/templates';
import { isValid, validateProject } from '../../model/validate';
import { listerBoulons } from '../bolts';
import { buildProject } from '../buildProject';
import { controler } from '../controle';
import { contourJarret } from '../jarret';
import { positionDuRaccord } from '../raccord';
import type { Plate, StructuralModel } from '../types';

/**
 * JOINT DE CONTINUITÉ — une traverse livrée en deux tronçons.
 *
 * ⚠ Le joint tenait par deux éclisses d'âme, posées à mi-rampant quoi qu'il s'y trouve :
 * sous une échantignolle, au droit d'un potelet, dans l'attache de la poutre au vent. Rien ne
 * l'assemblait dans les semelles, qui portent le moment, et rien ne le vérifiait.
 */
type Raccord = ProjectParams['connections']['splice'];

const enDeux = (p: ProjectParams, r: Partial<Raccord> = {}): ProjectParams => ({
  ...p,
  connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true, ...r } },
});

const D = DEFAULT_PROJECT;
const P = enDeux(D);
const M = buildProject(P);
const barre = (m: StructuralModel, id: string): Member => m.members.find((x) => x.id === id) as Member;
const tole = (m: StructuralModel, id: string): Plate => m.plates.find((x) => x.id === id) as Plate;
const traverses = (m: StructuralModel): Member[] => m.members.filter((x) => x.role === 'traverse');
const raccords = (m: StructuralModel): Plate[] => m.plates.filter((x) => x.id.endsWith('-PLR'));

describe('joint de continuité de la traverse', () => {
  it('se referme par deux platines boulonnées l’une sur l’autre, chacune soudée sur son tronçon', () => {
    // 6 portiques × 2 versants × 2 tronçons.
    expect(raccords(M)).toHaveLength(24);
    for (const pl of raccords(M)) {
      expect(pl.kind).toBe('platine-about');
      const autre = tole(M, pl.pairedWith as string);
      expect(autre.pairedWith).toBe(pl.id);
      expect(pl.id).toBe(`${pl.porteur}-PLR`);
      // Face contre face, dans le prolongement l'une de l'autre.
      const porteur = barre(M, pl.porteur as string);
      const ecart = sub(autre.origin, pl.origin);
      expect(Math.abs(dot(ecart, memberFrame(porteur).ax))).toBeCloseTo(P.connections.splice.thickness, 6);
      expect(Math.hypot(ecart.x, ecart.y, ecart.z)).toBeCloseTo(P.connections.splice.thickness, 6);
      // Deux semelles et l'âme.
      expect(M.welds.filter((w) => w.between.includes(pl.id)).map((w) => w.between[0])).toEqual(Array(3).fill(porteur.id));
    }
    // Rien à percer dans les traverses : tout passe par les platines.
    expect(traverses(M).flatMap((m) => m.holes)).toEqual([]);
  });

  it('arrête chaque tronçon à une épaisseur de platine du joint, scié d’équerre', () => {
    const [bas, haut] = [barre(M, '0-TGa'), barre(M, '0-TGb')];
    expect(cutAngleDeg(bas, 'end')).toBe(0);
    expect(cutAngleDeg(haut, 'start')).toBe(0);
    const axe = { y: 0, z: 0 };
    const [fb, fh] = [memberFrame(bas), memberFrame(haut)];
    const finDuBas = add(bas.start, scale(fb.ax, fibreAbscissa(fb, bas.start, bas.cutEnd, axe)));
    const debutDuHaut = add(haut.start, scale(fh.ax, fibreAbscissa(fh, haut.start, haut.cutStart, axe)));
    const entre = sub(debutDuHaut, finDuBas);
    expect(Math.hypot(entre.x, entre.y, entre.z)).toBeCloseTo(2 * P.connections.splice.thickness, 6);

    const entiere = barre(buildProject(D), '0-TG');
    expect(cutLengths(bas).axis + cutLengths(haut).axis + 2 * P.connections.splice.thickness).toBeCloseTo(cutLengths(entiere).axis, 6);
  });

  it('affleure le dessus de la traverse et ne déborde que dessous', () => {
    const pr = getProfile(P.frame.rafterProfile);
    for (const pl of raccords(M)) {
      const m = barre(M, pl.porteur as string);
      const zs = pl.outline.map((q) => dot(sub(add(pl.origin, scale(pl.v, q.z)), m.start), memberFrame(m).az));
      expect(Math.max(...zs)).toBeCloseTo(pr.h / 2, 6);
      expect(Math.min(...zs)).toBeLessThanOrEqual(-pr.h / 2 - P.connections.splice.overhang);
      expect(Math.min(...zs)).toBeGreaterThan(-pr.h / 2 - P.connections.splice.overhang - 1.001);
    }
  });

  it('se commande au diamètre et à la classe du joint, chaque boulon une seule fois', () => {
    const m = buildProject(enDeux(D, { bolt: { d: 24, cls: '8.8' }, rows: 3 }));
    const boulons = listerBoulons(m.members, m.plates).filter((b) => b.reglage === 'splice');
    expect(boulons).toHaveLength(12 * 3 * 2);
    expect(new Set(boulons.map((b) => b.usage))).toEqual(new Set(['joints de traverses']));
    expect(new Set(boulons.map((b) => b.d))).toEqual(new Set([26]));
    expect(new Set(boulons.map((b) => b.grip))).toEqual(new Set([2 * P.connections.splice.thickness]));
    // Le faîtage garde les siens.
    expect(listerBoulons(m.members, m.plates).filter((b) => b.reglage === 'ridge')).toHaveLength(6 * 4 * 2);
  });

  it('nomme tronçon bas celui de l’égout, des deux côtés du faîtage', () => {
    for (const m of traverses(M)) {
      const auJoint = raccords(M).find((pl) => pl.porteur === m.id) as Plate;
      const milieu = (m.start.z + m.end.z) / 2;
      expect(m.position, m.id).toContain(milieu < auJoint.origin.z ? '(tronçon bas)' : '(tronçon haut)');
    }
  });

  it('coupe aussi en deux la traverse d’un toit à une seule pente', () => {
    // ⚠ L'interrupteur y a longtemps été sans effet : la traverse, la plus longue de toutes
    // puisqu'elle franchit la portée d'un seul jet, restait d'une pièce sans que rien ne le dise.
    const auvent = getTemplate('auvent-monopente')!.build();
    const m = buildProject(enDeux(auvent));
    const entieres = traverses(buildProject(auvent));
    expect(traverses(m)).toHaveLength(2 * entieres.length);
    expect(raccords(m)).toHaveLength(2 * entieres.length);
    const longueur = (l: readonly Member[]): number => l.reduce((t, x) => t + cutLengths(x).axis, 0);
    expect(longueur(traverses(m)) + 2 * entieres.length * auvent.connections.splice.thickness).toBeCloseTo(longueur(entieres), 6);
  });

  it('donne deux repères aux deux tronçons, les mêmes sur les deux versants', () => {
    expect(barre(M, '2-TGa').mark).not.toBe(barre(M, '2-TGb').mark);
    expect(barre(M, '2-TGa').mark).toBe(barre(M, '2-TDb').mark);
    expect(barre(M, '2-TGb').mark).toBe(barre(M, '2-TDa').mark);
  });
});

/* ================================================================== */
/* La place du joint                                                   */
/* ================================================================== */

/** Abscisse d'un point sur la barre, comptée le long de son axe (mm). */
const abscisse = (m: Member, q: Vec3): number => dot(sub(q, m.start), memberFrame(m).ax);

/**
 * Place laissée de part et d'autre du joint, suivant la traverse, avant la première pièce
 * posée ou soudée dessus : échantignolle, gousset, jarret, platine, tête de potelet.
 */
function placeAuJoint(m: StructuralModel): { portique: string; place: number; contre: string }[] {
  return raccords(m).map((pl) => {
    const t = barre(m, pl.porteur as string);
    const autre = barre(m, tole(m, pl.pairedWith as string).porteur as string);
    const joint = abscisse(t, scale(add(pl.origin, tole(m, pl.pairedWith as string).origin), 0.5));
    const surLaTraverse = new Set([t.id, autre.id]);
    const pres = (nom: string, points: readonly Vec3[]): { nom: string; d: number } => {
      const s = points.map((q) => abscisse(t, q) - joint);
      return { nom, d: Math.min(...s) <= 0 && Math.max(...s) >= 0 ? 0 : Math.min(...s.map(Math.abs)) };
    };
    const voisins = [
      ...m.plates
        .filter((x) => surLaTraverse.has(x.porteur ?? '') && !x.id.endsWith('-PLR'))
        .map((x) => pres(x.id, x.outline.map((q) => add(x.origin, add(scale(x.u, q.y), scale(x.v, q.z)))))),
      ...m.members
        .filter((x) => surLaTraverse.has(x.porteur ?? ''))
        .map((x) => {
          const f = memberFrame(x);
          const pr = getProfile(x.profileId);
          return pres(x.id, [x.start, x.end].flatMap((q) => [-1, 1].flatMap((i) => [-1, 1].map((k) => add(q, add(scale(f.ay, (i * pr.b) / 2), scale(f.az, (k * pr.h) / 2)))))));
        }),
      ...m.members
        .filter((x) => x.role === 'potelet' && Math.abs(x.end.x - t.start.x) < 200)
        .map((x) => {
          const pr = getProfile(x.profileId);
          return pres(x.id, [-1, 1].map((k) => ({ ...x.end, y: x.end.y + (k * Math.max(pr.b, pr.h)) / 2 })));
        }),
      ...m.haunches
        .filter((h) => surLaTraverse.has(h.porteur ?? ''))
        .map((h) => {
          const c = contourJarret(h);
          return pres(h.id, [c.haut, c.bas, c.pointe]);
        }),
    ].sort((a, b) => a.d - b.d);
    return { portique: pl.id, place: voisins[0]?.d ?? Infinity, contre: voisins[0]?.nom ?? '' };
  });
}

const avec = (p: ProjectParams, change: (d: ProjectParams) => ProjectParams): ProjectParams => change(structuredClone(p));
const BATIMENTS: [string, ProjectParams][] = [
  ['bâtiment par défaut', P],
  ['cinq potelets', enDeux(avec(D, (d) => ({ ...d, secondary: { ...d.secondary, gablePosts: { ...d.secondary.gablePosts, mode: 'nombre', count: 5 } } })))],
  ['poutre au vent en K', enDeux(avec(D, (d) => ({ ...d, bracing: { ...d.bracing, roof: { ...d.bracing.roof, enabled: true, shape: 'k' } } })))],
  ['pannes tous les mètres', enDeux(avec(D, (d) => ({ ...d, secondary: { ...d.secondary, purlins: { ...d.secondary.purlins, mode: 'entraxe', spacing: 1000 } } })))],
  ['joint demandé dans le jarret', enDeux(D, { position: 20 })],
  ['joint demandé près du faîtage', enDeux(D, { position: 80 })],
  ['versants inégaux', enDeux(avec(D, (d) => ({ ...d, grid: { ...d.grid, asymmetric: true, slope: 8, slopeRight: 20 } })))],
  ['une seule pente', enDeux(getTemplate('auvent-monopente')!.build())],
  ...(['croix', 'k', 'diagonale'] as const).map((shape): [string, ProjectParams] => [
    `grand versant, poutre au vent en panneaux (${shape})`,
    enDeux({
      ...D,
      grid: { ...D.grid, span: 52_000, nBays: 2 },
      frame: { ...D.frame, columnProfile: 'HEB 300', rafterProfile: 'IPE 600', haunch: { enabled: true, length: 4000, depth: 1150 } },
      bracing: { ...D.bracing, roof: { ...D.bracing.roof, shape } },
    }),
  ]),
  ['hangar agricole', enDeux(getTemplate('hangar-agricole')!.build())],
  ['bâtiment industriel', enDeux(getTemplate('batiment-industriel')!.build())],
];

describe('sur un toit presque plat', () => {
  // ⚠ À moins d'un demi-degré, les deux traverses paraissent dans le prolongement l'une de l'autre.
  const plat = (p: ProjectParams): StructuralModel => buildProject({ ...p, grid: { ...p.grid, slope: 0.3 } });

  it('ne prend pas le faîtage pour un joint', () => {
    expect(raccords(plat(D))).toEqual([]);
    expect(raccords(plat(P))).toHaveLength(24);
    expect(new Set(raccords(plat(P)).map((x) => x.id)).size).toBe(24);
  });
});

describe('la place du joint', () => {
  it.each(BATIMENTS)('%s : la clé passe des deux côtés, loin de toute autre pièce', (_nom, p) => {
    // De quoi tourner une clé derrière chaque platine : son épaisseur, puis trois diamètres.
    const mini = p.connections.splice.thickness + 3 * p.connections.splice.bolt.d;
    const places = placeAuJoint(buildProject(p));
    expect(places).toHaveLength(2 * (p.grid.nBays + 1) * (p.grid.roofType === 'monopente' ? 1 : 2));
    const serres = places.filter((x) => x.place < mini);
    expect(serres.map((x) => `${x.portique} à ${Math.round(x.place)} mm de ${x.contre}`)).toEqual([]);
  });

  it('sur quarante bâtiments tirés au sort, une clé passe toujours', () => {
    let graine = 7;
    const parmi = <T,>(l: readonly T[]): T => {
      graine = (graine * 16807) % 2147483647;
      return l[Math.floor((graine / 2147483647) * l.length)] as T;
    };
    const serres: string[] = [];
    let n = 0;
    while (n < 40) {
      const span = parmi([10_000, 15_000, 20_000, 30_000]);
      const profil = span <= 10_000 ? 'IPE 240' : span <= 20_000 ? 'IPE 400' : 'IPE 550';
      const h = getProfile(profil).h;
      const p = enDeux(
        {
          ...D,
          grid: { ...D.grid, span, roofType: parmi(['bipente', 'monopente']), slope: parmi([5, 15, 30]), baySpacing: parmi([4000, 6000, 7500]), nBays: 2 },
          frame: {
            ...D.frame,
            rafterProfile: profil,
            columnProfile: profil,
            haunch: { enabled: parmi([true, false]), length: Math.round(span * 0.08), depth: Math.round(h * 1.9) },
            ridgeHaunch: { enabled: parmi([true, false]), length: Math.round(span * 0.05), depth: Math.round(h * 1.6) },
          },
          secondary: {
            ...D.secondary,
            purlins: { ...D.secondary.purlins, spacing: parmi([900, 1500, 2400]), profile: parmi(['IPE 160', 'Z 200x2.0']) },
            gablePosts: { ...D.secondary.gablePosts, count: parmi([1, 2, 3, 4, 5]) },
          },
          bracing: { ...D.bracing, roof: { ...D.bracing.roof, shape: parmi(['k', 'croix', 'diagonale']), profile: parmi(['CHS 60.3x4', 'CHS 139.7x5']) } },
        },
        { position: parmi([20, 35, 50, 65, 80]), bolt: { d: parmi([16, 24]), cls: '10.9' } },
      );
      if (!isValid(validateProject(p))) continue;
      n++;
      const mini = p.connections.splice.thickness + 3 * p.connections.splice.bolt.d;
      serres.push(...placeAuJoint(buildProject(p)).filter((x) => x.place < mini).map((x) => `n° ${n}, ${x.portique} à ${Math.round(x.place)} mm de ${x.contre}`));
    }
    expect(serres).toEqual([]);
  });

  it('se dit quand elle n’existe pas : le contrôle du modèle le signale au bon champ', () => {
    const serre = (p: ProjectParams): string[] => controler(p).filter((i) => i.path === 'connections.splice.position').map((i) => `${i.level} : ${i.message}`);
    const pannesTous = (spacing: number): ProjectParams => ({ ...P, secondary: { ...P.secondary, purlins: { ...P.secondary.purlins, spacing } } });
    expect(serre(pannesTous(1800))).toEqual([]);
    expect(serre(pannesTous(350))).toEqual([
      expect.stringMatching(/^avertissement : Aucune place entre les pannes, les potelets et les attaches pour serrer les boulons du joint de traverse/),
    ]);
    // Livrée d'une pièce, elle n'a pas de joint à placer.
    expect(serre({ ...pannesTous(350), connections: D.connections })).toEqual([]);
  });

  it('tombe sous le jarret quand il n’y a de place nulle part : le genou garde alors ses platines', () => {
    // Portée de 9 m, jarrets de 3,90 m. Le contrôle le signale ; le jarret, à cheval sur deux tronçons, ne se perd pas.
    const court = { ...D, grid: { ...D.grid, span: 9000 }, frame: { ...D.frame, haunch: { ...D.frame.haunch, length: 3900 } } };
    expect(controler(enDeux(court)).map((i) => i.path)).toContain('connections.splice.position');
    const [entier, coupe] = [buildProject(court), buildProject(enDeux(court))];
    for (const id of ['0-PG-PLA', '0-PD-PLA']) expect(tole(coupe, id).outline, id).toEqual(tole(entier, id).outline);
  });

  it('se fait là où on le demande quand rien ne s’y trouve', () => {
    const L = rafterLength(D.grid, 'gauche');
    // À 40 %, entre deux pannes et loin des potelets : au centimètre.
    expect(positionDuRaccord(enDeux(D, { position: 40 }), 'gauche')).toBe(Math.round((0.4 * L) / 10) * 10);
  });

  it('laisse la poutre au vent en K sur le seul tronçon où tombe son nœud', () => {
    // ⚠ À moins de 300 mm du joint, un des deux tubes s'attachait au bout de l'autre tronçon.
    const enK = { ...D, bracing: { ...D.bracing, roof: { ...D.bracing.roof, shape: 'k' as const } } };
    const goussets = (p: ProjectParams): number[] => {
      const m = buildProject(p);
      return m.plates.filter((x) => x.kind === 'gousset-cv' && barre(m, x.porteur as string).role === 'traverse').map((x) => x.holes.length);
    };
    expect(goussets(enDeux(enK)).sort()).toEqual(goussets(enK).sort());
  });

  it('va sinon au plus près : ici, juste avant la panne et le potelet de mi-rampant', () => {
    const L = rafterLength(D.grid, 'gauche');
    const joint = positionDuRaccord(P, 'gauche');
    expect(joint).toBeLessThan(L / 2);
    expect(joint).toBeGreaterThan(L / 2 - 300);
    const m = barre(M, '2-TGa');
    expect(Math.hypot(m.end.y - m.start.y, m.end.z - m.start.z)).toBeCloseTo(joint, 6);
  });

  it('au même endroit des deux côtés et sur toutes les files, pignons compris', () => {
    const longueur = (m: Member): number => Math.round(cutLengths(m).axis * 10) / 10;
    expect(positionDuRaccord(P, 'droite')).toBe(positionDuRaccord(P, 'gauche'));
    const bas = traverses(M).filter((m) => m.position.endsWith('(tronçon bas)'));
    expect(bas).toHaveLength(12);
    expect(new Set(bas.map(longueur)).size).toBe(1);
  });
});
