import * as THREE from 'three';

/** Un triangle qui couvre tout l'écran, et de quoi le dessiner avec un nuanceur. */
export const TRIANGLE = new THREE.BufferGeometry().setAttribute(
  'position',
  new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3),
);

const camera = new THREE.Camera();
const scene = new THREE.Scene();
const ecran = new THREE.Mesh(TRIANGLE);
ecran.frustumCulled = false;
scene.add(ecran);

export function dessinerPlein(renderer: THREE.WebGLRenderer, m: THREE.Material, cible: THREE.WebGLRenderTarget | null): void {
  ecran.material = m;
  renderer.setRenderTarget(cible);
  renderer.render(scene, camera);
}
