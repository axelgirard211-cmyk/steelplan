import * as THREE from 'three';
import { COULEUR_SELECTION } from '../colorMaps';
import type { Lot } from './lot';
import { PREMULTIPLIE, teinteEcran, type Matieres } from './matieres';
import { PIXEL_CONTOUR, SOMMET_ECRAN } from './nuanceurs/decor';
import { PIXEL_MASQUE, SOMMET_NU } from './nuanceurs/pieces';
import { dessinerPlein } from './plein';
import { ETAT } from './table';

/**
 * CONTOUR des pièces choisie et survolée, vu à TRAVERS les autres.
 *
 * ⚠ Teinter une panne prise entre deux tôles ne montrait rien : on n'en voyait que
 * la tranche. Son contour entier dit où elle passe et jusqu'où elle va. Et le
 * survol, qui change à chaque mouvement, ne redessine que lui.
 */

/** Demi-largeur du trait (px CSS). */
const DEMI_TRAIT = 1.4;

export class Contour {
  private readonly masque: THREE.WebGLRenderTarget;
  private readonly scene = new THREE.Scene();
  private readonly trait: THREE.RawShaderMaterial;
  /** Une pièce par marque : la choisie, puis la survolée. */
  private readonly marques: { readonly mesh: THREE.Mesh; rang: number | null }[];

  constructor(matieres: Matieres) {
    this.masque = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RGFormat, samples: 4, depthBuffer: false });
    this.marques = [new THREE.Vector4(1, 0, 0, 0), new THREE.Vector4(0, 1, 0, 0)].map((marque) => {
      const m = matieres.coupable(SOMMET_NU, PIXEL_MASQUE, {
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
        // Chaque marque a sa composante : le plus fort l'emporte, rien ne s'efface.
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        etat: ETAT.opaque,
      });
      m.uniforms['uMarque'] = { value: marque };
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.scene.add(mesh);
      return { mesh, rang: null };
    });
    this.trait = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader: SOMMET_ECRAN,
      fragmentShader: PIXEL_CONTOUR,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      ...PREMULTIPLIE,
      uniforms: {
        uMasque: { value: this.masque.texture },
        uPas: { value: new THREE.Vector2() },
        uTeinteChoix: { value: opaque(COULEUR_SELECTION, 1) },
        uTeinteSurvol: { value: opaque(0x2f8fe0, 0.9) },
      },
    });
  }

  dimensionner(largeur: number, hauteur: number, densite: number): void {
    this.masque.setSize(largeur, hauteur);
    const l = DEMI_TRAIT * densite;
    (this.trait.uniforms['uPas'] as THREE.IUniform<THREE.Vector2>).value.set(l / largeur, l / hauteur);
  }

  /** Pièces à entourer, par leur rang dans le lot. */
  marquer(lot: Lot, choisie: number | null, survolee: number | null): void {
    [choisie, survolee === choisie ? null : survolee].forEach((rang, k) => {
      const m = this.marques[k] as { mesh: THREE.Mesh; rang: number | null };
      m.rang = rang;
      m.mesh.visible = rang !== null;
      if (rang !== null) lot.extraire(m.mesh.geometry, rang);
    });
  }

  dessiner(renderer: THREE.WebGLRenderer, camera: THREE.Camera, cible: THREE.WebGLRenderTarget | null): void {
    if (this.marques.every((m) => m.rang === null)) return;
    renderer.setRenderTarget(this.masque);
    renderer.clear(true, false, false);
    renderer.render(this.scene, camera);
    dessinerPlein(renderer, this.trait, cible);
  }

  dispose(): void {
    this.masque.dispose();
    this.trait.dispose();
    for (const { mesh } of this.marques) mesh.geometry.dispose();
  }
}

function opaque(couleur: number, a: number): THREE.Vector4 {
  const c = teinteEcran(new THREE.Color(), couleur);
  return new THREE.Vector4(c.r, c.g, c.b, a);
}
