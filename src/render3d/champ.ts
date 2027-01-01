import type * as THREE from 'three';
import type { Projeter } from './calque';
import { Cueillette, type Touche } from './cueillette';
import type { Plan } from './geometrie/tranche';
import { ETAT, type Etat } from './gpu/table';
import type { PieceVue } from './pieces';
import type { Regard } from './regard';

/**
 * CHAMP — ce que la vue montre, et ce qui s'y trouve sous le pointeur.
 *
 * Un regard, une taille, des pièces : ni carte graphique, ni écran. Désigner,
 * mesurer, éditer visent tous à travers lui, et un test le tient comme eux.
 */

/** Rayon de rattrapage du pointeur (px) : une tige de douze se saisit de loin. */
const RATTRAPAGE = 5;

export class Champ {
  /** Taille de la vue (px). */
  readonly taille = { l: 1, h: 1 };
  private lesPieces: readonly PieceVue[] = [];
  private etats: readonly Etat[] = [];
  private rangs = new Map<string, number[]>();
  private readonly cueillette = new Cueillette();
  /** Le rayon en cours traverse les cordons : on cherche la pièce qu'ils soudent. */
  private aTravers = false;

  constructor(
    readonly regard: Regard,
    /** Un cordon se désigne-t-il comme une pièce ? */
    private readonly cordons = false,
  ) {
    this.cueillette.filtrer((k) => this.designable(k));
  }

  /* ---------------- Ce qui s'y trouve ---------------- */

  get pieces(): readonly PieceVue[] {
    return this.lesPieces;
  }

  poser(pieces: readonly PieceVue[]): void {
    this.lesPieces = pieces;
    this.etats = pieces.map(() => ETAT.opaque);
    this.rangs = new Map();
    pieces.forEach((p, k) => {
      if (!this.seDesigne(p)) return;
      for (const id of p.vaut) {
        const l = this.rangs.get(id);
        if (l) l.push(k);
        else this.rangs.set(id, [k]);
      }
    });
    this.cueillette.poser(pieces);
  }

  montrer(etats: readonly Etat[]): void {
    this.etats = etats;
  }

  couper(plan: Plan | null): void {
    this.cueillette.couper(plan);
  }

  /** Rangs de ce qui montre cette pièce : un seul, sauf pour une soudure déposée des deux côtés. */
  rangsDe(id: string): readonly number[] {
    return this.rangs.get(id) ?? [];
  }

  piece(id: string): PieceVue | undefined {
    return this.lesPieces[this.rangsDe(id)[0] ?? -1];
  }

  /** On désigne une pièce, jamais ce qui la suit — façonné, ou cordon hors de l'édition. */
  private seDesigne(p: PieceVue): boolean {
    return p.suit.length === 0 || (this.cordons && p.famille === 'cordon');
  }

  /** Une pièce masquée ou estompée ne se désigne pas : on voit au travers. */
  private designable(rang: number): boolean {
    const p = this.lesPieces[rang];
    return p !== undefined && this.etats[rang] === ETAT.opaque && this.seDesigne(p) && !(this.aTravers && p.famille === 'cordon');
  }

  /** Se voit-elle en plein ? */
  montree(id: string): boolean {
    return this.rangsDe(id).some((k) => this.etats[k] === ETAT.opaque);
  }

  /** Les pièces que l'on peut désigner. */
  *designables(): Generator<PieceVue> {
    for (let k = 0; k < this.lesPieces.length; k++) if (this.designable(k)) yield this.lesPieces[k] as PieceVue;
  }

  /* ---------------- Du pointeur à l'espace, et retour ---------------- */

  /** Rayon qui passe par un pixel. */
  tirer(x: number, y: number): THREE.Ray {
    return this.regard.tirer(x, y, this.taille);
  }

  /** Pièce sous un pixel, ou tout près. `sansCordon` : la pièce que cache un cordon, plutôt que lui. */
  viser(x: number, y: number, sansCordon = false): Touche | null {
    this.aTravers = sansCordon;
    const t = this.cueillette.viser((dx, dy) => this.tirer(x + dx, y + dy), RATTRAPAGE);
    this.aTravers = false;
    return t;
  }

  /** Normale de la face touchée, sortant du métal. */
  normale(t: Touche): THREE.Vector3 {
    return this.cueillette.normale(t);
  }

  /** De l'espace aux pixels, sous le regard de cet instant. */
  projeter(): Projeter {
    return this.regard.projection(this.taille);
  }

  /** Millimètres par pixel, à la profondeur d'un point. */
  maille(p: THREE.Vector3): number {
    return this.regard.maille(p, this.taille.h);
  }

  /** Distance de l'œil à un point ; `null` si une pièce le cache. */
  recul(p: THREE.Vector3): number | null {
    const v = this.voir(p);
    return v && v.enfoui === 0 ? v.d : null;
  }

  /** Distance de l'œil à un point, et de combien il est derrière ce que l'on voit à sa place (mm). */
  voir(p: THREE.Vector3): { readonly d: number; readonly enfoui: number } | null {
    const e = this.projeter()(p);
    if (!e) return null;
    const r = this.tirer(e.x, e.y);
    const d = p.clone().sub(r.origin).dot(r.direction);
    const t = this.cueillette.toucher(r, d - 2);
    return { d, enfoui: t ? d - t.t : 0 };
  }
}
