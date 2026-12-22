import * as THREE from 'three';
import type { Solide } from '../geometrie/solide';

/**
 * LOT — tous les solides du bâtiment bout à bout, en un seul appel de dessin.
 *
 * ⚠ Une pièce par maillage, c'était 1 700 appels par image sur un hangar moyen, et
 * autant pour chaque carte d'ombres. Ici, deux : les surfaces, les arêtes.
 *
 * Quand une modification garde les mêmes tailles — un entraxe, une pente, une
 * coupe d'about —, seules les pièces changées sont recopiées, à leur place.
 */

/** Place d'une pièce dans les tampons du lot. */
export interface Plage {
  readonly solide: Solide;
  readonly sommet: number;
  readonly index: number;
  readonly arete: number;
}

/** Marge prise à chaque agrandissement : une pièce ajoutée ne réalloue pas tout. */
const MARGE = 1.3;

export class Lot {
  readonly surfaces = new THREE.BufferGeometry();
  readonly aretes = new THREE.BufferGeometry();
  plages: readonly Plage[] = [];

  private sommets = tampon(new Float32Array(0), 4);
  private normales = tampon(new Int16Array(0), 4, true);
  private index = tampon(new Uint32Array(0), 1);
  private traits = tampon(new Float32Array(0), 4);

  /**
   * Compose le lot. La pièce de rang k prend le rang k dans la table. Celles de rang
   * `tole` et au-delà se dessinent avec la seconde matière des surfaces. Rend le
   * nombre de pièces recopiées.
   */
  composer(solides: readonly Solide[], tole = solides.length): number {
    const refaites = this.ranger(solides);
    const debut = this.plages[tole]?.index ?? Infinity;
    this.surfaces.clearGroups();
    this.surfaces.addGroup(0, debut, 0);
    if (tole < solides.length) this.surfaces.addGroup(debut, Infinity, 1);
    return refaites;
  }

  private ranger(solides: readonly Solide[]): number {
    if (this.memesTailles(solides)) {
      let refaites = 0;
      const plages = [...this.plages];
      solides.forEach((s, k) => {
        const p = plages[k] as Plage;
        if (p.solide === s) return;
        plages[k] = { ...p, solide: s };
        this.copier(s, k, p);
        baliser(this.sommets, p.sommet * 4, (s.positions.length / 3) * 4);
        baliser(this.normales, p.sommet * 4, s.normales.length);
        baliser(this.index, p.index, s.indices.length);
        baliser(this.traits, p.arete * 8, (s.aretes.length / 6) * 8);
        refaites += 1;
      });
      this.plages = plages;
      return refaites;
    }

    const plages: Plage[] = [];
    let [sommet, index, arete] = [0, 0, 0];
    for (const s of solides) {
      plages.push({ solide: s, sommet, index, arete });
      sommet += s.positions.length / 3;
      index += s.indices.length;
      arete += s.aretes.length / 6;
    }
    this.agrandir(sommet, index, arete);
    solides.forEach((s, k) => this.copier(s, k, plages[k] as Plage));
    for (const [t, n] of [
      [this.sommets, sommet * 4],
      [this.normales, sommet * 4],
      [this.index, index],
      [this.traits, arete * 8],
    ] as const) {
      t.clearUpdateRanges();
      baliser(t, 0, n);
    }
    this.surfaces.setDrawRange(0, index);
    this.aretes.setDrawRange(0, arete * 2);
    this.plages = plages;
    return solides.length;
  }

  /** Fait de `g` les seules surfaces de la pièce `rang`, sans rien recopier. */
  extraire(g: THREE.BufferGeometry, rang: number): void {
    const p = this.plages[rang];
    if (!p) return g.setDrawRange(0, 0);
    g.setAttribute('position', this.sommets);
    g.setAttribute('normale', this.normales);
    g.setIndex(this.index);
    g.setDrawRange(p.index, p.solide.indices.length);
  }

