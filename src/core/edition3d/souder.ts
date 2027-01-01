import { getProfile } from '../catalog/index';
import { gorgeUsuelle } from '../geometry/weld';
import type { ProjectParams } from '../model/project';
import { estTole, ordreDeSoudage } from '../build/connections/appuis';
import { cordonEntre, paroiMini, souduresDesToles } from '../build/connections/soudures';
import type { StructuralModel } from '../build/types';
import { Carnet, type Retouche } from './carnet';
import { lexique } from './lexique';
import { tracerCordon, type CordonTrace } from './tracer';
import { ancrer, positionLibre } from './toles';

/**
 * SOUDER une pièce sur une autre.
 */

/** Le cordon que l'on déposerait là : la règle d'atelier, à corriger au besoin. */
export type CordonPropose = Pick<CordonTrace, 'type' | 'gorge' | 'longueur' | 'at'>;

export function cordonProbable(m: StructuralModel, une: string, autre: string): CordonPropose | null {
  const lx = lexique(m);
  const [a, b] = dansLOrdre(m, [une, autre]).map((id) => lx.barres.get(id) ?? lx.toles.get(id) ?? lx.jarrets.get(id));
  if (!a || !b || a === b) return null;
  const paroi = (x: typeof a): number => ('thickness' in x ? x.thickness : paroiMini(getProfile(x.profileId)));
  const { type, longueur, at } = cordonEntre(a, b);
  return { type, gorge: gorgeUsuelle(paroi(a), paroi(b)), longueur: Math.round(longueur), at };
}

/** La pièce porteuse, puis celle qu'on soude dessus, dans quelque ordre qu'on les ait cliquées. */
function dansLOrdre(m: StructuralModel, entre: readonly [string, string]): readonly [string, string] {
  const lx = lexique(m);
  const [a, b] = entre.map((id) => lx.barres.get(id) ?? lx.toles.get(id) ?? lx.jarrets.get(id));
  if (!a || !b) return entre;
  // En vrac, une tôle prend la barre pour porteuse, même quand elle en coiffe le bout.
  const [porteuse, soudee] = estTole(a) && a.porteur === null && lx.barres.has(b.id) ? [b, a] : ordreDeSoudage(a, b);
  return [porteuse.id, soudee.id];
}

export interface Soudage {
  readonly retouche: Retouche;
  /** Le cordon posé. */
  readonly cordon: string;
}

/**
 * ⚠ Une tôle ajoutée EN VRAC, soudée sur une barre, part désormais avec elle : elle
 * en suit les déplacements et prend son repère d'assemblage. Le générateur lui pose
 * alors son cordon ; en écrire un second compterait la soudure deux fois.
 */
export function souder(p: ProjectParams, m: StructuralModel, s: CordonTrace): Soudage | null {
  const entre = dansLOrdre(m, s.entre);
  const [porteuse, soudee] = entre;
  const c = new Carnet(p);
  const libre = c.toles.lire(soudee);
  const barre = lexique(m).barres.get(porteuse);
  if (libre && libre.porteur === null && barre) {
    c.toles.poser(soudee, positionLibre({ ...libre, porteur: barre.id }, ancrer(barre, libre.origine, libre.u, libre.v)));
    const pl = m.plates.find((x) => x.id === soudee);
    const poses = pl ? souduresDesToles(p, [{ ...pl, porteur: barre.id }], m.haunches, new Map([[barre.id, barre]])) : [];
    const [w] = poses;
    if (!w) return null;
    const champs = {
      ...(w.type === s.type ? {} : { type: s.type }),
      ...(Math.abs(w.length - s.longueur) < 1 ? {} : { longueur: s.longueur }),
      ...(w.throat === s.gorge ? {} : { gorge: s.gorge }),
      ...(s.continu ? {} : { continu: false }),
    };
    // Une platine d'about en reçoit trois, chacun à sa gorge : ceux-là se reprennent un par un.
    if (poses.length === 1 && Object.keys(champs).length > 0) c.completer('soudures', w.id, champs);
    return { retouche: c.rendre(), cordon: w.id };
  }
  const r = tracerCordon(p, m, { ...s, entre });
  return r && { retouche: { freeMembers: r.freeMembers, retouches3d: r.retouches3d }, cordon: r.crees[0] as string };
}
