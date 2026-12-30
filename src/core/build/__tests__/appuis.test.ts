import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { contourJarret } from '../../geometry/jarret';
import { memberFrame, type Member } from '../../geometry/member';
import { add, cross, distance, dot, normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ToleLibre } from '../../model/retouches3d';
import { buildProject } from '../buildProject';
import { appuiEntre, coiffe, type Appui, type BordSoude, type PieceSoudee } from '../connections/appuis';
import { longueurAxe, plateFrame, rectangle } from '../connections/geom';
import { brinsAPlat, cordonEntre } from '../connections/soudures';
import { piece, projetsDEpreuve, retoucher } from '../retouches/__tests__/outils';
import type { Plate, StructuralModel } from '../types';

/**
 * PAR OÙ DEUX PIÈCES SE TOUCHENT — lu sur les pièces en place, pour les tôles que le
 * générateur a posées comme pour celles que la main a déplacées ou retaillées.
 */

const TRAVERSE = '3-TG';
const IPE = getProfile('IPE 360');
if (IPE.shape !== 'I') throw new Error('profil');
const X = v3(1, 0, 0);
const Y = v3(0, 1, 0);
const Z = v3(0, 0, 1);

/** Une tôle sur la traverse, à trois mètres de son origine : place et axes dans le repère de la barre. */
const plaque = (extra: Partial<ToleLibre>): ToleLibre => ({
  id: 'A',
  nature: 'libre',
  nuance: 'S235',
  epaisseur: 10,
  contour: rectangle(100, 120),
  trous: [],
  porteur: TRAVERSE,
  origine: v3(3000, 0, 0),
  u: X,
  v: Y,
  libelle: 'oreille',
  ...extra,
});

interface Cas {
  readonly barre: Member;
  readonly pl: Plate;
  readonly appui: Appui;
}

function poser(extra: Partial<ToleLibre>): Cas {
  const m = retoucher(D, { tolesLibres: [plaque(extra)] });
  const [barre, pl] = [piece(m.members, TRAVERSE), piece(m.plates, 'TOLE-A')];
  return { barre, pl, appui: appuiEntre(barre, pl) };
}

/** Dans le repère de la barre : le long de l'axe, en largeur, en hauteur. */
const dansLaBarre = (b: Member, q: Vec3): Vec3 => {
  const f = memberFrame(b);
  const d = sub(q, b.start);
  return v3(dot(d, f.ax), dot(d, f.ay), dot(d, f.az));
};
const longueurs = (l: readonly { readonly a: Vec3; readonly b: Vec3 }[]): number[] => l.map((x) => Math.round(distance(x.a, x.b) * 10) / 10).sort((a, b) => a - b);
const unSeul = (l: readonly BordSoude[]): BordSoude => {
  expect(l).toHaveLength(1);
  return l[0] as BordSoude;
};

