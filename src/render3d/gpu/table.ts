import * as THREE from 'three';
import type { Pose } from '../geometrie/forme';

/**
 * TABLE DES PIÈCES — une ligne par pièce, lue par la carte graphique.
 *
 * ⚠ C'est elle qui remplace un maillage et un matériau par pièce. Les sommets de
 * tout le bâtiment tiennent dans un seul lot ; chacun porte le rang de sa pièce,
 * et va chercher ici sa place, sa couleur, son état. Teinter, masquer ou déplacer
 * une pièce, c'est écrire quelques nombres : aucune géométrie n'est retouchée.
 */

/** Cases par pièce, et pièces par ligne de texture. ⚠ Répétés dans `LIRE_TABLE`. */
const CASES = 8;
const PAR_LIGNE = 128;

/** Ce que montre une pièce. */
export const ETAT = { cache: 0, opaque: 1, fantome: 2 } as const;
export type Etat = (typeof ETAT)[keyof typeof ETAT];

/**
 * Grain de surface, dessiné par la carte : zinc fleuri, vagues d'un cordon… Les
 * tôles de l'enveloppe ferment la liste : bac nervuré, puis façonné posé dessus.
 */
export const MOTIF = { peint: 0, zinc: 1, cordon: 2, bac: 3, faconne: 4 } as const;

export interface Surface {
  /** Couleur d'affichage (sRGB, 0xRRGGBB). */
  readonly couleur: number;
  readonly metal: number;
  readonly rugosite: number;
  readonly motif: number;
}

export class Table {
  texture: THREE.DataTexture;
  private donnees: Float32Array<ArrayBuffer>;
  private lignes = 0;
  private readonly teinte = new THREE.Color();

  constructor() {
    this.donnees = new Float32Array(0);
    this.texture = this.allouer(1);
  }

  /** Assure la place de `n` pièces ; rend vrai si la texture a changé. */
  reserver(n: number): boolean {
    const lignes = Math.max(1, Math.ceil(n / PAR_LIGNE));
    if (lignes <= this.lignes) return false;
    this.texture.dispose();
    this.texture = this.allouer(Math.ceil(lignes * 1.25));
    return true;
  }

  private allouer(lignes: number): THREE.DataTexture {
    const avant = this.donnees;
    this.lignes = lignes;
    this.donnees = new Float32Array(lignes * PAR_LIGNE * CASES * 4);
    this.donnees.set(avant);
    const t = new THREE.DataTexture(this.donnees, PAR_LIGNE * CASES, lignes, THREE.RGBAFormat, THREE.FloatType);
    t.needsUpdate = true;
    return t;
  }

  private ecrire(rang: number, laCase: number, a: number, b: number, c: number, d: number): void {
    const k = (rang * CASES + laCase) * 4;
    this.donnees[k] = a;
    this.donnees[k + 1] = b;
    this.donnees[k + 2] = c;
    this.donnees[k + 3] = d;
    this.texture.needsUpdate = true;
  }

  /** Place de la pièce : trois lignes de matrice, la quatrième colonne est l'origine. */
  poser(rang: number, { x, y, z, o }: Pose): void {
    this.ecrire(rang, 0, x.x, y.x, z.x, o.x);
    this.ecrire(rang, 1, x.y, y.y, z.y, o.y);
    this.ecrire(rang, 2, x.z, y.z, z.z, o.z);
  }

  teinter(rang: number, s: Surface): void {
    const c = this.teinte.setHex(s.couleur);
    const k = (rang * CASES + 3) * 4;
    this.ecrire(rang, 3, c.r, c.g, c.b, this.donnees[k + 3] as number);
    this.ecrire(rang, 4, s.metal, s.rugosite, s.motif, this.donnees[k + 7] as number);
  }

  montrer(rang: number, etat: Etat): void {
    this.donnees[(rang * CASES + 3) * 4 + 3] = etat;
    this.texture.needsUpdate = true;
  }

  etatDe(rang: number): Etat {
    return this.donnees[(rang * CASES + 3) * 4 + 3] as Etat;
  }

  /** Lueur de sélection, de 0 à 1. */
  allumer(rang: number, lueur: number): void {
    this.donnees[(rang * CASES + 4) * 4 + 3] = lueur;
    this.texture.needsUpdate = true;
  }

  /** Plus petite dimension de la section (mm) : en dessous de quelques pixels, ses arêtes s'effacent. */
  affiner(rang: number, finesse: number): void {
    this.ecrire(rang, 5, finesse, 0, 0, 0);
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Lecture de la table dans un nuanceur de sommets. */
export const LIRE_TABLE = /* glsl */ `
uniform highp sampler2D uTable;
vec4 laCase(int rang, int k) {
  return texelFetch(uTable, ivec2((rang & 127) * 8 + k, rang >> 7), 0);
}
`;
