import * as THREE from 'three';
import { COULEUR_SELECTION } from '../colorMaps';
import type { Lot, Plage } from './lot';
import { PREMULTIPLIE, teinteEcran, type Matieres } from './matieres';
import { PIXEL_CONTOUR, SOMMET_ECRAN } from './nuanceurs/decor';
import { PIXEL_MASQUE, SOMMET_NU } from './nuanceurs/pieces';
import { dessinerPlein } from './plein';
import { ETAT } from './table';

/**
 * CONTOUR des pièces choisies et de la pièce survolée, vu à TRAVERS les autres.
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
  /** Deux marques : les pièces choisies, puis celles que l'on survole. */
  private readonly marques: readonly Marque[];
  /** Pièces choisies dont la marque est à jour. */
  private choisies: { readonly lot: readonly Plage[]; readonly rangs: readonly number[] } = { lot: [], rangs: [] };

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
      return { mesh, seule: mesh.geometry, plusieurs: new THREE.BufferGeometry() };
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
  marquer(lot: Lot, choisies: readonly number[], survolees: readonly number[]): void {
    const [choix, survol] = this.marques as [Marque, Marque];
    // Le survol change à chaque mouvement, la sélection non : on ne la recompose que pour elle.
    if (this.choisies.lot !== lot.plages || this.choisies.rangs !== choisies) {
      this.choisies = { lot: lot.plages, rangs: choisies };
      extraire(lot, choix, choisies);
    }
    extraire(lot, survol, survolees.filter((k) => !choisies.includes(k)));
  }

  dessiner(renderer: THREE.WebGLRenderer, camera: THREE.Camera, cible: THREE.WebGLRenderTarget | null): void {
    if (this.marques.every((m) => !m.mesh.visible)) return;
    renderer.setRenderTarget(this.masque);
    renderer.clear(true, false, false);
    renderer.render(this.scene, camera);
    dessinerPlein(renderer, this.trait, cible);
  }

  dispose(): void {
    this.masque.dispose();
    this.trait.dispose();
    for (const { seule, plusieurs } of this.marques) {
      seule.dispose();
      plusieurs.dispose();
    }
  }
}

/** Une pièce seule se dessine sur l'index du lot ; plusieurs ont le leur. */
interface Marque {
  readonly mesh: THREE.Mesh;
  readonly seule: THREE.BufferGeometry;
  readonly plusieurs: THREE.BufferGeometry;
}

function extraire(lot: Lot, { mesh, seule, plusieurs }: Marque, rangs: readonly number[]): void {
  mesh.visible = rangs.length > 0;
  mesh.geometry = rangs.length > 1 ? plusieurs : seule;
  if (rangs.length > 1) lot.extraireTout(plusieurs, rangs);
  else if (rangs.length === 1) lot.extraire(seule, rangs[0] as number);
}

function opaque(couleur: number, a: number): THREE.Vector4 {
  const c = teinteEcran(new THREE.Color(), couleur);
  return new THREE.Vector4(c.r, c.g, c.b, a);
}
