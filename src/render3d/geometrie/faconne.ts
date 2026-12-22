import type { Pt2 } from '../../core/geometry/section';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../../core/math/vec3';
import { mm, pente, type Forme, type Pose } from './forme';
import { taillerPrisme, type Bout } from './prisme';
import { aire, cycleDe } from './region';
import { Tailleur } from './solide';

/**
 * FAÇONNÉS — les tôles pliées qui ferment l'enveloppe : faîtière, rives, angles,
 * bavettes, encadrements ; et les eaux pluviales, gouttière et descente.
 */

/** Épaisseur dessinée d'une tôle pliée (mm). */
const TOLE = 1.5;

/**
 * Tôle pliée : `ligne` est son pli, dans le plan (y, z) du repère ; elle est filée
 * suivant x, d'un bout à l'autre. `fonds` ferme aussi ses deux bouts, comme les
 * talons d'une gouttière.
 */
export function formePliee(ligne: readonly Pt2[], debut: Bout, fin: Bout, pose: Pose, fonds = false): Forme {
  const cle = [
    'p',
    ligne.map((q) => `${mm(q.y)},${mm(q.z)}`).join(' '),
    ...[debut, fin].map((b) => `${mm(b.x)},${pente(b.py)},${pente(b.pz)}`),
    fonds ? 'f' : '',
  ].join('|');
  const tailler = (): ReturnType<Tailleur['solide']> => {
    const t = new Tailleur();
    taillerPrisme(t, { exterieur: direct(epaissir(ligne)), vides: [] }, debut, fin);
    if (fonds) {
      const talon = { exterieur: direct(ligne), vides: [] };
      taillerPrisme(t, talon, { ...debut, x: debut.x + TOLE }, { ...debut, x: debut.x + 2 * TOLE });
      taillerPrisme(t, talon, { ...fin, x: fin.x - 2 * TOLE }, { ...fin, x: fin.x - TOLE });
    }
    return t.solide();
  };
  return { cle, tailler, pose };
}

const direct = (l: readonly Pt2[]): ReturnType<typeof cycleDe> => {
  const c = cycleDe(l);
  return aire(c) > 0 ? c : cycleDe([...l].reverse());
};

/** La ligne et sa parallèle, à une épaisseur de tôle sur sa gauche. */
function epaissir(l: readonly Pt2[]): Pt2[] {
  const normales = l.slice(1).map((b, i) => {
    const a = l[i] as Pt2;
    const d = Math.hypot(b.y - a.y, b.z - a.z);
    return { y: (a.z - b.z) / d, z: (b.y - a.y) / d };
  });
  const parallele = l.map((q, i) => {
    const n = normales[Math.max(0, i - 1)] as Pt2;
    const m = normales[Math.min(normales.length - 1, i)] as Pt2;
    // Au pli, on va jusqu'à l'intersection des deux parallèles.
    const k = TOLE / (1 + n.y * m.y + n.z * m.z);
    return { y: q.y + (n.y + m.y) * k, z: q.z + (n.z + m.z) * k };
  });
  return [...l, ...parallele.reverse()];
}

const FACETTES = 12;

/** Tuyau de rayon `r` le long d'une ligne brisée plane, coudes coupés d'onglet. */
export function formeDeTuyau(points: readonly Vec3[], r: number, pose: Pose): Forme {
  const cle = ['y', mm(r), points.map((q) => `${mm(q.x)},${mm(q.y)},${mm(q.z)}`).join(' ')].join('|');
  const tailler = (): ReturnType<Tailleur['solide']> => {
    const t = new Tailleur();
    const axes = points.slice(1).map((b, i) => normalize(sub(b, points[i] as Vec3)));
    const n = axes.length;
    // Perpendiculaire au plan du tuyau : la même d'un bout à l'autre, aucun coude ne vrille.
    const u = normalize(axes.slice(1).map((d, i) => cross(axes[i] as Vec3, d)).find((c) => dot(c, c) > 1e-9) ?? { x: 0, y: 1, z: 0 });
    axes.forEach((d, i) => {
      const v = cross(d, u);
      const anneau = (k: 0 | 1): number[] => {
        const c = points[i + k] as Vec3;
        const voisin = axes[i + (k === 0 ? -1 : 1)] ?? d;
        const onglet = normalize(add(d, voisin));
        return Array.from({ length: FACETTES }, (_, j) => {
          const a = (2 * Math.PI * j) / FACETTES;
          const rayon = add(scale(u, Math.cos(a)), scale(v, Math.sin(a)));
          const q = scale(rayon, r);
          const p = add(add(c, q), scale(d, -dot(q, onglet) / dot(d, onglet)));
          return t.sommet(p.x, p.y, p.z, rayon.x, rayon.y, rayon.z);
        });
      };
      const [a, b] = [anneau(0), anneau(1)];
      for (let j = 0; j < FACETTES; j++) {
        const s = (j + 1) % FACETTES;
        t.quad(a[j] as number, a[s] as number, b[s] as number, b[j] as number);
      }
      for (const [bout, sens] of [[0, -1], [n - 1, 1]] as const) {
        if (i !== bout) continue;
        const c = points[sens < 0 ? 0 : n] as Vec3;
        const bord = Array.from({ length: FACETTES }, (_, j) => {
          const x = (2 * Math.PI * j * sens) / FACETTES;
          const p = add(c, add(scale(u, r * Math.cos(x)), scale(v, r * Math.sin(x))));
          return t.sommet(p.x, p.y, p.z, sens * d.x, sens * d.y, sens * d.z);
        });
        for (let j = 1; j + 1 < FACETTES; j++) t.triangle(bord[0] as number, bord[j] as number, bord[j + 1] as number);
      }
    });
    return t.solide();
  };
  return { cle, tailler, pose };
}
