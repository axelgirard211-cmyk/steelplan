import { getProfile } from '../../core/catalog/index';
import type { BarreDApercu } from '../../core/edition3d/apercu';
import type { Mouvement } from '../../core/edition3d/mouvement';
import { sectionOutline, type Pt2 } from '../../core/geometry/section';
import { add, cross, defaultUp, dot, length, normalize, scale, sub, type Vec3 } from '../../core/math/vec3';
import type { Pose } from '../geometrie/forme';
import type { PieceVue } from '../pieces';
import { enVecteur } from './accrochage';
import { aretesDe, coteDeBoite, type Segment } from './traits';

/**
 * FANTÔME — la pièce là où elle irait, en traits.
 *
 * ⚠ Il suit la main : tout ce qui est ici se retrace à chaque mouvement. Au-delà de
 * quelques milliers d'arêtes, on ne montre plus que l'encombrement des pièces ; au-delà
 * encore, que les premières. Le geste reste fluide, et l'on voit où l'on va.
 */
const TRAITS_MAXI = 6000;
const COTES_DE_BOITE = 12;

const menee = ({ x, y, z, o }: Pose, m: Mouvement): Pose => ({ x: m.direction(x), y: m.direction(y), z: m.direction(z), o: m.point(o) });

export function* piecesMenees(pieces: readonly PieceVue[], mouvements: readonly Mouvement[]): Generator<Segment> {
  const aretes = pieces.reduce((n, p) => n + p.solide.aretes.length / 6, 0) * mouvements.length;
  const enBoites = aretes > TRAITS_MAXI;
  let reste = TRAITS_MAXI;
  for (const m of mouvements) {
    for (const p of pieces) {
      reste -= enBoites ? COTES_DE_BOITE : 0;
      if (reste < 0) return;
      const ici = { solide: p.solide, pose: menee(p.pose, m) };
      yield* enBoites ? coteDeBoite(ici) : aretesDe(ici);
    }
  }
}

/** Une barre qui n'existe pas encore : sa section aux deux bouts, et ses lignes les plus dehors. */
export function* barreFuture(b: BarreDApercu): Generator<Segment> {
  const d = sub(b.end, b.start);
  if (length(d) < 1) return;
  const x = normalize(d);
  const brut = b.up ?? defaultUp(x);
  const z = normalize(sub(brut, scale(x, dot(brut, x))));
  const y = scale(cross(z, x), b.miroir ? -1 : 1);
  const { outer, holes } = sectionOutline(getProfile(b.profil), 1);
  const a = (o: Vec3, q: Pt2) => enVecteur(add(o, add(scale(y, q.y), scale(z, q.z))));
  for (const o of [b.start, b.end]) {
    for (const c of [outer, ...holes]) {
      for (let i = 0; i < c.length; i++) yield [a(o, c[i] as Pt2), a(o, c[(i + 1) % c.length] as Pt2)];
    }
  }
  for (const q of anglesDe(outer)) yield [a(b.start, q), a(b.end, q)];
}

/** Les points d'une section les plus dehors, dans les quatre diagonales : d'eux partent les longues arêtes. */
function anglesDe(l: readonly Pt2[]): Set<Pt2> {
  const out = new Set<Pt2>();
  for (const [ky, kz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) out.add(l.reduce((m, q) => (ky * q.y + kz * q.z > ky * m.y + kz * m.z ? q : m)));
  return out;
}

const COTES_DU_CERCLE = 28;

/** Un cercle de l'espace : perçage, tête de boulon, chemin d'une rotation. */
export function* cercle(centre: Vec3, axe: Vec3, rayon: number): Generator<Segment> {
  const n = normalize(axe);
  const u = defaultUp(n);
  const v = cross(n, u);
  const a = (k: number): Vec3 => {
    const t = (2 * Math.PI * k) / COTES_DU_CERCLE;
    return add(centre, add(scale(u, rayon * Math.cos(t)), scale(v, rayon * Math.sin(t))));
  };
  for (let k = 0; k < COTES_DU_CERCLE; k++) yield [enVecteur(a(k)), enVecteur(a(k + 1))];
}

export function* contour(l: readonly Vec3[]): Generator<Segment> {
  for (let i = 0; i < l.length; i++) yield [enVecteur(l[i] as Vec3), enVecteur(l[(i + 1) % l.length] as Vec3)];
}