describe('une tôle debout sur une barre', () => {
  it('tient par le bord qui touche, à l’endroit où elle est', () => {
    // Une oreille pendue sous la semelle basse, au milieu de la traverse.
    const { barre, pl, appui } = poser({ origine: v3(3000, 0, -180), v: scale(Z, -1), contour: [{ y: -50, z: 0 }, { y: 50, z: 0 }, { y: 50, z: 120 }, { y: -50, z: 120 }] });
    expect(appui.tour).toBeNull();
    expect(appui.rives).toEqual([]);
    const bord = unSeul(appui.bords);
    expect(bord.sur).toBe('semelle');
    expect(bord.demi).toBe(5);
    const [a, b] = [dansLaBarre(barre, bord.a), dansLaBarre(barre, bord.b)];
    expect([a.x, b.x].sort((x, y) => x - y).map(Math.round)).toEqual([2950, 3050]);
    for (const q of [a, b]) expect(q.z).toBeCloseTo(-IPE.h / 2, 6);
    expect(dot(bord.monte, memberFrame(barre).az)).toBeCloseTo(-1, 9);
    expect(Math.abs(dot(bord.lateral, plateFrame(pl).n))).toBeCloseTo(1, 9);
    const c = cordonEntre(barre, pl);
    expect([c.type, c.pourtour]).toEqual(['angle-double', false]);
    expect(c.longueur).toBeCloseTo(100, 6);
  });

  it('ne tient que par ce qui porte : une oreille qui déborde de la semelle n’y est soudée que sur sa largeur', () => {
    const { appui } = poser({ origine: v3(3000, 0, -180), u: Y, v: scale(Z, -1), contour: [{ y: -150, z: 0 }, { y: 150, z: 0 }, { y: 150, z: 90 }, { y: -150, z: 90 }] });
    expect(longueurs(appui.bords)).toEqual([IPE.b]);
  });

  it('entre les semelles, tient aux deux et à l’âme', () => {
    const c = (IPE.h - 2 * IPE.tf) / 2;
    const fond = IPE.b / 2;
    const { appui } = poser({ nature: 'raidisseur', u: Y, v: Z, origine: v3(3000, 0, 0), contour: [{ y: IPE.tw / 2, z: -c }, { y: fond, z: -c }, { y: fond, z: c }, { y: IPE.tw / 2, z: c }] });
    expect(appui.bords.map((b) => b.sur).sort()).toEqual(['ame', 'semelle', 'semelle']);
    expect(longueurs(appui.bords)).toEqual([fond - IPE.tw / 2, fond - IPE.tw / 2, 2 * c].map((x) => Math.round(x * 10) / 10));
  });

  it('penchée, touche encore par son arête', () => {
    // Quarante-cinq degrés, son arête basse sur la semelle haute : l'axe de la tôle en est à une demi-épaisseur près.
    const k = Math.SQRT1_2;
    const bas = 180 + 5 * k;
    const { appui } = poser({ u: X, v: v3(0, k, k), origine: v3(3000, 0, bas), contour: [{ y: -50, z: 0 }, { y: 50, z: 0 }, { y: 50, z: 80 }, { y: -50, z: 80 }] });
    expect(longueurs(appui.bords)).toEqual([100]);
    expect(appui.bords[0]?.sur).toBe('semelle');
  });

  it('en l’air, ne touche pas, et désigne le bord le plus proche', () => {
    const { barre, appui } = poser({ origine: v3(3000, 0, -400), v: scale(Z, -1), contour: [{ y: -50, z: 0 }, { y: 50, z: 0 }, { y: 50, z: 120 }, { y: -50, z: 120 }] });
    expect(appui.touche).toBe(false);
    expect(dansLaBarre(barre, unSeul(appui.bords).a).z).toBeCloseTo(-400, 6);
  });

  it('se soude aussi sur l’about de la barre, là où la scie a coupé', () => {
    // Une console de deux mètres en tube carré, et une oreille debout sur sa coupe.
    const m = buildProject({ ...D, freeMembers: [{ id: 'B1', profile: 'SHS 80x80x4', grade: 'S275', start: v3(0, -4000, 1000), end: v3(2000, -4000, 1000), rotation: 0, label: '' }] });
    const barre = piece(m.members, 'LIBRE-B1');
    const pl: Plate = { ...piece(m.plates, '2-PG-PLA'), thickness: 10, outline: [{ y: 0, z: -80 }, { y: 60, z: -80 }, { y: 60, z: 80 }, { y: 0, z: 80 }], u: X, v: Z, origin: v3(2000, -4000, 1000) };
    const appui = appuiEntre(barre, pl);
    expect(unSeul(appui.bords).sur).toBe('about');
    expect(longueurs(appui.bords)).toEqual([80]);
  });
});

