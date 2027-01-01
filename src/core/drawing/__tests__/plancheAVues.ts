import { DrawScene, pt } from '../scene';
import type { Sheet } from '../sheet';

/**
 * Une planche au 1:20, comme en porte un dossier :
 *  - une élévation de 100 × 100 mm de papier, au 1:20 ;
 *  - à sa droite, de 120 à 160, une platine de 400 × 600 au 1:10, percée d'un trou de 22 ;
 *  - au-dessus, à 120, une barre au 1:20 dont la vue saute 3 000 mm entre 70 et 76.
 */
export function plancheAVues(id = 'vues'): Sheet {
  const s = new DrawScene();
  s.rectangle(pt(0, 0), pt(100, 100));
  s.vue(0, { echelle: 20 });
  s.rectangle(pt(120, 0), pt(160, 60));
  s.trou(pt(130, 10), 1.1, 0.5);
  s.vue(1, { echelle: 10 });
  s.rectangle(pt(0, 120), pt(160, 130));
  s.ligne(pt(70, 118), pt(70, 132), 'contour-fin');
  s.vue(3, { echelle: 20, sauts: [{ x0: 70, x1: 76, reel: 3000 }] });
  return { id, kind: 'detail', titre: id, format: 'A3', echelle: 20, scene: s };
}

/** Longueur réelle de la barre : 154 mm de papier au 1:20, et ce que la vue saute. */
export const LONGUEUR_DE_LA_BARRE = 154 * 20 + 3000;
