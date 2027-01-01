import { getProfile } from '../catalog/index';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../geometry/member';
import { add, dot, scale, type Vec3 } from '../math/vec3';
import { bboxDe, pt, unionBbox, type Bbox, type DrawScene, type Layer, type Pt } from './scene';
import { appliquer, empriseProjetee, project, type Transform2D, type ViewDir } from './view';

/**
 * Contour d'une barre vue en projection : un quadrilatère dont la largeur est
 * l'encombrement RÉEL de la section mesuré perpendiculairement à l'axe projeté.
 * Une panne vue de dessus fait donc sa largeur de semelle, et vue en coupe sa
 * hauteur d'âme — sans que l'appelant ait à s'en soucier.
 *
 * ⚠⚠ Ses abouts sont les PLANS DE COUPE, pas les points d'épure. Le contour
 * allait d'un point de travail à l'autre : chaque barre était dessinée à sa
 * longueur d'épure, jamais à sa longueur de débit — le poteau s'arrêtait à
 * mi-hauteur de traverse, la console entrait jusqu'à l'axe du poteau, et une
 * coupe biaise se dessinait d'équerre. Un plan d'atelier qui ne montre pas la
 * pièce telle qu'on la scie n'est pas un plan d'atelier.
 */
export function silhouette(m: Member, v: ViewDir): readonly Pt[] {
  let vues = PROJETEES.get(m);
  if (!vues) PROJETEES.set(m, (vues = new Map()));
  let contour = vues.get(v);
  if (!contour) vues.set(v, (contour = projeter(m, v)));
  return contour;
}

/** Une élévation projette quatre fois chaque barre : son emprise, son tracé, ce qu'elle cache, son repère. */
const PROJETEES = new WeakMap<Member, Map<ViewDir, readonly Pt[]>>();

function projeter(m: Member, v: ViewDir): Pt[] {
  const profil = getProfile(m.profileId);
  const f = memberFrame(m);
  const a = project(m.start, v);
  const b = project(m.end, v);
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (l < 1e-9) return [];
  const ux = (b.x - a.x) / l;
  const uy = (b.y - a.y) / l;
  const nx = -uy;
  const ny = ux;

  // Les deux fibres extrêmes de la section, vues dans la direction transversale.
  let bas = { e: Infinity, cy: 0, cz: 0 };
  let haut = { e: -Infinity, cy: 0, cz: 0 };
  for (const cy of [-profil.b / 2, profil.b / 2]) {
    for (const cz of [-profil.h / 2, profil.h / 2]) {
      const offset: Vec3 = {
        x: f.ay.x * cy + f.az.x * cz,
        y: f.ay.y * cy + f.az.y * cz,
        z: f.ay.z * cy + f.az.z * cz,
      };
      const e = dot(offset, v.right) * nx + dot(offset, v.up) * ny;
      if (e < bas.e) bas = { e, cy, cz };
      if (e > haut.e) haut = { e, cy, cz };
    }
  }
  /*
   * Chaque fibre s'arrête là où elle perce le plan de coupe : c'est ce qui
   * dessine une coupe biaise biaise, et une pièce éboutée plus courte que son
   * épure. On reporte l'abscisse ainsi trouvée sur l'axe projeté.
   */
  const coin = (fibre: { e: number; cy: number; cz: number }, plan: Member['cutStart']): Pt => {
    const sAbs = fibreAbscissa(f, m.start, plan, { y: fibre.cy, z: fibre.cz });
    const p3 = sectionPointAt(f, m.start, sAbs, { y: 0, z: 0 });
    const q = project(p3, v);
    return pt(q.x + nx * fibre.e, q.y + ny * fibre.e);
  };
  return [coin(bas, m.cutStart), coin(bas, m.cutEnd), coin(haut, m.cutEnd), coin(haut, m.cutStart)];
}

export function tracer(s: DrawScene, t: Transform2D, points: readonly Pt[], layer: Layer = 'contour'): void {
  s.polyligne(points.map((q) => appliquer(t, q)), true, layer);
}

/** Emprise projetée de barres entières, section comprise. */
export function emprise(membres: readonly Member[], v: ViewDir): Bbox {
  let b: Bbox | null = null;
  for (const m of membres) {
    const sil = silhouette(m, v);
    if (sil.length === 0) continue;
    const e: Bbox = {
      min: pt(Math.min(...sil.map((q) => q.x)), Math.min(...sil.map((q) => q.y))),
      max: pt(Math.max(...sil.map((q) => q.x)), Math.max(...sil.map((q) => q.y))),
    };
    b = b ? unionBbox(b, e) : e;
  }
  return b ?? empriseProjetee([], v);
}

/** Les quatre coins de la section d'une barre, en un point de son axe, projetés. */
export function coinsDeSection(m: Member, v: ViewDir, ou: Vec3 = m.start): Pt[] {
  const profil = getProfile(m.profileId);
  const f = memberFrame(m);
  return [-1, 1].flatMap((i) => [-1, 1].map((k) => project(add(ou, add(scale(f.ay, (i * profil.b) / 2), scale(f.az, (k * profil.h) / 2))), v)));
}

/** Ce qui dépasse d'une vue de moins que cela tient dans les marges de sa feuille (mm). */
const DANS_LES_MARGES = 600;

/**
 * Agrandit une vue jusqu'aux points qui s'en écartent vraiment : barres vues en
 * bout et jarrets, qu'`emprise` ne compte pas.
 *
 * ⚠ Les pannes et les lisses dépassent le portique de leur hauteur : les compter
 * toutes réduisait l'échelle de chaque coupe pour rien. Mais un poteau posé à la
 * main à vingt mètres du bâtiment, vu du dessus, sortait de la feuille.
 */
export function embrasser(vue: Bbox, points: readonly Pt[]): Bbox {
  const d = DANS_LES_MARGES;
  const loin = points.filter((q) => q.x < vue.min.x - d || q.x > vue.max.x + d || q.y < vue.min.y - d || q.y > vue.max.y + d);
  return loin.length === 0 ? vue : unionBbox(vue, bboxDe(loin));
}
