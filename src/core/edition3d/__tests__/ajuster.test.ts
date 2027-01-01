import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { cutLengths, memberFrame } from '../../geometry/member';
import { add, distance, dot, normalize, scale, sub, v3, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { FreeMember, ProjectParams } from '../../model/project';
import { buildProject } from '../../build/buildProject';
import { longueurAxe } from '../../build/connections/geom';
import { piece } from '../../build/retouches/__tests__/outils';
import { ajuster, demi, raccorder } from '../ajuster';
import { boutVisible } from '../barres';
import type { Retouche } from '../carnet';
import { effacer } from '../effacer';
import { degruger, gruger } from '../gruger';

const D = DEFAULT_PROJECT;
const M = buildProject(D);
const avec = (p: ProjectParams, r: Retouche | string | null): ProjectParams => {
  if (r === null || typeof r === 'string') throw new Error(`refus : ${r}`);
  return { ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
};
const barre = (id: string, start: Vec3, end: Vec3, profile = 'IPE 200'): FreeMember => ({ id, profile, grade: 'S235', start, end, rotation: 0, label: '' });
const avecBarres = (...l: FreeMember[]): ProjectParams => ({ ...D, freeMembers: l });

describe('ajuster', () => {
  it('prolonge une barre jusqu’à une face, et l’y coupe suivant elle', () => {
    const p = avecBarres(barre('L1', v3(0, 0, 9000), v3(3000, 0, 9000)));
    const n = normalize(v3(1, 1, 0));
    const face = { point: v3(5000, 0, 9000), normale: n };
    const m = buildProject(avec(p, ajuster(p, buildProject(p), { piece: 'LIBRE-L1', bout: 'end' }, face)));
    const b = piece(m.members, 'LIBRE-L1');
    expect(distance(boutVisible(b, 'end'), v3(5000, 0, 9000))).toBeLessThan(0.05);
    expect(Math.abs(dot(b.cutEnd.normal, n))).toBeCloseTo(1, 6);
    // Même about, même face, d'un côté ou de l'autre : la normale se retourne d'elle-même.
    const envers = ajuster(p, buildProject(p), { piece: 'LIBRE-L1', bout: 'end' }, { ...face, normale: scale(n, -1) });
    expect(avec(p, envers).freeMembers).toEqual(avec(p, ajuster(p, buildProject(p), { piece: 'LIBRE-L1', bout: 'end' }, face)).freeMembers);
  });

  it('coupe d’équerre sans traverser la face, jeu compris', () => {
    const p = avecBarres(barre('L1', v3(0, 0, 9000), v3(3000, 0, 9000)));
    const face = { point: v3(5000, 0, 9000), normale: normalize(v3(2, 1, 0)) };
    const m = buildProject(avec(p, ajuster(p, buildProject(p), { piece: 'LIBRE-L1', bout: 'end' }, face, { equerre: true, jeu: 10 })));
    const b = piece(m.members, 'LIBRE-L1');
    const f = memberFrame(b);
    expect(dot(b.cutEnd.normal, f.ax)).toBeCloseTo(1, 9);
    // Le coin le plus proche est à dix millimètres de la face, les autres plus loin.
    const pr = getProfile('IPE 200');
    const q = boutVisible(b, 'end');
    const ecarts = [-1, 1].map((k) => dot(sub(face.point, add(q, scale(f.ay, (k * pr.b) / 2))), face.normale));
    expect(Math.min(...ecarts)).toBeCloseTo(10, 1);
  });

  it('raccourcit une traverse au genou : sa platine la suit, et le vide laissé est signalé', () => {
    const tr = piece(M.members, '2-TG');
    const f = memberFrame(tr);
    const q = add(boutVisible(tr, 'start'), scale(f.ax, 120));
    const p = avec(D, ajuster(D, M, { piece: '2-TG', bout: 'start' }, { point: q, normale: f.ax }));
    const n = buildProject(p);
    const b = piece(n.members, '2-TG');
    expect(distance(boutVisible(b, 'start'), q)).toBeLessThan(0.1);
    expect(cutLengths(tr).axis - cutLengths(b).axis).toBeCloseTo(120, 0);
    // Sa platine l'a suivie. Aucun boulon ne franchit douze centimètres de vide, et le modèle le dit.
    const [avant, apres] = [piece(M.plates, '2-PG-PLA'), piece(n.plates, '2-PG-PLA')];
    expect(distance(avant.origin, apres.origin)).toBeGreaterThan(100);
    expect(n.stats.boltCount).toBe(M.stats.boltCount - avant.holes.length);
    expect(n.constats.map((c) => [c.piece, c.nature]).sort()).toEqual([
      ['2-PG', 'sans-vis-a-vis'],
      ['2-PG-PLA', 'sans-vis-a-vis'],
    ]);
  });

  it('prolonge une panne', () => {
    const pa = piece(M.members, 'PA-g3-1');
    const r = ajuster(D, M, { piece: 'PA-g3-1', bout: 'start' }, { point: add(pa.start, v3(-300, 0, 0)), normale: v3(1, 0, 0) });
    const n = buildProject(avec(D, r));
    expect(longueurAxe(piece(n.members, 'PA-g3-1'))).toBeCloseTo(longueurAxe(pa) + 300, 2);
  });

  it('refuse une face que l’axe ne rencontre pas, ou qui refendrait la barre', () => {
    const p = avecBarres(barre('L1', v3(0, 0, 9000), v3(3000, 0, 9000)));
    const m = buildProject(p);
    const d = { piece: 'LIBRE-L1', bout: 'end' } as const;
    expect(ajuster(p, m, d, { point: v3(0, 500, 0), normale: v3(0, 1, 0) })).toBe('parallele');
    expect(ajuster(p, m, d, { point: v3(5000, 0, 9000), normale: normalize(v3(0.1, 1, 0)) })).toBe('biais');
    expect(ajuster(p, m, d, { point: v3(-10, 0, 9000), normale: v3(1, 0, 0) })).toBe('court');
    // Le poteau 2-PG monte 181 mm au-dessus de son point de travail : son pied ne peut pas y monter aussi.
    expect(ajuster(p, m, { piece: '2-PG', bout: 'start' }, { point: v3(0, 0, 6090), normale: v3(0, 0, 1) })).toBe('court');
  });
});

describe('raccorder', () => {
  const [a, b] = [barre('L1', v3(0, 0, 9000), v3(2700, 0, 9000)), barre('L2', v3(3000, 400, 9000), v3(3000, 4000, 9000))];

  it('deux profils égaux d’onglet, à la bissectrice', () => {
    const p = avecBarres(a, b);
    const r = raccorder(p, buildProject(p), { piece: 'LIBRE-L1', bout: 'end' }, { piece: 'LIBRE-L2', bout: 'start' }, 'onglet');
    const m = buildProject(avec(p, r));
    const [x, y] = ['LIBRE-L1', 'LIBRE-L2'].map((id) => piece(m.members, id));
    expect(distance(boutVisible(x!, 'end'), v3(3000, 0, 9000))).toBeLessThan(0.1);
    expect(distance(boutVisible(y!, 'start'), v3(3000, 0, 9000))).toBeLessThan(0.1);
    expect(dot(x!.cutEnd.normal, y!.cutStart.normal)).toBeCloseTo(-1, 6);
    expect(dot(x!.cutEnd.normal, v3(1, 0, 0))).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it('deux profils différents : l’onglet relie le coin intérieur au coin extérieur', () => {
    const p = avecBarres(a, { ...b, profile: 'IPE 300' });
    const m = buildProject(avec(p, raccorder(p, buildProject(p), { piece: 'LIBRE-L1', bout: 'end' }, { piece: 'LIBRE-L2', bout: 'start' }, 'onglet')));
    const [x, y] = ['LIBRE-L1', 'LIBRE-L2'].map((id) => piece(m.members, id));
    expect(dot(x!.cutEnd.normal, y!.cutStart.normal)).toBeCloseTo(-1, 6);
    // Dans le plan (x, y), les deux barres montrent leur largeur : 100 et 150 mm.
    const trait = Math.atan2(150, 100);
    expect(Math.abs(dot(x!.cutEnd.normal, v3(Math.sin(Math.PI / 2 - trait), 0, 0)))).toBeLessThan(1);
    const n = x!.cutEnd.normal;
    const coin = (px: number, py: number): number => dot(sub(v3(px, py, 9000), x!.cutEnd.point), n);
    expect(coin(3000 - 75, 50)).toBeCloseTo(0, 2);
    expect(coin(3000 + 75, -50)).toBeCloseTo(0, 2);
  });

  it('d’équerre : l’une passe, l’autre bute contre elle', () => {
    const p = avecBarres(a, b);
    const m = buildProject(avec(p, raccorder(p, buildProject(p), { piece: 'LIBRE-L1', bout: 'end' }, { piece: 'LIBRE-L2', bout: 'start' }, 'equerre')));
    const [x, y] = ['LIBRE-L1', 'LIBRE-L2'].map((id) => piece(m.members, id));
    expect(boutVisible(x!, 'end').x).toBeCloseTo(3050, 1);
    expect(boutVisible(y!, 'start').y).toBeCloseTo(50, 1);
  });

  it('refuse deux barres qui ne se rencontrent pas', () => {
    const p = avecBarres(a, barre('L2', v3(3000, 400, 9300), v3(3000, 4000, 9300)), barre('L3', v3(4000, 0, 9000), v3(7000, 0, 9000)));
    const m = buildProject(p);
    expect(raccorder(p, m, { piece: 'LIBRE-L1', bout: 'end' }, { piece: 'LIBRE-L2', bout: 'start' }, 'onglet')).toBe('gauches');
    expect(raccorder(p, m, { piece: 'LIBRE-L1', bout: 'end' }, { piece: 'LIBRE-L3', bout: 'start' }, 'onglet')).toBe('parallele');
  });

  it('mesure la section dans une direction', () => {
    const b1 = piece(buildProject(avecBarres(a)).members, 'LIBRE-L1');
    expect(demi(b1, v3(0, 0, 1))).toBeCloseTo(100, 3);
    expect(demi(b1, v3(0, 1, 0))).toBeCloseTo(50, 3);
  });
});

describe('gruger', () => {
  it('retire la semelle haute d’un about, et la rend', () => {
    const r = gruger(D, M, 'PA-g3-1', { bout: 'end', longueur: 80, profondeur: 30, cote: 'sup' });
    const p = avec(D, r);
    const n = buildProject(p);
    const [avant, apres] = [piece(M.members, 'PA-g3-1'), piece(n.members, 'PA-g3-1')];
    expect(apres.notches).toHaveLength(1);
    const l = longueurAxe(apres);
    expect([apres.notches[0]?.s0, apres.notches[0]?.s1]).toEqual([l - 80, l]);
    // Une pièce entaillée n'est plus la même pièce.
    expect(apres.mark).not.toBe(piece(n.members, 'PA-g3-2').mark);
    expect(n.stats.massKg).toBeLessThan(M.stats.massKg);
    expect(avant.notches).toEqual([]);
    expect(degruger(p, 'PA-g3-1').retouches3d.barres).toEqual({});
  });

  it('refuse ce qui ne se gruge pas', () => {
    const cv = M.members.find((b) => b.role === 'contreventement');
    expect(gruger(D, M, cv?.id ?? '', { bout: 'end', longueur: 80, profondeur: 30, cote: 'sup' })).toBeNull();
    expect(gruger(D, M, 'PA-g3-1', { bout: 'end', longueur: 80, profondeur: 900, cote: 'sup' })).toBeNull();
  });
});

describe('effacer après ajuster', () => {
  it('ne laisse aucune retouche orpheline', () => {
    const pa = piece(M.members, 'PA-g3-1');
    const p = avec(D, ajuster(D, M, { piece: 'PA-g3-1', bout: 'start' }, { point: add(pa.start, v3(200, 0, 0)), normale: v3(1, 0, 0) }));
    const r = effacer(p, buildProject(p), ['PA-g3-1']);
    expect(r.retouches3d.barres).toEqual({ 'PA-g3-1': { efface: true } });
    expect(buildProject(avec(p, r)).constats).toEqual([]);
  });
});
