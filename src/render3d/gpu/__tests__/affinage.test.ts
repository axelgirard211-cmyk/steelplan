import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { decalageDe, gainDuCiel, IMAGES, lumieresDe, radical } from '../affinage';
import { VERS_SOLEIL } from '../matieres';

describe('affinage', () => {
  const images = Array.from({ length: IMAGES }, (_, k) => lumieresDe(k, VERS_SOLEIL));

  it('passe une fois, et une seule, par chaque morceau de ciel', () => {
    const vus = images.flatMap(([, ...ciel]) => ciel);
    expect(vus).toHaveLength(IMAGES * 3);
    expect(new Set(vus).size).toBe(IMAGES * 3);
    // Répartis sur toute la sphère : leur moyenne est nulle.
    const moyenne = vus.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(vus.length);
    expect(moyenne.length()).toBeLessThan(0.02);
  });

  it('élargit le soleil autour de lui-même', () => {
    const moyenne = images.reduce((s, [soleil]) => s.add(soleil as THREE.Vector3), new THREE.Vector3()).normalize();
    expect(moyenne.angleTo(VERS_SOLEIL)).toBeLessThan(0.003);
    for (const [soleil] of images) expect((soleil as THREE.Vector3).angleTo(VERS_SOLEIL)).toBeLessThan(0.02);
  });

  it('couvre le pixel sans décaler l’image', () => {
    const d = Array.from({ length: IMAGES }, (_, k) => decalageDe(k));
    for (const c of [0, 1] as const) {
      expect(Math.abs(d.reduce((s, q) => s + q[c], 0) / IMAGES)).toBeLessThan(0.02);
      expect(Math.max(...d.map((q) => Math.abs(q[c])))).toBeLessThanOrEqual(0.5);
    }
    expect(radical(1, 2)).toBe(0.5);
    expect(radical(3, 2)).toBe(0.75);
  });

  it('garde au sol le ton de l’image vive', () => {
    for (const [ciel, sol] of [
      [1, 1],
      [1, 0.4],
      [0.6, 0.2],
    ] as const)
      expect(gainDuCiel(ciel, sol)).toBeCloseTo(1, 1);
  });
});