describe('une tôle à plat sur une barre', () => {
  it('se soude sur son pourtour', () => {
    const { barre, pl, appui } = poser({ origine: v3(3000, 0, 185) });
    expect(appui.bords).toEqual([]);
    expect(longueurs(appui.rives)).toEqual([100, 100, 120, 120]);
    for (const r of appui.rives) {
      // Dans l'angle : au nu de la semelle, en s'écartant de la tôle, en montant sur son chant.
      const q = dansLaBarre(barre, r.a);
      expect(q.z).toBeCloseTo(IPE.h / 2, 6);
      const m = scale(add(r.a, r.b), 0.5);
      expect(dot(r.dehors, sub(m, pl.origin))).toBeGreaterThan(0);
      expect(dot(r.monte, memberFrame(barre).az)).toBeCloseTo(1, 9);
    }
    const c = cordonEntre(barre, pl);
    expect([c.type, c.pourtour, c.pose]).toEqual(['angle', true, 'à plat sur']);
    expect(c.longueur).toBeCloseTo(440, 6);
  });

  it('⚠ porte son symbole au même endroit, quand deux de ses bords ne diffèrent que d’une poussière', () => {
    const { barre, pl } = poser({ origine: v3(3000, 0, IPE.h / 2 + 5), contour: rectangle(120, 80) });
    const symbole = (e: number): Vec3 => cordonEntre(barre, { ...pl, outline: [{ y: -60, z: -40 }, { y: 60, z: -40 }, { y: 60 + e, z: 40 }, { y: -60, z: 40 }] }).at;
    expect(distance(symbole(1e-7), symbole(-1e-7))).toBeLessThan(1e-3);
  });

  it('qui déborde de la semelle se soude aussi par-dessous, le long de la rive', () => {
    const { barre, appui } = poser({ origine: v3(3000, 0, 185), contour: rectangle(100, 300) });
    // Deux bords en travers, limités à la semelle, et les deux rives de la semelle.
    expect(longueurs(appui.rives)).toEqual([100, 100, IPE.b, IPE.b]);
    const dessous = appui.rives.filter((r) => dot(r.monte, memberFrame(barre).az) < 0);
    expect(longueurs(dessous)).toEqual([100, 100]);
    for (const r of dessous) expect(Math.abs(dansLaBarre(barre, r.a).y)).toBeCloseTo(IPE.b / 2, 6);
  });

  it('contre l’âme, s’arrête à la naissance des semelles', () => {
    const { appui } = poser({ origine: v3(3000, IPE.tw / 2 + 5, 0), u: X, v: Z, contour: rectangle(200, 600) });
    expect(longueurs(appui.rives)).toEqual([334.6, 334.6]);
  });
});

describe('une platine et l’about qu’elle coiffe', () => {
  it('se soudent sur le tour du profil', () => {
    const m = buildProject(D);
    for (const [barre, platine] of [['3-PG', '3-PG-PLP'], ['3-TG', '3-PG-PLA'], ['3-TG', '3-TG-PLF'], ['3-CG', '3-CG-PLC']] as const) {
      const [b, pl] = [piece(m.members, barre), piece(m.plates, platine)];
      expect(coiffe(b, pl), platine).not.toBeNull();
      expect(appuiEntre(b, pl).tour, platine).toMatchObject({ bout: coiffe(b, pl) });
      expect(cordonEntre(b, pl).longueur).toBeCloseTo(getProfile(b.profileId).perimeter, 6);
    }
  });

  it('⚠ mais pas sur le bout le plus proche quand la tôle est au milieu de la barre', () => {
    const { barre, pl, appui } = poser({ nature: 'platine-about', u: Y, v: Z, origine: v3(longueurAxe(piece(buildProject(D).members, TRAVERSE)) / 2, 0, 0), contour: rectangle(200, 400) });
    expect(coiffe(barre, pl)).toBeNull();
    expect(appui.tour).toBeNull();
  });
});

