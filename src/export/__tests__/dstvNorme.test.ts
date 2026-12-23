import { describe, expect, it } from 'vitest';
import { percagesDesBarres } from '../../core/build/bolts';
import { buildProject } from '../../core/build/buildProject';
import { getProfile, PROFILES } from '../../core/catalog/index';
import { piecesDeDebit, type PieceDeDebit } from '../../core/drawing/sheets/element';
import type { Hole } from '../../core/geometry/holes';
import { fibreAbscissa, memberFrame, squareCut, type CutPlane, type Member } from '../../core/geometry/member';
import { notch } from '../../core/geometry/notches';
import { sectionOutline } from '../../core/geometry/section';
import { add, cross, dot, length, normalize, scale, sub, v3, type Vec3 } from '../../core/math/vec3';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import { TEMPLATES } from '../../core/model/templates';
import { elementToDstv, lotDstv } from '../dstv';
import { couperFibre, lireNc1, type ContourNc1, type Nc1 } from './lireNc1';

/**
 * LA PIÈCE QUE SORTIRAIT LA MACHINE est celle du modèle.
 *
 * Aucune machine n'a encore lu ces fichiers : le contrôle le plus proche est de
 * les relire avec un lecteur écrit d'après la norme, de rebâtir la pièce et de
 * la superposer à celle du modèle — coupes, trous et contours.
 */

const OPTS = { meta: DEFAULT_PROJECT.meta };
const MODELES = [
  ['le projet par défaut', buildProject(DEFAULT_PROJECT)] as const,
  ...TEMPLATES.map((t) => [t.id, buildProject(t.build())] as const),
];

const nc1 = (e: PieceDeDebit): Nc1 => lireNc1(elementToDstv(e, OPTS) as string);

/** Bornes de la section, dans le repère de la barre. */
function bornes(m: Member): { yMax: number; zMin: number } {
  const c = sectionOutline(getProfile(m.profileId)).outer;
  return { yMax: Math.max(...c.map((q) => q.y)), zMin: Math.min(...c.map((q) => q.z)) };
}

/** Toutes les pièces exportées de tous les exemples. */
function* pieces(): Generator<{ quoi: string; e: PieceDeDebit; nc: Nc1; modele: (typeof MODELES)[number][1] }> {
  for (const [nom, modele] of MODELES) {
    for (const e of piecesDeDebit(modele)) {
      const contenu = elementToDstv(e, OPTS);
      if (contenu !== null) yield { quoi: `${nom}, ${e.membre.mark}`, e, nc: lireNc1(contenu), modele };
    }
  }
}

/* --- Une barre d'essai, posée sur l'axe X, sa hauteur suivant Z --- */

const X = v3(1, 0, 0);
const ORIGINE = v3(0, 0, 0);

/** Coupe dont l'abscisse gagne `a` par mm de largeur et `b` par mm de hauteur. */
const coupe = (s: number, a: number, b: number, sortant: 1 | -1): CutPlane => ({
  point: v3(s, 0, 0),
  normal: normalize(v3(sortant, -sortant * a, -sortant * b)),
});

const trou = (s: number, y: number, z: number, through: 'y' | 'z'): Hole => ({ s, at: { y, z }, d: 18, through, part: 'ame', from: 'essai' });

function barre(profileId: string, L: number, autres: Partial<Member> = {}): PieceDeDebit {
  return {
    quantite: 1,
    membre: {
      id: 'ESSAI',
      role: 'libre',
      profileId,
      grade: 'S275',
      start: ORIGINE,
      end: v3(L, 0, 0),
      up: v3(0, 0, 1),
      mirrored: false,
      cutStart: squareCut(ORIGINE, X, -1),
      cutEnd: squareCut(v3(L, 0, 0), X, 1),
      holes: [],
      notches: [],
      porteur: null,
      mark: 'E1',
      assemblage: 'E1',
      position: 'essai',
      ...autres,
    },
  };
}

/* ================================================================== */

