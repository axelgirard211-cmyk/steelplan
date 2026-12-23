import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildProject } from '../../core/build/buildProject';
import { enMm } from '../../core/math/nombre';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import { projection } from '../calque';
import { emprise } from '../gpu/moteur';
import { accrocher, Metre, placeDeLaCote, type PointMesure } from '../metre';
import { piecesDuModele, type PieceVue } from '../pieces';

const model = buildProject(DEFAULT_PROJECT);
const pieces = new Map(piecesDuModele(model).map((p) => [p.id, p]));
const pied = model.plates.find((p) => p.holes.length >= 4 && Math.abs(pieces.get(p.id)?.pose.x.z ?? 0) > 0.99);
if (!pied) throw new Error('le projet par défaut n’a plus de platine de pied');
const piece = pieces.get(pied.id) as PieceVue;

/** Platine vue de dessus, sans perspective, à deux pixels par millimètre. */
const { o } = piece.pose;
const camera = new THREE.OrthographicCamera(-250, 250, 250, -250, 1, 4_000);
camera.position.set(o.x, o.y, o.z + 2_000);
camera.up.set(0, 1, 0);
camera.lookAt(o.x, o.y, o.z);
camera.updateMatrixWorld();
const vers = projection(camera, 1000, 1000);

const cotes = (c: 'y' | 'z'): [number, number] => [Math.min(...pied.outline.map((q) => q[c])), Math.max(...pied.outline.map((q) => q[c]))];
const [[y0, y1], [, z1]] = [cotes('y'), cotes('z')];
/** Point de la platine, de ses coordonnées propres à l'espace. */
const surLaPlatine = (y: number, z: number): THREE.Vector3 =>
  new THREE.Vector3(o.x, o.y, o.z).addScaledVector(piece.pose.y as THREE.Vector3, y).addScaledVector(piece.pose.z as THREE.Vector3, z);

function saisir(y: number, z: number, dx: number, dy: number): PointMesure {
  const e = vers(surLaPlatine(y, z));
  if (!e) throw new Error('hors de la vue');
  const souris = { x: e.x + dx, y: e.y + dy };
  const point = surLaPlatine(y, z).add(new THREE.Vector3(dx / 2, -dy / 2, 0));
  return accrocher(piece, { rang: 0, t: 0, facette: 0, point }, souris, vers, (p) => 2_000 + o.z - p.z);
}

const enPlan = (a: THREE.Vector3, b: THREE.Vector3): number => Math.hypot(a.x - b.x, a.y - b.y);

describe('mètre', () => {
  it('s’accroche à l’angle, au centre du trou, au milieu du côté, puis à l’arête', () => {
    const angle = saisir(y1, z1, 5, -4);
    expect(angle.accroche).toBe('sommet');
    expect(enPlan(angle.p, surLaPlatine(y1, z1))).toBeLessThan(0.01);
    // Vus de dessus, l'angle du haut et celui du bas se confondent : le plus proche l'emporte.
    expect(angle.p.z).toBeCloseTo(emprise(piece).max.z, 2);

    const t = (pied.holes[0] as (typeof pied.holes)[number]).at;
    const centre = saisir(t.y, t.z, -4, 3);
    expect(centre.accroche).toBe('centre');
    expect(enPlan(centre.p, surLaPlatine(t.y, t.z))).toBeLessThan(0.01);

    const milieu = saisir((y0 + y1) / 2, z1, 3, 0);
    expect(milieu.accroche).toBe('milieu');
    expect(enPlan(milieu.p, surLaPlatine((y0 + y1) / 2, z1))).toBeLessThan(0.01);

    const arete = saisir(y0 + (y1 - y0) * 0.3, z1, 0, 0);
    expect(arete.accroche).toBe('arete');
  });

  it('prend le point visé loin de tout repère, et n’accroche pas ce qu’on ne voit pas', () => {
    const e = vers(surLaPlatine(y1, z1));
    const point = surLaPlatine(y1, z1);
    const cache = accrocher(piece, { rang: 0, t: 0, facette: 0, point }, e as { x: number; y: number }, vers, () => null);
    expect(cache.accroche).toBe('face');
    expect(cache.p).toBe(point);
  });

  it('mesure d’un point au suivant, et recommence', () => {
    const m = new Metre();
    const p = (x: number): PointMesure => ({ p: new THREE.Vector3(x, 0, 0), accroche: 'sommet' });
    expect(m.poser(p(0))).toBeNull();
    expect(m.poser(p(6000))?.distance).toBe(6000);
    expect(m.poser(p(100))).toBeNull();
    // Deux fois le même point : ce n'est pas une mesure.
    expect(m.poser(p(100))).toBeNull();
    expect(m.mesures).toHaveLength(1);
    m.effacer();
    expect(m.utile).toBe(false);
  });

  it('mesure dans le plan de la vue sur une élévation', () => {
    const m = new Metre();
    m.face = new THREE.Vector3(0, -1, 0);
    m.poser({ p: new THREE.Vector3(0, 0, 0), accroche: 'sommet' });
    const r = m.poser({ p: new THREE.Vector3(12_000, 400, 0), accroche: 'sommet' });
    expect(r?.distance).toBe(12_000);
    expect(r?.b.p.y).toBeCloseTo(0, 9);
  });

  it('n’écrit le dixième de millimètre que lorsqu’il dit quelque chose', () => {
    expect(enMm(5999.98)).toBe(enMm(6000));
    expect(enMm(12.46)).toBe('12,5');
  });

  it('écarte l’étiquette d’un trait trop court pour la porter', () => {
    const l = 40;
    const milieu = { x: 100, y: 100 };
    const autour = (dx: number, dy: number): [{ x: number; y: number }, { x: number; y: number }] => [
      { x: 100 - dx, y: 100 - dy },
      { x: 100 + dx, y: 100 + dy },
    ];
    // Assez long : au milieu, le trait dépasse de part et d'autre.
    expect(placeDeLaCote(...autour(60, 0), l)).toEqual(milieu);
    expect(placeDeLaCote(...autour(0, 30), l)).toEqual(milieu);
    for (const [dx, dy] of [[30, 0], [-30, 5], [20, 15], [0, 10], [0, 0]] as const) {
      const [a, b] = autour(dx, dy);
      const c = placeDeLaCote(a, b, l);
      expect(c.y).toBeLessThanOrEqual(100);
      // Ni ses bouts, ni aucun point du trait, ne passent dessous.
      for (let k = 0; k <= 10; k++) {
        const [x, y] = [a.x + ((b.x - a.x) * k) / 10, a.y + ((b.y - a.y) * k) / 10];
        expect(Math.abs(x - c.x) >= l || Math.abs(y - c.y) >= 11, `${dx},${dy} point ${k}`).toBe(true);
      }
    }
  });
});
