import * as THREE from 'three';
import { PREMULTIPLIE } from './matieres';
import { PIXEL_AFFINE, PIXEL_SOMME, SOMMET_ECRAN } from './nuanceurs/decor';
import { dessinerPlein } from './plein';

/**
 * AFFINAGE — quand la vue se pose, l'image s'améliore toute seule.
 *
 * Une image en mouvement doit être dessinée en quelques millisecondes : son soleil
 * est un point, son ciel n'est masqué par rien. À l'arrêt, on a le temps. On
 * redessine donc la même vue soixante-quatre fois, décalée d'une fraction de pixel,
 * avec un soleil un peu déplacé et trois nouveaux morceaux de ciel, et l'on
 * moyenne : les bords deviennent nets, les ombres s'adoucissent en s'éloignant de
 * ce qui les porte, et le fond des assemblages s'assombrit comme en vrai.
 */

export const IMAGES = 64;
const CIEL = 3;
const DIRECTIONS = IMAGES * CIEL;

/** Demi-angle du soleil élargi (rad) : l'ombre d'un faîtage s'adoucit au sol. */
const SOLEIL = 0.018;

/** Suite de van der Corput : des tirages qui se répartissent sans se répéter. */
export function radical(i: number, base: number): number {
  let [r, f] = [0, 1 / base];
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    r += f * (n % base);
    f /= base;
  }
  return r;
}

/** Directions du ciel et du sol, réparties sur la sphère en spirale. */
const CIELS: readonly THREE.Vector3[] = Array.from({ length: DIRECTIONS }, (_, i) => {
  const z = 1 - (2 * i + 1) / DIRECTIONS;
  const a = i * Math.PI * (3 - Math.sqrt(5));
  const r = Math.sqrt(1 - z * z);
  return new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), z);
});

/**
 * Rapport entre l'éclairement exact du ciel et la somme de ses directions, sur un
 * plan horizontal. ⚠ Sans lui, le sol changerait de ton d'un pour cent quand
 * l'affinage prend le relais, et l'œil ne voit que cela.
 */
export function gainDuCiel(ciel: number, sol: number): number {
  const somme = CIELS.reduce((s, d) => s + (d.z > 0 ? d.z * (sol + (ciel - sol) * (d.z * 0.5 + 0.5)) : 0), 0);
  return ((ciel + sol) / 2 + (ciel - sol) / 3) / ((4 / DIRECTIONS) * somme);
}

/** Soleil et morceaux de ciel de l'image `k`. */
export function lumieresDe(k: number, soleil: THREE.Vector3): THREE.Vector3[] {
  // Chaque image prend un morceau par tiers de sphère, dans un ordre qui éparpille.
  const rang = Math.round(radical(k, 2) * IMAGES);
  const a = 2 * Math.PI * radical(k + 1, 3);
  const r = SOLEIL * Math.sqrt((k + 0.5) / IMAGES);
  const t = new THREE.Vector3().crossVectors(soleil, new THREE.Vector3(0, 0, 1)).normalize();
  const b = new THREE.Vector3().crossVectors(soleil, t);
  return [
    soleil.clone().addScaledVector(t, r * Math.cos(a)).addScaledVector(b, r * Math.sin(a)).normalize(),
    ...Array.from({ length: CIEL }, (_, j) => CIELS[rang + IMAGES * j] as THREE.Vector3),
  ];
}

/** Décalage de l'image `k`, en pixels. */
export const decalageDe = (k: number): [number, number] => [radical(k + 1, 2) - 0.5, radical(k + 1, 3) - 0.5];

export class Affinage {
  /** Une image : lumière des surfaces, et teintes d'écran. */
  readonly passe: THREE.WebGLRenderTarget;
  private readonly somme: THREE.WebGLRenderTarget;
  /** Image en mouvement, d'où part le fondu. */
  private avant: THREE.FramebufferTexture | null = null;
  private readonly ajouter: THREE.RawShaderMaterial;
  private readonly montrer: THREE.RawShaderMaterial;
  /** Images déjà sommées. */
  n = 0;

  constructor(
    largeur: number,
    hauteur: number,
    /** Images à sommer. */
    private readonly passes = IMAGES,
  ) {
    const commun = { count: 2, type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter };
    this.passe = new THREE.WebGLRenderTarget(largeur, hauteur, { ...commun, stencilBuffer: true });
    // Les teintes sont celles de l'écran : huit bits leur suffisent.
    (this.passe.textures[1] as THREE.Texture).type = THREE.UnsignedByteType;
    this.somme = new THREE.WebGLRenderTarget(largeur, hauteur, { ...commun, depthBuffer: false });
    const nuancer = (pixel: string, textures: THREE.WebGLRenderTarget, r: THREE.ShaderMaterialParameters): THREE.RawShaderMaterial =>
      new THREE.RawShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: SOMMET_ECRAN,
        fragmentShader: pixel,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          uImage: { value: textures.textures[0] },
          uTeintes: { value: textures.textures[1] },
          uAvant: { value: null },
          uPoids: { value: 1 },
          uFondu: { value: 1 },
        },
        ...r,
      });
    this.ajouter = nuancer(PIXEL_SOMME, this.passe, { ...PREMULTIPLIE, blendDst: THREE.OneFactor });
    this.montrer = nuancer(PIXEL_AFFINE, this.somme, {});
  }

  get fini(): boolean {
    return this.n >= this.passes;
  }

  /** Repart de zéro. `depuis` : l'image affichée, gardée pour le fondu. */
  repartir(renderer: THREE.WebGLRenderer, depuis: boolean): void {
    this.n = 0;
    if (depuis) {
      this.avant ??= new THREE.FramebufferTexture(this.passe.width, this.passe.height);
      renderer.copyFramebufferToTexture(this.avant);
    }
    (this.montrer.uniforms['uAvant'] as THREE.IUniform).value = depuis ? this.avant : null;
    renderer.setRenderTarget(this.somme);
    renderer.clear(true, false, false);
  }

  /** Ajoute à la somme l'image qui vient d'être dessinée dans `passe`. */
  sommer(renderer: THREE.WebGLRenderer): void {
    dessinerPlein(renderer, this.ajouter, this.somme);
    this.n += 1;
  }

  /** Affiche la moyenne ; l'image en mouvement s'efface sur les premières. */
  presenter(renderer: THREE.WebGLRenderer, cible: THREE.WebGLRenderTarget | null): void {
    const u = this.montrer.uniforms as Record<'uPoids' | 'uFondu' | 'uAvant', THREE.IUniform>;
    u.uPoids.value = 1 / Math.max(1, this.n);
    u.uFondu.value = u.uAvant.value ? THREE.MathUtils.smoothstep(this.n, 0, 10) : 1;
    dessinerPlein(renderer, this.montrer, cible);
  }

  dispose(): void {
    this.passe.dispose();
    this.somme.dispose();
    this.avant?.dispose();
    this.ajouter.dispose();
    this.montrer.dispose();
  }
}
