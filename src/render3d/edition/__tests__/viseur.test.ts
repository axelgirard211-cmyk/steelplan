import { describe, expect, it } from 'vitest';
import { lexique } from '../../../core/edition3d/lexique';
import { planDuBatiment, type PlanDeTravail } from '../../../core/edition3d/plan';
import { AXES_DU_BATIMENT, type Suivi } from '../../../core/edition3d/visee';
import { memberFrame, type Member } from '../../../core/geometry/member';
import { add, distance, dot, normalize, scale, sub, v3, type Vec3 } from '../../../core/math/vec3';
import { DIRECTIONS } from '../../ensemble';
import { viserUnPoint, type Quete } from '../viseur';
import { approcher, pres, vueDEssai, type Vue } from './essai';

/**
 * OÙ TOMBE LE POINT que la main montre. Les pixels sont ceux où se projettent des
 * points connus du bâtiment : on vise à côté, et l'on regarde ce qui est pris.
 */

const SOL = planDuBatiment('horizontal', v3(0, 0, 0));
const X = AXES_DU_BATIMENT[0] as Suivi;
const Z = AXES_DU_BATIMENT[2] as Suivi;
const quete = (q: Partial<Quete> = {}): Quete => ({ base: null, axes: [], impose: null, plan: SOL, planChoisi: false, accrochage: true, ortho: false, verrou: null, ...q });

const barre = (v: Vue, id: string): Member => lexique(v.m).barres.get(id) as Member;
const viser = (v: Vue, p: Vec3, dx: number, dy: number, q: Partial<Quete> = {}) => {
  const e = v.ou(p);
  return viserUnPoint(v.champ, v.m, v.reperes, e.x + dx, e.y + dy, quete(q));
};
const auMilieu = (b: Member): Vec3 => scale(add(b.start, b.end), 0.5);

