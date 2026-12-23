import type { Vec3 } from '../../math/vec3';
import { buildingLength, ridgeHeight, type GridParams } from '../../model/grid';
import type { Constat, StructuralModel } from '../types';

/** En deçà, une pièce accompagne le bâtiment : un auvent, une passerelle, un râtelier (mm). */
const A_COTE = 30_000;

/**
 * PIÈCES POSÉES LOIN DU BÂTIMENT — un zéro de trop dans une distance.
 *
 * ⚠ Les plans d'ensemble montrent tout ce que porte le modèle. Une panne envoyée à
 * trois cents mètres les faisait passer au 1:1000 : le bâtiment n'y était plus qu'une
 * tache, et rien ne disait laquelle de ses pièces en était la cause.
 */
export function piecesLointaines(g: GridParams, m: Pick<StructuralModel, 'members' | 'haunches' | 'plates'>): Constat[] {
  const [L, H] = [buildingLength(g), ridgeHeight(g)];
  const loin = Math.max(A_COTE, L, g.span);
  const ecart = (q: Vec3): number => Math.max(-q.x, q.x - L, -q.y, q.y - g.span, -q.z, q.z - H);
  const message = `Cette pièce est à plus de ${Math.round(loin / 1000)} m du bâtiment : les plans d’ensemble rapetissent pour la montrer.`;
  return [
    ...m.members.filter((b) => ecart(b.start) > loin || ecart(b.end) > loin),
    ...m.haunches.filter((h) => ecart(h.root) > loin),
    ...m.plates.filter((pl) => ecart(pl.origin) > loin),
  ].map(({ id }) => ({ piece: id, nature: 'lointaine', message }));
}