describe('coupes : la pièce rebâtie depuis son fichier est celle du modèle', () => {
  it('part de zéro et finit à la longueur de l’en-tête, sur chaque fibre', () => {
    for (const { quoi, e, nc } of pieces()) {
      const m = e.membre;
      const f = memberFrame(m);
      const { yMax, zMin } = bornes(m);
      const contour = sectionOutline(getProfile(m.profileId)).outer;
      // Ce que la machine déduit de l'en-tête : chaque about, calé sur sa pointe.
      const lues = contour.map((q) => couperFibre(nc, q.z - zMin, yMax - q.y));
      const c0 = -Math.min(...lues.map((q) => q.debut));
      const c1 = nc.longueur - Math.max(...lues.map((q) => q.fin));
      // Ce que dit le modèle, mesuré depuis la pointe de l'about d'origine.
      const debuts = contour.map((q) => fibreAbscissa(f, m.start, m.cutStart, q));
      const fins = contour.map((q) => fibreAbscissa(f, m.start, m.cutEnd, q));
      const zero = Math.min(...debuts);
      expect(nc.longueur, `${quoi} : longueur`).toBeCloseTo(Math.max(...fins) - zero, 1);
      for (const [i, q] of lues.entries()) {
        expect(Math.abs(q.debut + c0 - ((debuts[i] as number) - zero)), `${quoi} : about d'origine`).toBeLessThan(0.05);
        expect(Math.abs(q.fin + c1 - ((fins[i] as number) - zero)), `${quoi} : about d'extrémité`).toBeLessThan(0.05);
      }
    }
  });

  it('compte un angle d’âme dans le sens trigonométrique, vu de face', () => {
    // Plus longue en haut aux deux bouts : +θ à l'origine, −θ à l'extrémité.
    const nc = nc1(barre('IPE 400', 3000, { cutStart: coupe(0, 0, -0.1, -1), cutEnd: coupe(3000, 0, 0.1, 1) }));
    expect(nc.angles.ame).toEqual([5.711, -5.711]);
    expect(nc.angles.semelles).toEqual([0, 0]);
    expect(nc.longueur).toBeCloseTo(3040, 2);
  });

  it('compte un angle de semelle dans le sens trigonométrique, vu de dessous', () => {
    // Plus longue du côté ARRIÈRE à l'extrémité : vue de dessous, l'arrière est en bas.
    const nc = nc1(barre('HEB 300', 2000, { cutEnd: coupe(2000, 0.1, 0, 1) }));
    expect(nc.angles.ame).toEqual([0, 0]);
    expect(nc.angles.semelles).toEqual([0, 5.711]);
    expect(nc.longueur).toBeCloseTo(2015, 2);
  });

  it('n’écrit jamais « -0.000 »', () => {
    for (const { quoi, nc } of pieces()) {
      for (const champ of nc.entete) expect(champ, quoi).not.toMatch(/^-0\.0+$/);
    }
  });
});

describe('perçages : chaque trou du fichier tombe sur celui du modèle', () => {
  it('remis dans l’espace, il a le même axe et le même diamètre', () => {
    for (const { quoi, e, nc, modele } of pieces()) {
      const m = e.membre;
      const f = memberFrame(m);
      const { yMax, zMin } = bornes(m);
      const zero = Math.min(...sectionOutline(getProfile(m.profileId)).outer.map((q) => fibreAbscissa(f, m.start, m.cutStart, q)));
      const restants = percagesDesBarres(modele.members).filter((q) => q.piece === m.id);
      expect(nc.trous.length, `${quoi} : nombre de trous`).toBe(restants.length);
      for (const t of nc.trous) {
        const y = t.face === 'v' ? 0 : yMax - t.y;
        const z = t.face === 'v' ? zMin + t.y : 0;
        const p: Vec3 = add(m.start, add(scale(f.ax, t.x + zero), add(scale(f.ay, y), scale(f.az, z))));
        const axe = t.face === 'v' ? f.ay : f.az;
        const i = restants.findIndex(
          (q) =>
            Math.abs(q.d - t.d) < 0.01 &&
            length(cross(q.axe, axe)) < 1e-6 &&
            length(cross(sub(p, q.centre), axe)) < 0.05 &&
            // La bonne semelle : celle du trou, pas celle d'en face.
            (t.face === 'v' || (t.face === 'o') === dot(sub(q.centre, m.start), f.az) > 0),
        );
        expect(i, `${quoi} : aucun trou du modèle sous ${t.face} ${t.x} ${t.y}`).toBeGreaterThanOrEqual(0);
        restants.splice(i, 1);
      }
    }
  });

  it('mesure une semelle depuis son bord arrière, la haute comme la basse', () => {
    const devant = barre('HEB 300', 2000, { holes: [trou(500, -100, 140, 'z'), trou(500, -100, -140, 'z')] });
    const nc = nc1(devant);
    expect(nc.trous.map((t) => [t.face, t.x, t.y])).toEqual([
      ['o', 500, 250],
      ['u', 500, 250],
    ]);
  });

  it('dit sur quel bord tenir la cote quand le laminé n’est pas à son épaisseur nominale', () => {
    // Profil en I : une panne pose sur sa semelle basse, ses files s'écartent de l'âme.
    const poutre = nc1(barre('HEB 300', 2000, { holes: [trou(500, 0, 30, 'y'), trou(500, 60, 140, 'z')] }));
    expect(poutre.trous.map((t) => [t.face, t.reference])).toEqual([
      ['v', 'u'],
      ['o', 's'],
    ]);
    // Cornière : le talon, en bas de l'aile dressée et devant l'aile couchée.
    const corniere = nc1(barre('L 100x100x10', 500, { holes: [trou(100, 0, 30, 'y'), trou(300, 30, -25, 'z')] }));
    expect(corniere.trous.map((t) => [t.face, t.reference])).toEqual([
      ['v', 'u'],
      ['u', 'o'],
    ]);
  });
});