describe('viseur : accrochage', () => {
  it('prend le nœud d’une barre à dix pixels, et le milieu de son axe', () => {
    const v = vueDEssai();
    const p = barre(v, '2-PG');
    const pied = viser(v, p.start, 6, -5);
    expect(pied.nature).toBe('extremite');
    expect(pres(pied.p, p.start)).toBe(true);
    const milieu = viser(v, auMilieu(p), 4, 3);
    expect(milieu.nature).toBe('milieu');
    expect(pres(milieu.p, auMilieu(p))).toBe(true);
    // La pièce sous la main est rendue avec le point.
    expect(viser(v, auMilieu(p), 0, 0).sous?.id).toBe('2-PG');
  });

  it('ne prend pas le nœud qu’un autre portique cache : de face, celui de devant', () => {
    const v = vueDEssai(DIRECTIONS.cote);
    // Vu du pignon, tous les genoux se confondent.
    const genou = barre(v, '2-PG').end;
    const x = viser(v, genou, 2, 2);
    expect(x.nature).toBe('extremite');
    expect(x.p.x).toBeLessThan(500);
  });

  it('s’accroche à l’axe d’une barre, à une distance ronde de son bout', () => {
    const v = vueDEssai();
    const p = barre(v, '2-PG');
    const x = viser(v, add(p.start, scale(normalize(sub(p.end, p.start)), 1_733)), 1, 0);
    expect(x.nature).toBe('axe');
    const s = distance(x.p, p.start);
    expect(s).toBeCloseTo(Math.round(s / 50) * 50, 3);
    expect(Math.abs(s - 1_733)).toBeLessThan(60);
  });

  it('abaisse la perpendiculaire du point de départ sur l’axe d’une barre', () => {
    const v = vueDEssai();
    const [a, b] = [barre(v, '1-PG'), barre(v, '2-PG')];
    const base = add(a.start, v3(0, 0, 2_345));
    const x = viser(v, v3(b.start.x, b.start.y, 2_345), 3, 4, { base });
    expect(x.nature).toBe('perpendiculaire');
    expect(pres(x.p, v3(b.start.x, b.start.y, 2_345))).toBe(true);
  });

  it('de près, prend le trou, l’angle et l’arête de la platine que l’on montre', () => {
    const v = vueDEssai();
    const pl = v.m.plates.find((x) => x.kind === 'platine-pied') as (typeof v.m.plates)[number];
    approcher(v, pl.origin, 900);
    const { u, v: w, n } = { u: normalize(pl.u), v: normalize(pl.v), n: { x: 0, y: 0, z: 1 } };
    const dessus = (y: number, z: number): Vec3 => add(pl.origin, add(add(scale(u, y), scale(w, z)), scale(n, pl.thickness / 2)));
    const t = (pl.holes[0] as (typeof pl.holes)[number]).at;
    const trou = viser(v, dessus(t.y, t.z), 6, 5);
    expect(trou.nature).toBe('centre');
    expect(Math.hypot(trou.p.x - dessus(t.y, t.z).x, trou.p.y - dessus(t.y, t.z).y)).toBeLessThan(0.5);
    const angles = pl.outline.map((q) => dessus(q.y, q.z));
    // L'angle le plus proche de l'œil est vu.
    const vers = v.champ.regard.axes().vers;
    const devant = angles.reduce((a, b) => (dot(b, vers) > dot(a, vers) ? b : a));
    const angle = viser(v, devant, 0, -5);
    expect(angle.nature).toBe('sommet');
    expect(Math.hypot(angle.p.x - devant.x, angle.p.y - devant.y)).toBeLessThan(0.5);
  });

  it('sans accrochage, rend le point de la face, tel que visé', () => {
    const v = vueDEssai();
    const p = barre(v, '2-PG');
    const x = viser(v, auMilieu(p), 0, 0, { accrochage: false });
    expect(x.nature).toBe('face');
    expect(x.sous?.id).toBe('2-PG');
    // Sur la face d'un poteau, et non sur son axe : à une demi-section près.
    expect(distance(x.p, auMilieu(p))).toBeGreaterThan(1);
    expect(distance(x.p, auMilieu(p))).toBeLessThan(600);
  });
});

describe('viseur : directions', () => {
  it('suit X, Y ou Z depuis le point de départ, à une longueur ronde', () => {
    const v = vueDEssai();
    // Dans le vide, au-dessus du faîtage.
    const base = v3(12_000, 10_000, 9_000);
    // À cette échelle, un point de la charpente n'est jamais loin : sans accrochage, donc.
    for (const s of AXES_DU_BATIMENT) {
      const x = viser(v, add(base, scale(s.dir, 2_480)), 1, 2, { base, accrochage: false });
      expect(x.suivi?.nom).toBe(s.nom);
      const l = distance(x.p, base);
      expect(l).toBeCloseTo(Math.round(l / 50) * 50, 3);
      expect(Math.abs(l - 2_480)).toBeLessThan(150);
      expect(Math.abs(dot(sub(x.p, base), s.dir))).toBeCloseTo(l, 3);
    }
  });

  it('en ortho, reste dans l’axe le plus proche si loin qu’aille la main ; un point accroché l’emporte', () => {
    const v = vueDEssai();
    const base = v3(12_000, 10_000, 9_000);
    const loin = viser(v, add(base, v3(2_000, 300, 0)), 0, 0, { base, ortho: true, accrochage: false });
    expect(loin.suivi?.nom).toBe('X');
    expect(pres(v3(0, loin.p.y, loin.p.z), v3(0, base.y, base.z), 1e-6)).toBe(true);
    const n = barre(v, '3-PG').start;
    expect(pres(viser(v, n, 3, 0, { base, ortho: true }).p, n)).toBe(true);
  });

  it('verrouillée, une direction se garde en s’accrochant : on monte jusqu’au niveau d’un autre point', () => {
    const v = vueDEssai();
    const base = v3(6_000, 0, 0);
    const n = auMilieu(barre(v, '3-PG'));
    const x = viser(v, n, 3, 0, { base, verrou: Z });
    expect(x.nature).toBe('milieu');
    expect(pres(x.p, v3(6_000, 0, n.z))).toBe(true);
    expect(x.suivi).toBe(Z);
  });

  it('suit l’axe de la barre qu’on étire, et n’en suit aucun qui fuie dans l’axe du regard', () => {
    const v = vueDEssai();
    const t = barre(v, '2-TG');
    const { ax } = memberFrame(t);
    const base = add(t.start, v3(0, 0, 4_000));
    const x = viser(v, add(base, scale(ax, 3_000)), 1, 1, { base, accrochage: false, axes: [{ dir: ax, nom: 'axe de la barre', axe: null }] });
    expect(x.suivi?.nom).toBe('axe de la barre');
    const pignon = vueDEssai(DIRECTIONS.cote);
    const [q, libre] = [v3(0, 10_000, 9_000), { accrochage: false }];
    expect(viser(pignon, add(q, v3(0, 0, 500)), 3, 0, { base: q, ...libre }).suivi?.nom).toBe('Z');
    // X fuit dans l'axe du regard : on ne le suit pas, fût-il le seul.
    expect(viser(pignon, add(q, v3(0, 400, 500)), 0, 0, { base: q, axes: [X], ...libre }).suivi).toBeNull();
  });
});

