import type * as THREE from 'three';
import { tracerTous, type Traceur } from './calque';
import type { Moteur } from './gpu/moteur';

/** Rend la main au navigateur, le temps d'une réponse à l'écran. */
const souffler = (): Promise<void> => new Promise((r) => setTimeout(r));

/**
 * IMAGE À EMPORTER — la vue affinée jusqu'au bout, cotes et files comprises, à la
 * largeur voulue. Elle ne dépend pas de l'écran : on l'imprime ou on la joint à un
 * devis.
 */
export async function photographier(
  moteur: Moteur,
  camera: THREE.Camera,
  cible: THREE.Vector3,
  traceurs: readonly Traceur[],
  { l, h }: { readonly l: number; readonly h: number },
  largeur: number,
  passes?: number,
): Promise<HTMLCanvasElement> {
  const hauteur = Math.round((largeur * h) / l);
  const toile = document.createElement('canvas');
  toile.width = largeur;
  toile.height = hauteur;
  const ctx = toile.getContext('2d');
  if (!ctx) throw new Error('Image 3D : ce navigateur ne donne pas de toile de dessin.');
  if (moteur.affinable) {
    ctx.putImageData(await moteur.photographier(camera, largeur, hauteur, souffler, passes), 0, 0);
  } else {
    moteur.dessiner(camera, cible);
    ctx.drawImage(moteur.renderer.domElement, 0, 0, largeur, hauteur);
  }
  ctx.scale(largeur / l, largeur / l);
  tracerTous(ctx, traceurs, camera, l, h);
  return toile;
}
