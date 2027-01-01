import type { Member } from '../../geometry/member';
import type { Pt2 } from '../../geometry/section';
import { dot, sub, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { A_LA_MAIN, estAjoutee, placeDansLaTole } from '../../model/retouches3d';
import { trousSeuls } from '../bolts';
import { plateFrame } from '../connections/geom';
import type { Constat, Plate } from '../types';

/**
 * Trous du générateur que la main a laissés SANS VIS-À-VIS : ils ne reçoivent plus de
 * boulon, et l'assemblage qu'ils promettaient n'y est plus. Ceux qu'elle a percés
 * elle-même ne promettaient rien.
 */
export function sansVisAVis(p: ProjectParams, members: readonly Member[], plates: readonly Plate[]): Constat[] {
  const toles = new Map(plates.map((x) => [x.id, x]));
  const deLaMain = (t: { readonly piece: string; readonly centre: Vec3; readonly pour: string | null }): boolean => {
    const pl = toles.get(t.piece);
    if (!pl) return t.pour === A_LA_MAIN;
    if (estAjoutee(pl.id)) return true;
    const place = placeDansLaTole({ at: dansSonRepere(pl, t.centre) });
    return (p.retouches3d.trousDeTole[pl.id]?.ajoutes ?? []).some((h) => placeDansLaTole(h) === place);
  };
  const compte = new Map<string, number>();
  for (const t of trousSeuls(members, plates)) if (!deLaMain(t)) compte.set(t.piece, (compte.get(t.piece) ?? 0) + 1);
  const noms = new Map([...members, ...plates].map((x) => [x.id, x.position ? `${x.mark}, ${x.position}` : x.mark]));
  return [...compte].map(([piece, n]) => {
    const ou = noms.get(piece) ?? piece;
    return {
      piece,
      nature: 'sans-vis-a-vis',
      message: n > 1 ? `${n} trous n’ont plus rien en face d’eux (${ou}) : ils ne reçoivent pas de boulon.` : `Un trou n’a plus rien en face de lui (${ou}) : il ne reçoit pas de boulon.`,
    };
  });
}

function dansSonRepere(pl: Plate, q: Vec3): Pt2 {
  const { u, v } = plateFrame(pl);
  const d = sub(q, pl.origin);
  return { y: dot(d, u), z: dot(d, v) };
}