describe('deux barres', () => {
  const avecBarre = (start: Vec3, end: Vec3, rotation = 0): StructuralModel =>
    buildProject({ ...D, freeMembers: [{ id: 'B1', profile: 'IPE 160', grade: 'S275', start, end, rotation, label: 'essai' }] });

  it('posées l’une sur l’autre se soudent autour de ce qu’elles ont en commun', () => {
    const po = piece(buildProject(D).members, '3-PG');
    const [h, b] = [getProfile(po.profileId).h, getProfile(po.profileId).b];
    // Une filante à plat contre la semelle du poteau, à deux mètres et demi du sol.
    const y = po.start.y - h / 2 - getProfile('IPE 160').h / 2;
    const m = avecBarre(v3(po.start.x - 800, y, 2500), v3(po.start.x + 800, y, 2500), 90);
    const appui = appuiEntre(piece(m.members, '3-PG'), piece(m.members, 'LIBRE-B1'));
    expect(appui.tour).toBeNull();
    const large = getProfile('IPE 160').b;
    expect(longueurs(appui.rives)).toEqual([large, large, b, b].sort((u, v) => u - v));
  });

  it('dont l’une bute contre l’autre se soudent autour de son about', () => {
    const po = piece(buildProject(D).members, '3-PG');
    const tw = (getProfile(po.profileId) as { tw: number }).tw;
    const m = avecBarre(v3(po.start.x + tw / 2, po.start.y, 2500), v3(po.start.x + 1500, po.start.y, 2500));
    expect(appuiEntre(piece(m.members, '3-PG'), piece(m.members, 'LIBRE-B1')).tour).toMatchObject({ bout: 'start' });
  });

  it('⚠ une lisse passe devant le poteau : elle n’y est pas soudée par son bout', () => {
    const m = buildProject(D);
    const lisse = m.members.find((x) => x.role === 'lisse' && Math.abs(x.start.x - piece(m.members, '1-PG').start.x) < 1);
    if (!lisse) throw new Error('lisse');
    expect(appuiEntre(piece(m.members, '1-PG'), lisse).tour).toBeNull();
  });
});

describe('une tôle sur une autre', () => {
  const deux = (extra: Partial<ToleLibre>): Appui => {
    const m = retoucher(D, { tolesLibres: [plaque({ id: 'A', origine: v3(3000, 0, 185), contour: rectangle(300, 160) }), plaque({ id: 'B', ...extra })] });
    return appuiEntre(piece(m.plates, 'TOLE-A'), piece(m.plates, 'TOLE-B'));
  };

  it('à plat, se soude sur son pourtour ; debout, le long de son pied', () => {
    expect(longueurs(deux({ origine: v3(3000, 0, 195), contour: rectangle(80, 60) }).rives)).toEqual([60, 60, 80, 80]);
    const debout = deux({ origine: v3(3000, 0, 190), u: X, v: Z, contour: [{ y: -40, z: 0 }, { y: 40, z: 0 }, { y: 0, z: 70 }] });
    expect(debout.rives).toEqual([]);
    expect(longueurs(debout.bords)).toEqual([80]);
    expect(debout.bords[0]?.sur).toBe('face');
  });

  it('⚠ en l’air, désigne le bord qui la regarde, et non celui que frôle son plan', () => {
    // Deux tôles debout, d'équerre : la seconde trente millimètres au-dessus de la première, et dix à côté de son plan.
    const m = retoucher(D, {
      tolesLibres: [
        plaque({ id: 'A', origine: v3(3000, 0, 265), u: Y, v: Z, contour: rectangle(160, 160) }),
        plaque({ id: 'B', origine: v3(3010, 0, 345), u: X, v: Z, contour: [{ y: 0, z: 30 }, { y: 100, z: 30 }, { y: 100, z: 130 }, { y: 0, z: 130 }] }),
      ],
    });
    const { bords, touche } = appuiEntre(piece(m.plates, 'TOLE-A'), piece(m.plates, 'TOLE-B'));
    expect(touche).toBe(false);
    const { a, b } = unSeul(bords);
    expect([a, b].map((q) => Math.round(dansLaBarre(piece(m.members, TRAVERSE), q).z))).toEqual([375, 375]);
  });

  it('se soude aussi par le chant', () => {
    // Un raidisseur debout, une tôle posée sur sa tranche : quinze millimètres de large.
    const m = buildProject(D);
    const [r, base] = [piece(m.plates, '1-PG-RDBb'), piece(m.plates, '2-PG-PLA')];
    const { u, v, n } = plateFrame(r);
    const bord = Math.max(...r.outline.map((q) => q.y));
    const pl: Plate = { ...base, thickness: 8, outline: [{ y: 0, z: -30 }, { y: 50, z: -30 }, { y: 50, z: 30 }, { y: 0, z: 30 }], u, v: n, origin: add(r.origin, scale(u, bord)) };
    const { bords, touche } = appuiEntre(r, pl);
    expect(touche).toBe(true);
    expect(unSeul(bords).sur).toBe('chant');
    expect(longueurs(bords)).toEqual([r.thickness]);
    expect(Math.abs(dot(bords[0]?.lateral ?? X, v))).toBeCloseTo(1, 9);
  });
});

