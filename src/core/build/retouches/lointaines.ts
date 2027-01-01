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
 *
 * Le bâtiment est le plus gros paquet de pièces, où qu'il soit : déplacé tout entier à
 * la main, ou doublé juste à côté, aucune de ses pièces n'en est loin.
 */
export function piecesLointaines(g: GridParams, m: Pick<StructuralModel, 'members' | 'haunches' | 'plates'>): Constat[] {
  // Jamais moins que le bâtiment lui-même : deux portiques, ou un pied et sa tête, ne sont pas loin l'un de l'autre.
  const loin = Math.max(A_COTE, buildingLength(g), g.span, ridgeHeight(g));
  // Les deux bouts d'une barre comptent chacun : étirée jusqu'à trois cents mètres, elle rejoindrait tout.
  const reperes: readonly (readonly [id: string, q: Vec3])[] = [
    ...m.members.flatMap((b) => [[b.id, b.start], [b.id, b.end]] as const),
    ...m.haunches.map((h) => [h.id, h.root] as const),
    ...m.plates.map((pl) => [pl.id, pl.origin] as const),
  ];
  const isolees = new Set((['x', 'y', 'z'] as const).flatMap((axe) => horsDuPlusGrosPaquet(reperes.map(([id, q]) => [id, q[axe]] as const), loin)));
  const message = `Cette pièce est à plus de ${Math.round(loin / 1000)} m du bâtiment : les plans d’ensemble rapetissent pour la montrer.`;
  return [...m.members, ...m.haunches, ...m.plates].filter(({ id }) => isolees.has(id)).map(({ id }) => ({ piece: id, nature: 'lointaine', message }));
}

/** Sur un axe, ce qu'un vide de plus de `loin` sépare du plus gros paquet. */
function horsDuPlusGrosPaquet(reperes: readonly (readonly [id: string, v: number])[], loin: number): string[] {
  const paquets: string[][] = [];
  let dernier = -Infinity;
  for (const [id, v] of [...reperes].sort((a, b) => a[1] - b[1])) {
    if (v - dernier > loin) paquets.push([]);
    paquets.at(-1)?.push(id);
    dernier = v;
  }
  const plusGros = Math.max(...paquets.map((l) => l.length));
  const batiment = paquets.findIndex((l) => l.length === plusGros);
  return paquets.flatMap((l, i) => (i === batiment ? [] : l));
}
