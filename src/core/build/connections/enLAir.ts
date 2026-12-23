import { getProfile } from '../../catalog/index';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { contient, cotesDe, longueur2 } from '../../geometry/polygone';
import { add, dot, lerp, scale, sub, type Vec3 } from '../../math/vec3';
import type { Plate } from '../types';
import { sectionVive } from './appuis';
import { plateFrame } from './geom';

/**
 * UNE TÔLE EN L'AIR — tirée à la main hors de sa barre, ou laissée derrière elle quand la
 * barre a pris un profil plus fin.
 *
 * ⚠ On ne cherche pas ici où passe le cordon, mais s'il y a du métal à souder : une tôle
 * enfoncée de travers dans une semelle, ou tangente à un tube, tient à sa barre sans que
 * deux faces s'y posent l'une sur l'autre.
 */
export function enLAir(pl: Plate, barre: Member): boolean {
  // Plus large que la barre, la tôle la coiffe ou s'en laisse traverser : ses bords n'en disent rien.
  if (aretesDeLaBarre(barre, pl).some(metalDeLaTole(pl))) return false;
  const dansLaBarre = metalDeLaBarre(barre);
  for (const q of bordsDeLaTole(pl)) if (dansLaBarre(q)) return false;
  return true;
}

/** Jeu qu'un cordon rattrape encore (mm), et pas des points essayés le long d'un bord. */
const JEU = 3;
const PAS = 5;

/** Ce point est-il dans le métal de la pièce, au jeu d'un cordon près ? */
type Metal = (q: Vec3) => boolean;

export function metalDeLaBarre(m: Member, jeu = JEU): Metal {
  const f = memberFrame(m);
  const section = sectionVive(getProfile(m.profileId));
  return (x) => {
    const d = sub(x, m.start);
    const [s, q] = [dot(d, f.ax), { y: dot(d, f.ay), z: dot(d, f.az) }];
    return contient(section, q, jeu) && s > fibreAbscissa(f, m.start, m.cutStart, q) - jeu && s < fibreAbscissa(f, m.start, m.cutEnd, q) + jeu;
  };
}

export function metalDeLaTole(pl: Plate, jeu = JEU): Metal {
  const { u, v, n } = plateFrame(pl);
  return (x) => {
    const d = sub(x, pl.origin);
    return Math.abs(dot(d, n)) < pl.thickness / 2 + jeu && contient(pl.outline, { y: dot(d, u), z: dot(d, v) }, jeu);
  };
}

/** Tout le long de ses bords, en son milieu puis sur ses deux faces. */
function* bordsDeLaTole(pl: Plate): Generator<Vec3> {
  const { u, v, n } = plateFrame(pl);
  for (const k of [0, -0.5, 0.5]) {
    const o = add(pl.origin, scale(n, k * pl.thickness));
    for (const { a, b } of cotesDe(pl.outline)) {
      const [p, q] = [a, b].map((x) => add(o, add(scale(u, x.y), scale(v, x.z)))) as [Vec3, Vec3];
      const nb = Math.ceil(longueur2(a, b) / PAS);
      for (let i = 0; i < nb; i++) yield lerp(p, q, i / nb);
    }
  }
}

/** Sur chaque arête de la barre : ses deux bouts, et le point le plus proche du plan de la tôle. */
function aretesDeLaBarre(m: Member, pl: Plate): Vec3[] {
  const f = memberFrame(m);
  const { n } = plateFrame(pl);
  const cos = dot(f.ax, n);
  return sectionVive(getProfile(m.profileId)).flatMap((q) => {
    const [s0, s1] = [fibreAbscissa(f, m.start, m.cutStart, q), fibreAbscissa(f, m.start, m.cutEnd, q)];
    const s = Math.abs(cos) < 1e-6 ? s0 : dot(sub(pl.origin, sectionPointAt(f, m.start, 0, q)), n) / cos;
    return [s0, s1, Math.max(s0, Math.min(s1, s))].map((x) => sectionPointAt(f, m.start, x, q));
  });
}
