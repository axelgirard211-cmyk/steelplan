import type { Plate } from '../../core/build/types';
import { contourDeTrou } from '../../core/geometry/holes';
import { cross, dot, normalize, scale, sub } from '../../core/math/vec3';
import { mm, type Forme, type Pose } from './forme';
import { taillerPrisme } from './prisme';
import { aire, cycleDe } from './region';
import { NATURE, Tailleur } from './solide';

/**
 * TÔLE — son contour, évidé de ses trous, monté sur son épaisseur. Ce qui est à
 * l'écran est ce qui sera découpé.
 */

/** Facettes d'un trou de tôle, et part du ciel vue de son fond. */
const FACETTES = 24;
const OUVERTURE_TROU = 0.3;

/** Repère d'une tôle : x suivant l'épaisseur, y et z ceux de son contour. */
export function poseDeTole(pl: Plate): Pose {
  const y = normalize(pl.u);
  const z = normalize(sub(pl.v, scale(y, dot(pl.v, y))));
  return { x: cross(y, z), y, z, o: pl.origin };
}

export function formeDeTole(pl: Plate): Forme {
  const cle = [
    't',
    mm(pl.thickness),
    pl.outline.map((q) => `${mm(q.y)},${mm(q.z)}`).join(' '),
    pl.holes
      .map((h) => `${mm(h.at.y)},${mm(h.at.z)},${h.d}${h.oblong ? `${h.oblong.sens}${h.oblong.longueur}` : ''}`)
      .join(' '),
  ].join('|');

  const tailler = (): ReturnType<Tailleur['solide']> => {
    const t = new Tailleur();
    const direct = cycleDe(pl.outline);
    const e = pl.thickness / 2;
    taillerPrisme(
      t,
      {
        exterieur: aire(direct) > 0 ? direct : cycleDe([...pl.outline].reverse()),
        vides: pl.holes.map((h) => cycleDe(contourDeTrou(h, FACETTES), OUVERTURE_TROU)),
      },
      { x: -e, py: 0, pz: 0 },
      { x: e, py: 0, pz: 0 },
    );
    for (const h of pl.holes) for (const x of [-e, e]) t.accroche(x, h.at.y, h.at.z, NATURE.centre);
    return t.solide();
  };
  return { cle, tailler, pose: poseDeTole(pl) };
}