  /**
   * Fait de `g` les surfaces de plusieurs pièces, leurs indices mis bout à bout.
   *
   * ⚠ `g` emprunte les sommets du lot et garde un index à elle, qui ne fait que
   * grandir. La libérer pour la refaire emporterait aussi les sommets de tout le
   * bâtiment : la carte ne sait pas qu'ils sont partagés.
   */
  extraireTout(g: THREE.BufferGeometry, rangs: readonly number[]): void {
    const plages = rangs.flatMap((k) => this.plages[k] ?? []);
    const n = plages.reduce((s, p) => s + p.solide.indices.length, 0);
    let suite = g.getIndex();
    if (!suite || suite.array.length < n) suite = tampon(new Uint32Array(Math.ceil(n * MARGE)), 1);
    let d = 0;
    for (const { index, solide } of plages) {
      const l = solide.indices.length;
      (suite.array as Uint32Array).set((this.index.array as Uint32Array).subarray(index, index + l), d);
      d += l;
    }
    suite.clearUpdateRanges();
    baliser(suite, 0, n);
    g.setAttribute('position', this.sommets);
    g.setAttribute('normale', this.normales);
    g.setIndex(suite);
    g.setDrawRange(0, n);
  }

  private memesTailles(solides: readonly Solide[]): boolean {
    return (
      solides.length === this.plages.length &&
      solides.every((s, k) => {
        const a = (this.plages[k] as Plage).solide;
        return (
          a === s ||
          (a.positions.length === s.positions.length &&
            a.indices.length === s.indices.length &&
            a.aretes.length === s.aretes.length)
        );
      })
    );
  }

  private agrandir(sommet: number, index: number, arete: number): void {
    if (sommet * 4 > this.sommets.array.length) {
      const n = Math.ceil(sommet * MARGE);
      this.sommets = tampon(new Float32Array(n * 4), 4);
      this.normales = tampon(new Int16Array(n * 4), 4, true);
      this.surfaces.dispose();
      this.surfaces.setAttribute('position', this.sommets);
      this.surfaces.setAttribute('normale', this.normales);
    }
    if (index > this.index.array.length) {
      this.index = tampon(new Uint32Array(Math.ceil(index * MARGE)), 1);
      this.surfaces.dispose();
      this.surfaces.setIndex(this.index);
    }
    if (arete * 8 > this.traits.array.length) {
      this.traits = tampon(new Float32Array(Math.ceil(arete * MARGE) * 8), 4);
      this.aretes.dispose();
      this.aretes.setAttribute('position', this.traits);
    }
  }

  private copier(s: Solide, rang: number, p: Plage): void {
    const pos = this.sommets.array as Float32Array;
    const n = s.positions.length / 3;
    for (let i = 0, d = p.sommet * 4; i < n; i++, d += 4) {
      pos[d] = s.positions[i * 3] as number;
      pos[d + 1] = s.positions[i * 3 + 1] as number;
      pos[d + 2] = s.positions[i * 3 + 2] as number;
      pos[d + 3] = rang;
    }
    (this.normales.array as Int16Array).set(s.normales, p.sommet * 4);
    const idx = this.index.array as Uint32Array;
    for (let i = 0; i < s.indices.length; i++) idx[p.index + i] = (s.indices[i] as number) + p.sommet;
    const tr = this.traits.array as Float32Array;
    for (let i = 0, d = p.arete * 8; i < s.aretes.length; i += 3, d += 4) {
      tr[d] = s.aretes[i] as number;
      tr[d + 1] = s.aretes[i + 1] as number;
      tr[d + 2] = s.aretes[i + 2] as number;
      tr[d + 3] = rang;
    }
  }

  dispose(): void {
    this.surfaces.dispose();
    this.aretes.dispose();
  }
}

function tampon(a: Float32Array | Int16Array | Uint32Array, n: number, normalise = false): THREE.BufferAttribute {
  const t = new THREE.BufferAttribute(a, n, normalise);
  t.setUsage(THREE.DynamicDrawUsage);
  return t;
}

function baliser(t: THREE.BufferAttribute, debut: number, n: number): void {
  if (n === 0) return;
  t.addUpdateRange(debut, n);
  t.needsUpdate = true;
}