describe('viseur : point libre', () => {
  it('tombe dans le plan de travail, à des coordonnées rondes', () => {
    const v = vueDEssai();
    const q = v3(-4_000, -3_000, 0);
    const x = viser(v, q, 0, 0);
    expect(x.nature).toBe('libre');
    expect(x.sous).toBeNull();
    expect(x.p.z).toBe(0);
    expect(distance(x.p, q)).toBeLessThan(60);
    expect(x.p.x % 10).toBeCloseTo(0, 6);
  });

  it('se ramène au plan imposé, y compris accroché', () => {
    const v = vueDEssai();
    const plan: PlanDeTravail = planDuBatiment('portique', v3(9_000, 0, 0));
    const n = barre(v, '2-PG').start;
    const x = viser(v, n, 2, 2, { impose: plan });
    expect(x.nature).toBe('extremite');
    expect(pres(x.p, v3(9_000, n.y, n.z))).toBe(true);
    const base = v3(9_000, 5_000, 3_000);
    const libre = viser(v, v3(9_000, 6_200, 3_900), 0, 0, { impose: plan, base, accrochage: false });
    expect(libre.p.x).toBeCloseTo(9_000, 6);
    expect(distance(libre.p, v3(9_000, 6_200, 3_900))).toBeLessThan(60);
  });

  it('sur une face, un point d’axe se ramène à cette face', () => {
    const v = vueDEssai();
    const p = barre(v, '2-PG');
    const x = viser(v, auMilieu(p), 2, 1, { impose: 'face' });
    expect(x.nature).toBe('milieu');
    const { sous } = x;
    if (!sous) throw new Error('rien sous la main');
    expect(dot(sub(x.p, sous.point), sous.normale)).toBeCloseTo(0, 6);
    expect(x.p.z).toBeCloseTo(auMilieu(p).z, 0);
  });

  it('un plan choisi reçoit le point même par-dessus une pièce, et l’horizon ne rend rien d’absurde', () => {
    const v = vueDEssai();
    const p = barre(v, '2-PG');
    const x = viser(v, auMilieu(p), 0, 0, { accrochage: false, planChoisi: true });
    expect(x.nature).toBe('libre');
    expect(x.p.z).toBe(0);
    // En élévation, le sol se voit par la tranche : on prend le plan que l'on a en face.
    const face = vueDEssai(DIRECTIONS.face);
    const y = viser(face, v3(3_000, 0, 9_500), 0, 0);
    expect(distance(y.p, v3(3_000, 0, 9_500))).toBeLessThan(60);
  });
});