describe('un jarret', () => {
  const m = buildProject(D);
  const h = piece(m.haunches, '3-JG');

  it('tient par son âme : sous la traverse par sa rive, contre la platine par sa racine', () => {
    const c = contourJarret(h);
    const rive = unSeul(appuiEntre(piece(m.members, '3-TG'), h).bords);
    expect(distance(rive.a, rive.b)).toBeCloseTo(distance(c.haut, c.pointe), 6);
    const racine = unSeul(appuiEntre(piece(m.plates, '3-PG-PLA'), h).bords);
    expect(distance(racine.a, racine.b)).toBeCloseTo(h.rootDepth, 6);
  });

  it('reçoit une tôle à plat sous sa semelle', () => {
    const { haut, bas, pointe } = contourJarret(h);
    const u = normalize(sub(pointe, bas));
    const versLeBas = normalize(add(sub(bas, haut), scale(u, dot(sub(haut, bas), u))));
    const cale: Plate = { ...piece(m.plates, '3-PG-PLA'), thickness: 10, outline: rectangle(100, 60), u, v: X, origin: add(scale(add(bas, pointe), 0.5), scale(versLeBas, 5)) };
    expect(longueurs(appuiEntre(h, cale).rives)).toEqual([60, 60, 100, 100]);
  });
});

describe('ce que pose le générateur', () => {
  it('montre les cordons d’un raidisseur du côté de la traverse, là où le jarret pousse, sur les deux poteaux', () => {
    const m = buildProject(D);
    for (const [poteau, traverse] of [['2-PG', '2-TG'], ['2-PD', '2-TD']] as const) {
      const [po, tr] = [piece(m.members, poteau), piece(m.members, traverse)];
      // Du genou vers le faîtage : l'autre bout de la traverse est au-delà du poteau.
      const loin = distance(tr.start, po.end) > distance(tr.end, po.end) ? tr.start : tr.end;
      const cordons = m.welds.filter((w) => w.id.startsWith(`${poteau}-RDBa-`) && w.lieu === 'semelles');
      expect(cordons).toHaveLength(1);
      for (const w of cordons) expect((w.at.y - po.start.y) * (loin.y - po.start.y), w.id).toBeGreaterThan(0);
    }
  });

  it('touche là où il le soude : chaque raidisseur aux deux semelles et à l’âme, chaque gousset à sa paroi', () => {
    let vus = 0;
    let aPlat = 0;
    for (const [nom, p] of projetsDEpreuve()) {
      const m = buildProject(p);
      const parId = new Map<string, PieceSoudee>([...m.members, ...m.plates, ...m.haunches].map((x) => [x.id, x]));
      for (const w of m.welds) {
        const pl = m.plates.find((x) => x.id === w.between[1]);
        const sur = parId.get(w.between[0]);
        if (!pl || !sur) continue;
        if (pl.kind === 'raidisseur') {
          vus += 1;
          expect(appuiEntre(sur, pl).bords.map((b) => b.sur).sort(), `${nom} ${pl.id}`).toEqual(['ame', 'semelle', 'semelle']);
        }
        if (pl.kind === 'gousset-cv' || pl.kind === 'gousset-tete') {
          vus += 1;
          const { bords, rives } = appuiEntre(sur, pl);
          // Sous l'aile couchée d'un arbalétrier, à plat : par le bout de l'aile et par le fond.
          if (rives.length > 0) {
            expect('role' in sur ? brinsAPlat(pl, sur) : [], `${nom} ${pl.id}`).toHaveLength(2);
            aPlat += 1;
            continue;
          }
          expect(bords.length, `${nom} ${pl.id}`).toBeGreaterThan(0);
          const { n } = plateFrame(pl);
          for (const b of bords) expect(Math.abs(dot(cross(sub(b.b, b.a), b.monte), n)) / distance(b.a, b.b), pl.id).toBeCloseTo(1, 6);
        }
      }
    }
    expect(vus).toBeGreaterThan(500);
    expect(aPlat).toBeGreaterThan(0);
  });
});
