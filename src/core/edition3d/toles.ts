import { memberFrame, type Member } from '../geometry/member';
import { dot, sub, v3, type Vec3 } from '../math/vec3';
import type { ToleLibre } from '../model/retouches3d';
import { longueurAxe } from '../build/connections/geom';
import { auNanometre } from './carnet';

/** Où se tient une tôle ajoutée : dans le repère de sa barre porteuse, ou dans celui du bâtiment. */
export type Ancrage = Pick<ToleLibre, 'origine' | 'u' | 'v' | 'depuis'>;

/**
 * Une place de l'espace, écrite dans le repère de la barre porteuse — depuis son
 * about le plus proche, pour qu'une oreille soudée en tête de poteau y reste
 * quand le poteau grandit.
 */
export function ancrer(porteur: Member | undefined, origine: Vec3, u: Vec3, v: Vec3): Ancrage {
  if (!porteur) return { origine: auNanometre(origine), u, v };
  const f = memberFrame(porteur);
  const dir = (d: Vec3): Vec3 => v3(dot(d, f.ax), dot(d, f.ay), dot(d, f.az));
  const deLOrigine = dir(sub(origine, porteur.start));
  const loin = deLOrigine.x > longueurAxe(porteur) / 2;
  return {
    origine: auNanometre(loin ? dir(sub(origine, porteur.end)) : deLOrigine),
    u: dir(u),
    v: dir(v),
    ...(loin ? { depuis: 'fin' as const } : {}),
  };
}

/** La même tôle, tenue ailleurs. */
export function positionLibre(t: ToleLibre, a: Ancrage): ToleLibre {
  const { depuis: _, ...reste } = t;
  return { ...reste, ...a };
}