/* ================================================================== */

/** Aire signée d'un contour dans la vue de sa face, regardée de l'extérieur. */
function aire(c: ContourNc1): number {
  const s = c.points.slice(0, -1).reduce((t, q, i) => {
    const r = c.points[i + 1] as (typeof c.points)[number];
    return t + q.x * r.y - r.x * q.y;
  }, 0);
  // Vue de dessus, l'ordonnée descend : elle part du bord arrière, en haut de la vue.
  return (c.face === 'o' ? -s : s) / 2;
}

/** Règles d'un contour extérieur : fermé, sans point répété, parcouru dans le sens direct. */
function reglesDuContour(c: ContourNc1, quoi: string): void {
  const p = c.points.map((q) => `${q.x} ${q.y}`);
  expect(p[0], `${quoi} : fermé`).toBe(p[p.length - 1]);
  expect(new Set(p).size, `${quoi} : point répété`).toBe(p.length - 1);
  expect(aire(c), `${quoi} : sens`).toBeGreaterThan(0);
}

describe('grugeages : la silhouette de chaque face, bloc AK', () => {
  const solive = barre('IPE 300', 4000, {
    cutEnd: coupe(4000, 0, 0.1, 1),
    notches: [notch(0, 75, 30, 'sup', 'essai')],
  });

  it('décrit l’âme entaillée ET coupée de biais', () => {
    const nc = nc1(solive);
    const v = nc.contours.filter((c) => c.face === 'v');
    expect(v).toHaveLength(1);
    reglesDuContour(v[0] as ContourNc1, 'âme');
    expect(v[0]?.points.map((q) => [q.x, q.y])).toEqual([
      [0, 0],
      [3985, 0],
      [4015, 300],
      [75, 300],
      [75, 270],
      [0, 270],
      [0, 0],
    ]);
  });

  it('raccourcit la semelle emportée, et laisse l’autre à l’en-tête', () => {
    const nc = nc1(solive);
    const o = nc.contours.filter((c) => c.face === 'o');
    expect(o).toHaveLength(1);
    reglesDuContour(o[0] as ContourNc1, 'semelle haute');
    expect(o[0]?.points.map((q) => [q.x, q.y])).toEqual([
      [75, 0],
      [75, 150],
      [4015, 150],
      [4015, 0],
      [75, 0],
    ]);
    expect(nc.contours.some((c) => c.face === 'u')).toBe(false);
  });

  it('va jusqu’à la pointe quand le grugeage part d’un about de biais', () => {
    // Plus longue en haut : la pointe est 15 mm devant l'axe, et part avec l'entaille.
    const nc = nc1(barre('IPE 300', 4000, { cutStart: coupe(0, 0, -0.1, -1), notches: [notch(0, 75, 30, 'sup', 'essai')] }));
    const v = nc.contours.find((c) => c.face === 'v') as ContourNc1;
    reglesDuContour(v, 'âme');
    expect(v.points.map((q) => [q.x, q.y])).toEqual([
      [30, 0],
      [4015, 0],
      [4015, 300],
      [90, 300],
      [90, 270],
      [3, 270],
      [30, 0],
    ]);
  });

  it('partage une semelle en deux tronçons quand l’entaille est au milieu', () => {
    const nc = nc1(barre('IPE 300', 4000, { notches: [notch(1000, 1200, 40, 'inf', 'essai')] }));
    const u = nc.contours.filter((c) => c.face === 'u');
    expect(u.map((c) => [Math.min(...c.points.map((q) => q.x)), Math.max(...c.points.map((q) => q.x))])).toEqual([
      [0, 1000],
      [1200, 4000],
    ]);
    for (const c of nc.contours) reglesDuContour(c, c.face);
  });

  it('entaille le bord d’une semelle du bon côté', () => {
    // « droite » est l'arrière (y max) : la semelle y perd ses 40 premiers millimètres.
    const nc = nc1(barre('HEB 300', 2000, { notches: [notch(0, 100, 40, 'droite', 'essai')] }));
    expect(nc.contours.map((c) => c.face)).toEqual(['o', 'u']);
    for (const c of nc.contours) {
      reglesDuContour(c, c.face);
      expect(new Set(c.points.map((q) => `${q.x} ${q.y}`))).toEqual(new Set(['0 40', '100 40', '100 0', '2000 0', '2000 300', '0 300']));
    }
  });

  it('n’écrit aucun contour pour une pièce que l’en-tête décrit entièrement', () => {
    expect(nc1(barre('IPE 300', 4000, { cutEnd: coupe(4000, 0, 0.1, 1) })).contours).toHaveLength(0);
  });
});

