import * as THREE from 'three';
import type { Vec3 } from '../../core/math/vec3';
import { formeDeFixation, type Fixation, type Genre } from '../geometrie/boulon';
import { ETAT, type Etat } from './table';

/**
 * BOULONNERIE À L'ÉCRAN — trois formes, posées des milliers de fois.
 *
 * ⚠ Un boulon complet compte trois cents facettes ; vu de l'autre bout du hangar,
 * il fait deux pixels. À chaque image, on trie donc : la forme complète pour ceux
 * qu'on peut lire, deux prismes pour ceux qu'on devine, rien au-delà. Le tri de
 * cinq mille boulons prend un dixième de milliseconde, et c'est lui qui rend
 * possibles les rondelles et les chanfreins.
 */

const GENRES: readonly Genre[] = ['boulon', 'ancrage', 'ecrous'];

/** Diamètre nominal à l'écran (px) : au-dessus, la forme complète ; au-dessous, plus rien. */
const PX_COMPLET = 4;
const PX_VISIBLE = 0.7;

/** Fixations par ligne de texture, quatre cases chacune. ⚠ Répété dans `POSER`. */
const PAR_LIGNE = 256;

/** Une forme et la liste des fixations qui la portent à cette image. */
interface Tirage {
  rangs: THREE.InstancedBufferAttribute;
  readonly geometries: readonly THREE.InstancedBufferGeometry[];
  n: number;
}

export class Boulonnerie {
  texture: THREE.DataTexture;
  /** Géométries de l'image : une forme complète et une légère par genre. */
  readonly formes: THREE.InstancedBufferGeometry[] = [];
  /** Géométries des ombres : la forme légère pour tous. */
  readonly ombres: THREE.InstancedBufferGeometry[] = [];

  private fixations: readonly Fixation[] = [];
  private donnees = new Float32Array(PAR_LIGNE * 16);
  private tirages: { complet: Tirage; leger: Tirage }[] = [];

  constructor() {
    this.texture = this.versTexture();
    for (const genre of GENRES) {
      const [complet, leger] = [true, false].map((detail): Tirage => {
        const rangs = new THREE.InstancedBufferAttribute(new Float32Array(0), 1);
        const forme = geometrieDe(genre, detail);
        const ombre = detail ? geometrieDe(genre, false) : forme;
        this.formes.push(forme);
        this.ombres.push(ombre);
        return { rangs, geometries: detail ? [forme, ombre] : [forme], n: 0 };
      }) as [Tirage, Tirage];
      this.tirages.push({ complet, leger });
    }
  }

  /** Pose les fixations d'un modèle. Rend vrai si la texture a changé d'objet. */
  composer(fixations: readonly Fixation[]): boolean {
    this.fixations = fixations;
    const lignes = Math.max(1, Math.ceil(fixations.length / PAR_LIGNE));
    const taille = lignes * PAR_LIGNE * 16;
    const agrandie = taille > this.donnees.length;
    if (agrandie) {
      this.texture.dispose();
      this.donnees = new Float32Array(taille);
      this.texture = this.versTexture();
    }
    const v = this.donnees;
    fixations.forEach((f, i) => {
      v.set(
        [
          f.at.x, f.at.y, f.at.z, f.d,
          f.axe.x, f.axe.y, f.axe.z, f.serrage,
          f.travers.x, f.travers.y, f.travers.z, f.longueur,
          ETAT.opaque, 0, 0, 0,
        ],
        i * 16,
      );
    });
    this.texture.needsUpdate = true;
    GENRES.forEach((genre, g) => {
      const n = fixations.filter((f) => f.genre === genre).length;
      const t = this.tirages[g] as { complet: Tirage; leger: Tirage };
      for (const x of [t.complet, t.leger]) reserverRangs(x, n);
    });
    return agrandie;
  }

  /** État de chaque fixation : elle suit les pièces qu'elle serre. */
  montrer(etat: (f: Fixation) => Etat): void {
    this.fixations.forEach((f, i) => {
      this.donnees[i * 16 + 12] = etat(f);
    });
    this.texture.needsUpdate = true;
  }

  /**
   * Trie les fixations pour une caméra. `echelle` : pixels d'une longueur d'un
   * millimètre vue à un millimètre.
   */
  trier(camera: THREE.Camera, echelle: number): void {
    const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    /** Coordonnée d'écran `k` (0 : x, 1 : y, 3 : profondeur) d'un point. */
    const vers = (k: 0 | 1 | 3, p: Vec3): number =>
      (m[k] as number) * p.x + (m[k + 4] as number) * p.y + (m[k + 8] as number) * p.z + (m[k + 12] as number);
    const pente = Math.max(...([0, 1] as const).map((k) => Math.hypot(m[k] as number, m[k + 4] as number, m[k + 8] as number)));
    for (const { complet, leger } of this.tirages) {
      complet.n = 0;
      leger.n = 0;
    }
    this.fixations.forEach((f, i) => {
      if (this.donnees[i * 16 + 12] === ETAT.cache) return;
      const w = vers(3, f.at);
      const px = (f.d * echelle) / Math.max(w, 1e-3);
      if (w < -f.longueur || px < PX_VISIBLE) return;
      // Hors champ, à la taille de la fixation près : inutile de la dessiner.
      const bord = Math.abs(w) + (f.d * 2 + f.serrage + f.longueur) * pente;
      if (Math.abs(vers(0, f.at)) > bord || Math.abs(vers(1, f.at)) > bord) return;
      const t = this.tirages[GENRES.indexOf(f.genre)] as { complet: Tirage; leger: Tirage };
      const l = px > PX_COMPLET ? t.complet : t.leger;
      (l.rangs.array as Float32Array)[l.n++] = i;
    });
    for (const { complet, leger } of this.tirages) {
      for (const l of [complet, leger]) {
        for (const g of l.geometries) g.instanceCount = l.n;
        if (l.n > 0) l.rangs.needsUpdate = true;
      }
    }
  }

  private versTexture(): THREE.DataTexture {
    const t = new THREE.DataTexture(
      this.donnees,
      PAR_LIGNE * 4,
      this.donnees.length / (PAR_LIGNE * 16),
      THREE.RGBAFormat,
      THREE.FloatType,
    );
    t.needsUpdate = true;
    return t;
  }

  dispose(): void {
    this.texture.dispose();
    for (const g of [...this.formes, ...this.ombres]) g.dispose();
  }
}

function geometrieDe(genre: Genre, detail: boolean): THREE.InstancedBufferGeometry {
  const s = formeDeFixation(genre, detail);
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(s.positions, 3));
  g.setAttribute('normale', new THREE.BufferAttribute(s.normales, 4, true));
  g.setIndex(new THREE.BufferAttribute(s.indices, 1));
  g.instanceCount = 0;
  return g;
}

/** Place pour `n` rangs ; l'attribut est refait quand il est trop court. */
function reserverRangs(t: Tirage, n: number): void {
  if (n <= t.rangs.array.length) return;
  const rangs = new THREE.InstancedBufferAttribute(new Float32Array(Math.ceil(n * 1.3)), 1);
  rangs.setUsage(THREE.DynamicDrawUsage);
  t.rangs = rangs;
  for (const g of t.geometries) {
    g.dispose();
    g.setAttribute('rang', rangs);
  }
}
