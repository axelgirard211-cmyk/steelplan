import * as THREE from 'three';

/** Projette un point de l'espace sur la vue, en pixels CSS — `null` s'il est derrière l'œil. */
export type Projeter = (p: THREE.Vector3) => { readonly x: number; readonly y: number } | null;

export function projection(camera: THREE.Camera, largeur: number, hauteur: number): Projeter {
  const m = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const v = new THREE.Vector4();
  return (p) => {
    v.set(p.x, p.y, p.z, 1).applyMatrix4(m);
    if (v.w <= 0) return null;
    return { x: ((v.x / v.w + 1) / 2) * largeur, y: ((1 - v.y / v.w) / 2) * hauteur };
  };
}

/** Ce qui se trace par-dessus la vue : files du bâtiment, cotes, repères d'un outil. */
export interface Traceur {
  /** A-t-il quelque chose à montrer ? */
  readonly utile: boolean;
  tracer(ctx: CanvasRenderingContext2D, projeter: Projeter, camera: THREE.Camera): void;
}

/**
 * CALQUE — le dessin posé par-dessus la vue : cotes mesurées, marque d'accrochage.
 *
 * ⚠ Un dessin en deux dimensions, et non des objets de la scène : le texte y est
 * net à toutes les tailles, les traits gardent leur épaisseur, et le même dessin
 * se repose tel quel sur une image exportée.
 */
export class Calque {
  readonly toile = document.createElement('canvas');
  private readonly ctx = this.toile.getContext('2d');
  private densite = 1;
  private vide = true;

  constructor() {
    this.toile.className = 'calque-3d';
    this.toile.setAttribute('aria-hidden', 'true');
  }

  dimensionner(largeur: number, hauteur: number, densite: number): void {
    this.densite = densite;
    this.toile.width = Math.round(largeur * densite);
    this.toile.height = Math.round(hauteur * densite);
  }

  /** Efface et retrace. Sans rien à montrer, la toile n'est même pas touchée. */
  peindre(traceurs: readonly Traceur[], camera: THREE.Camera): void {
    const { ctx } = this;
    const utiles = traceurs.filter((t) => t.utile);
    if (!ctx || (utiles.length === 0 && this.vide)) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.toile.width, this.toile.height);
    this.vide = utiles.length === 0;
    ctx.scale(this.densite, this.densite);
    tracerTous(ctx, utiles, camera, this.toile.width / this.densite, this.toile.height / this.densite);
  }
}

/** Trace tout ce qui est utile, sur une vue de `largeur` par `hauteur` (unités du contexte). */
export function tracerTous(
  ctx: CanvasRenderingContext2D,
  traceurs: readonly Traceur[],
  camera: THREE.Camera,
  largeur: number,
  hauteur: number,
): void {
  const projeter = projection(camera, largeur, hauteur);
  for (const t of traceurs) {
    if (!t.utile) continue;
    ctx.save();
    t.tracer(ctx, projeter, camera);
    ctx.restore();
  }
}