/* ================================================================== */

describe('formes de profil', () => {
  it('décrit un plat comme une tôle, percée dans sa face', () => {
    const plat = barre('Plat 100x10', 800, { cutEnd: coupe(800, 0.1, 0, 1), holes: [trou(50, 20, 0, 'z')] });
    const nc = nc1(plat);
    expect(nc.entete[7]).toBe('B');
    // La « hauteur » d'une tôle est sa largeur ; son épaisseur se lit au rang de l'âme.
    expect([nc.hauteur, nc.largeur, Number(nc.entete[11]), Number(nc.entete[12])]).toEqual([100, 0, 0, 10]);
    expect(nc.trous.map((t) => [t.face, t.x, t.y])).toEqual([['v', 50, 70]]);
    expect(nc.angles).toEqual({ ame: [0, -5.711], semelles: [0, 0] });
  });

  it('porte le congé d’une cornière, que la perceuse évite', () => {
    const nc = nc1(barre('L 100x100x10', 500));
    expect(Number(nc.entete[13])).toBe((getProfile('L 100x100x10') as { r: number }).r);
  });

  it('dit pourquoi un repère est écarté : ce n’est pas toujours la faute du format', () => {
    const raison = (id: string): string | undefined => lotDstv([barre(id, 1000)], OPTS).ecartes[0]?.raison;
    expect(raison('Rond Ø16')).toMatch(/filet/);
    const panne = PROFILES.find((p) => p.shape === 'Z');
    expect(raison((panne as { id: string }).id)).toMatch(/fabricant/);
  });
});

describe('tubes fendus', () => {
  it('écrit la fente dans l’en-tête : aucun bloc du fichier ne la décrit', () => {
    const e = piecesDeDebit(MODELES[0]![1]).find((q) => (q.membre.fentes ?? []).length > 0) as PieceDeDebit;
    const f = (e.membre.fentes ?? [])[0]!;
    const textes = nc1(e).entete.slice(20);
    expect(textes.join(' ')).toMatch(/FENTE/);
    expect(textes.join(' ')).toContain(`${Math.round(f.longueur)}`);
  });

  it('les nomme dans le lot, pour que personne ne les croie finis', () => {
    const lot = lotDstv(piecesDeDebit(MODELES[0]![1]), OPTS);
    expect(lot.aFinir.map((x) => x.mark)).toEqual(expect.arrayContaining(['CV1', 'CV2']));
    for (const x of lot.aFinir) expect(x.raison).toMatch(/fente/i);
  });
});
