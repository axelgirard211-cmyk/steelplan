import type { PanneauEnveloppe } from '../build/enveloppe';
import { hauteurDuPan } from '../build/enveloppe';
import type { StructuralModel } from '../build/types';
import type { MemberRole } from '../geometry/member';
import { add, cross, dot, normalize, scale, v3, type Vec3 } from '../math/vec3';
import { buildingLength, type GridParams } from '../model/grid';
import type { Layer } from './scene';
import { pt, type Bbox, type DrawScene, type Pt } from './scene';

/**
 * LE BÂTIMENT D'UN COUP D'ŒIL — vue axonométrique, au trait.
 *
 * Elle accompagne un devis ou un dossier : un client reconnaît son bâtiment, ses
 * portes et ses façades fermées sans savoir lire un plan. Elle est à l'échelle
 * mais on n'y mesure rien.
 *
 * Tracé du fond vers l'avant : le sol, l'intérieur des pans tournés de l'autre
 * côté, l'ossature, puis les pans qui font face. Un bâtiment est convexe : cet
 * ordre suffit à cacher ce qui doit l'être.
 */

/** Azimut et hauteur de l'œil : le long pan domine, la toiture reste visible. */
const AZIMUT = (34 * Math.PI) / 180;
const SITE = (23 * Math.PI) / 180;
const LUMIERE = normalize(v3(-0.35, -0.55, 0.9));
/** Débord du sol dessiné autour du bâtiment (mm). */
const SOL = 900;

const TRAITS: Partial<Record<MemberRole, Layer>> = {
  poteau: 'reperage',
  traverse: 'reperage',
  'membrure-sup': 'reperage',
  'membrure-inf': 'reperage',
  montant: 'contour-fin',
  diagonale: 'contour-fin',
  console: 'contour-fin',
  panne: 'contour-fin',
  lisse: 'contour-fin',
  potelet: 'contour-fin',
  chevetre: 'contour-fin',
  contreventement: 'hachure',
  libre: 'contour-fin',
};

export function dessinerVolume(s: DrawScene, g: GridParams, model: StructuralModel, pans: readonly PanneauEnveloppe[], zone: Bbox): void {
  const oeil = meilleurCoin(pans);
  const R = normalize(cross(v3(0, 0, 1), oeil));
  const U = cross(oeil, R);
  const plat = (q: Vec3): Pt => pt(dot(q, R), dot(q, U));

  const L = buildingLength(g);
  const sol = [v3(-SOL, -SOL, 0), v3(L + SOL, -SOL, 0), v3(L + SOL, g.span + SOL, 0), v3(-SOL, g.span + SOL, 0)];
  const barres = model.members.filter((m) => TRAITS[m.role] !== undefined);
  const tous = [...sol, ...barres.flatMap((m) => [m.start, m.end]), ...pans.flatMap((x) => x.contour)].map(plat);
  const x = bornes(tous.map((q) => q.x));
  const y = bornes(tous.map((q) => q.y));
  const k = Math.min((zone.max.x - zone.min.x) / Math.max(1, x.max - x.min), (zone.max.y - zone.min.y) / Math.max(1, y.max - y.min));
  const ox = (zone.min.x + zone.max.x) / 2 - ((x.min + x.max) / 2) * k;
  const oy = (zone.min.y + zone.max.y) / 2 - ((y.min + y.max) / 2) * k;
  const P = (q: Vec3): Pt => {
    const r = plat(q);
    return pt(ox + r.x * k, oy + r.y * k);
  };

  s.remplissage(sol.map(P), [], 0.95);
  const dos = pans.filter((q) => dot(q.normale, oeil) <= 0);
  const face = pans.filter((q) => dot(q.normale, oeil) > 0);
  for (const q of dos) s.remplissage(q.contour.map(P), q.trous.map((t) => t.map(P)), 0.88);
  for (const m of barres) s.ligne(P(m.start), P(m.end), TRAITS[m.role] as Layer);
  // Les façades d'abord, la toiture par-dessus : elle déborde sur elles.
  for (const q of [...face].sort((a, b) => Number(a.nature === 'couverture') - Number(b.nature === 'couverture'))) {
    dessinerPan(s, q, P);
  }
}

