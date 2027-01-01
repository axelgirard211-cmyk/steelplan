import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Regard } from '../../../render3d/regard';
import { directionDe, FACES, nommer, orientationDuCube, poseDeFace } from '../cube';

/** Relit une matrice CSS. */
function lire(css: string): THREE.Matrix4 {
  return new THREE.Matrix4().fromArray((css.match(/-?\d+\.\d+|\b[01]\b/g) ?? []).map(Number));
}

const RANGS = [-1, 0, 1] as const;

describe('cube de vues', () => {
  it('offre les vingt-six directions, chacune nommée', () => {
    const directions = new Set(FACES.flatMap((f) => RANGS.flatMap((i) => RANGS.map((j) => directionDe(f, i, j).map((c) => c + 0).join()))));
    expect(directions.size).toBe(26);
    expect(nommer([0, -1, 0])).toBe('Avant');
    expect(nommer([1, -1, 1])).toBe('Avant, est, dessus');
    expect(nommer([-1, 0, 1])).toBe('Ouest, dessus');
  });

  it('présente à l’endroit la face que l’on regarde', () => {
    for (const f of FACES) {
      const r = new Regard();
      r.orienter(new THREE.Vector3(...f.normale));
      const vue = lire(orientationDuCube(r.axes())).multiply(lire(poseDeFace(f, 35)));
      // Face à l'œil, droite à droite, haut en haut, et devant de la moitié du cube.
      new THREE.Matrix4().makeTranslation(0, 0, 35).elements.forEach((v, k) => expect(vue.elements[k], `${f.nom}, terme ${k}`).toBeCloseTo(v, 2));
    }
  });

  it('va voir le bâtiment du côté où l’on clique', () => {
    for (const f of FACES)
      for (const i of RANGS)
        for (const j of RANGS) {
          const d = new THREE.Vector3(...directionDe(f, i, j)).normalize();
          const r = new Regard();
          r.orienter(d);
          expect(r.axes().vers.distanceTo(d)).toBeLessThan(1e-9);
        }
  });
});
