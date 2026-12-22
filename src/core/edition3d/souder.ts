import { getProfile } from '../catalog/index';
import { memberFrame, sectionPointAt, type Member } from '../geometry/member';
import type { Pt2 } from '../geometry/section';
import { gorgeUsuelle, type WeldType } from '../geometry/weld';
import { add, distance, dot, scale, sub, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { plateFrame } from '../build/connections/geom';
import { paroiMini, soudureDUneToleLibre, souduresDesToles } from '../build/connections/soudures';
import type { Plate, StructuralModel } from '../build/types';
import { Carnet, type Retouche } from './carnet';
import { lexique } from './lexique';
import { tracerCordon, type CordonTrace } from './tracer';
import { ancrer, positionLibre } from './toles';

/**
 * SOUDER une pièce sur une autre.
 */

/** Le cordon que l'on déposerait là : la règle d'atelier, à corriger au besoin. */
export type CordonPropose = Pick<CordonTrace, 'type' | 'gorge' | 'longueur' | 'at'>;

export function cordonProbable(m: StructuralModel, porteuse: string, soudee: string): CordonPropose | null {
  const lx = lexique(m);
  const paroi = (id: string): number | null => {
    const b = lx.barres.get(id) ?? lx.jarrets.get(id);
    return b ? paroiMini(getProfile(b.profileId)) : (lx.toles.get(id)?.thickness ?? null);
  };
  const [ta, tb] = [paroi(porteuse), paroi(soudee)];
  if (ta === null || tb === null || porteuse === soudee) return null;
  const gorge = gorgeUsuelle(ta, tb);
  const propose = (type: WeldType, longueur: number, at: Vec3): CordonPropose => ({ type, gorge, longueur: Math.round(longueur), at });

  const [sur, pose] = [lx.barres.get(porteuse), lx.barres.get(soudee)];
  if (pose) {
    // Une barre se soude par son about, sur tout le tour de son profil.
    const bout = aboutVers(pose, sur, lx.toles.get(porteuse));
    const pr = getProfile(pose.profileId);
    return propose('angle', pr.perimeter, sectionPointAt(memberFrame(pose), pose.start, bout === 'start' ? 0 : distance(pose.start, pose.end), { y: 0, z: pr.h / 2 }));
  }
  const pl = lx.toles.get(soudee);
  if (pl && sur) {
    const w = soudureDUneToleLibre(pl, sur);
    return propose(w.type, w.length, w.at);
  }
  const autre = lx.toles.get(porteuse);
  if (pl && autre) {
    const bord = bordContre(pl, autre);
    return propose('angle-double', bord.l, bord.at);
  }
  const h = lx.jarrets.get(soudee);
  return h ? propose('angle-double', distance(h.root, h.tip), h.tip) : propose('angle-double', 100, pl?.origin ?? (sur as Member).start);
}

/** Le bout de la barre qui regarde la pièce porteuse. */
function aboutVers(b: Member, sur: Member | undefined, tole: Plate | undefined): 'start' | 'end' {
  const loin = (q: Vec3): number => {
    if (tole) return distance(q, tole.origin);
    if (!sur) return 0;
    const f = memberFrame(sur);
    const s = Math.max(0, Math.min(distance(sur.start, sur.end), dot(sub(q, sur.start), f.ax)));
    return distance(q, add(sur.start, scale(f.ax, s)));
  };
  return loin(b.start) <= loin(b.end) ? 'start' : 'end';
}

/** Le bord d'une tôle le plus proche du plan d'une autre. */
function bordContre(pl: Plate, autre: Plate): { readonly l: number; readonly at: Vec3 } {
  const { u, v } = plateFrame(pl);
  const { n } = plateFrame(autre);
  return pl.outline
    .map((a, i) => {
      const b = pl.outline[(i + 1) % pl.outline.length] as Pt2;
      const at = add(pl.origin, add(scale(u, (a.y + b.y) / 2), scale(v, (a.z + b.z) / 2)));
      return { l: Math.hypot(b.y - a.y, b.z - a.z), at, ecart: Math.abs(dot(sub(at, autre.origin), n)) };
    })
    .filter((x) => x.l > 1)
    .reduce((x, y) => (y.ecart < x.ecart - 0.5 || (y.ecart < x.ecart + 0.5 && y.l > x.l) ? y : x));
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
  const [porteuse, soudee] = s.entre;
  const c = new Carnet(p);
  const libre = c.toles.lire(soudee);
  const barre = lexique(m).barres.get(porteuse);
  if (libre && libre.porteur === null && barre) {
    c.toles.poser(soudee, positionLibre({ ...libre, porteur: barre.id }, ancrer(barre, libre.origine, libre.u, libre.v)));
    const pl = m.plates.find((x) => x.id === soudee);
    const poses = pl ? souduresDesToles(p, [{ ...pl, porteur: barre.id }], new Map([[barre.id, barre]])) : [];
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
  const r = tracerCordon(p, m, s);
  return r && { retouche: { freeMembers: r.freeMembers, retouches3d: r.retouches3d }, cordon: r.crees[0] as string };
}