/** Un pan vu de l'extérieur : sa face, les joints de ses éléments, ses ouvertures. */
function dessinerPan(s: DrawScene, q: PanneauEnveloppe, P: (v: Vec3) => Pt): void {
  const sur = (a: number, v: number): Pt => P(add(q.origine, add(scale(q.pose, a), scale(q.ondes, v))));
  const contour = q.contour.map(P);
  const trous = q.trous.map((t) => t.map(P));
  s.remplissage(contour, trous, 0.8 + 0.18 * Math.max(0, dot(q.normale, LUMIERE)));
  for (let a = 1000; a < q.largeur - 1; a += 1000) {
    let bas = 0;
    const haut = hauteurDuPan(q, a);
    const coupures = q.percements.filter((t) => t.s0 < a && t.s1 > a).sort((t, u) => t.v0 - u.v0);
    for (const t of coupures) {
      if (t.v0 > bas) joint(s, sur(a, bas), sur(a, t.v0));
      bas = Math.max(bas, t.v1);
    }
    if (haut > bas) joint(s, sur(a, bas), sur(a, haut));
  }
  s.polyligne(contour, true, 'contour-fin');
  for (const t of q.percements) {
    // Une porte descend jusqu'au sol, sous le pied du bardage.
    const v0 = t.v0 <= 1 ? -Math.max(0, q.origine.z) : t.v0;
    const cadre = [sur(t.s0, v0), sur(t.s1, v0), sur(t.s1, t.v1), sur(t.s0, t.v1)];
    s.remplissage(cadre, [], 0.62);
    s.polyligne(cadre, true, 'contour-fin');
    if (t.ouverture.type === 'portail') s.ligne(sur((t.s0 + t.s1) / 2, v0), sur((t.s0 + t.s1) / 2, t.v1), 'hachure');
  }
}

/**
 * Un joint, en gris : au trait noir, trente bacs côte à côte assombrissaient la
 * façade jusqu'à cacher ses ouvertures. L'encre d'une ligne est toujours noire ;
 * un filet gris se remplit.
 */
function joint(s: DrawScene, a: Pt, b: Pt): void {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (l < 1e-6) return;
  const n = { x: (-(b.y - a.y) / l) * 0.06, y: ((b.x - a.x) / l) * 0.06 };
  s.remplissage([pt(a.x + n.x, a.y + n.y), pt(b.x + n.x, b.y + n.y), pt(b.x - n.x, b.y - n.y), pt(a.x - n.x, a.y - n.y)], [], 0.6);
}

/** Le coin d'où l'on voit le plus d'ouvertures ; à égalité, le long pan gauche et le pignon ouest. */
function meilleurCoin(pans: readonly PanneauEnveloppe[]): Vec3 {
  const vers = (sx: number, sy: number): Vec3 =>
    v3(sx * Math.sin(AZIMUT) * Math.cos(SITE), sy * Math.cos(AZIMUT) * Math.cos(SITE), Math.sin(SITE));
  const facades = pans.filter((q) => q.nature === 'bardage');
  let meilleur = vers(-1, -1);
  let score = -1;
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    const oeil = vers(sx, sy);
    const vues = facades.filter((q) => dot(q.normale, oeil) > 0);
    // Une façade fermée vaut mieux qu'une façade ouverte ; une ouverture vaut mieux encore.
    const n = vues.length + 2 * vues.reduce((t, q) => t + q.percements.length, 0);
    if (n > score) {
      score = n;
      meilleur = oeil;
    }
  }
  return meilleur;
}

function bornes(v: readonly number[]): { min: number; max: number } {
  return { min: Math.min(...v), max: Math.max(...v) };
}
