import { getProfile } from '../../catalog/index';
import { diametreNominal, type BoltPlacement } from '../../build/bolts';
import { contourJarret } from '../../build/jarret';
import type { Haunch, Plate } from '../../build/types';
import { contourDeTrou } from '../../geometry/holes';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { auCoeur } from '../../geometry/polygone';
import type { Pt2 } from '../../geometry/section';
import type { Weld } from '../../geometry/weld';
import { add, distance, dot, scale, type Vec3 } from '../../math/vec3';
import { enveloppeConvexe } from '../bord';
import { bulleRepere, chaineDeCotes, coteLineaire } from '../dimension';
import { choisirEchelle } from '../scale';
import { pt, type Bbox, type DrawScene, type Pt } from '../scene';
import { appliquer, cadrer, project, viewNormal, type Transform2D, type ViewDir } from '../view';
import { coinsDeSection, silhouette } from '../silhouette';
import { sectionCoupee } from './ensemble';

/**
 * VUE D'ÉLÉVATION D'UN NŒUD — ce que l'atelier regarde pour préfabriquer.
 *
 * ⚠ La planche de détail dessinait des silhouettes : un poteau en I y était un
 * rectangle, sans semelles ; aucun boulon n'y figurait ; ses cotes de perçage
 * étaient calculées sur un point faux et partaient en biais. Ici :
 *  - les barres sont tracées avec leurs semelles et coupées par une LIGNE DE
 *    RUPTURE là où le détail les interrompt ;
 *  - les barres que la vue traverse sont en section hachurée ;
 *  - chaque boulon est dessiné à ses cotes — tête, tige, écrou — ou vu en bout ;
 *  - les repères sont rangés en marge, sans se chevaucher ni chevaucher le
 *    dessin ; les soudures en colonne, chacune reliée à son cordon.
 */

export interface ContexteNoeud {
  readonly noeud: Vec3;
  readonly rayon: number;
  readonly v: ViewDir;
  readonly barres: readonly Member[];
  readonly toles: readonly Plate[];
  readonly jarrets: readonly Haunch[];
  readonly cordons: readonly Weld[];
  readonly boulons: readonly BoltPlacement[];
}

/** Marge papier réservée autour du dessin pour repères et soudures (mm). */
const MARGE = 22;
/** Une barre plus courte que cela appartient au nœud : on la montre jusqu'au bout (mm). */
const PIECE_COURTE = 500;

export function dessinerElevationDuNoeud(
  s: DrawScene,
  c: ContexteNoeud,
  zone: Bbox,
): { t: Transform2D; echelle: number; dessin: Bbox; ancres: Map<string, Pt>; cadre: Bbox; boulons: readonly BoltPlacement[] } {
  const n0 = project(c.noeud, c.v);
  /*
   * ⚠ Le cadre du détail serre l'ASSEMBLAGE — ses tôles, son jarret, ses
   * boulons —, à 250 mm près, pas un carré du rayon de voisinage : au genou, ce
   * carré descendait de deux mètres le long du poteau, et le nœud tombait au
   * 1:20 dans un coin de la feuille.
   */
  const large: Bbox = { min: pt(n0.x - c.rayon, n0.y - c.rayon), max: pt(n0.x + c.rayon, n0.y + c.rayon) };
  // Les tôles du NŒUD — pas les plats d'une lisse qui passe plus bas sur le poteau.
  const DU_NOEUD: readonly Plate['kind'][] = ['platine-about', 'platine-pied', 'gousset-cv', 'plat-tube', 'gousset-tete', 'gousset', 'plat-tete'];
  const toles = c.toles.filter((pl) => DU_NOEUD.includes(pl.kind) && distance(pl.origin, c.noeud) < c.rayon);
  const ids = new Set(toles.map((pl) => pl.id));
  const poteaux = new Set(c.barres.filter((m) => m.role === 'poteau').map((m) => m.id));
  const assemblage = [
    n0,
    ...toles.flatMap((pl) => pl.outline.map((q) => project(sommet(pl, q), c.v))),
    ...c.jarrets.flatMap((j) => {
      const k = contourJarret(j);
      return [k.haut, k.bas, k.pointe].map((q) => project(q, c.v));
    }),
    ...c.boulons.filter((b) => b.pieces.some((id) => ids.has(id))).map((b) => project(b.at, c.v)),
    // Une console se montre entière : interrompue à un centimètre de son bout, on la croyait plus longue.
    ...c.barres.filter((m) => !estVueEnSection(m, c.v) && distance(m.start, m.end) < PIECE_COURTE).flatMap((m) => silhouette(m, c.v)),
    // La tête du poteau porte aussi la panne de rive, qui la dépasse : elle est du nœud.
    ...c.barres.filter((m) => m.role === 'attache' && poteaux.has(m.porteur ?? '')).map((m) => project(m.start, c.v)),
  ].filter((q) => dans(q, large));
  const serre = boite(assemblage);
  const pres: Bbox = {
    min: pt(Math.max(large.min.x, serre.min.x - 200), Math.max(large.min.y, serre.min.y - 200)),
    max: pt(Math.min(large.max.x, serre.max.x + 200), Math.min(large.max.y, serre.max.y + 200)),
  };
  /*
   * ⚠ Une barre ne s'interrompt qu'en longueur. La traverse d'un grand jarret monte plus
   * haut que son assemblage, le poteau d'un grand auvent est plus large que le sien : le
   * cadre coupait l'une par le dessus, et rognait à l'autre sa semelle de dehors.
   */
  const enLong = (axe: Vec3, bande: Bbox): Pt[] =>
    c.barres
      .filter((m) => !estVueEnSection(m, c.v) && Math.abs(dot(memberFrame(m).ax, axe)) > 0.9 && decouper(silhouette(m, c.v), pres).length > 0)
      .flatMap((m) => decouper(silhouette(m, c.v), bande));
  const couchees = enLong(c.v.right, { min: pt(pres.min.x, large.min.y), max: pt(pres.max.x, large.max.y) }).map((q) => q.y);
  const debout = enLong(c.v.up, { min: pt(large.min.x, pres.min.y), max: pt(large.max.x, pres.max.y) }).map((q) => q.x);
  const rect: Bbox = {
    min: pt(Math.min(pres.min.x, ...debout.map((x) => x - 1)), Math.min(pres.min.y, ...couchees.map((y) => y - 1))),
    max: pt(Math.max(pres.max.x, ...debout.map((x) => x + 1)), Math.max(pres.max.y, ...couchees.map((y) => y + 1))),
  };
  const vues = c.barres.map((m) => ({ m, coupe: estVueEnSection(m, c.v), sil: decouper(silhouette(m, c.v), rect) }));
  // ⚠ Une barre vue en section n'a pas de silhouette : oubliée de l'emprise, la
  // panne montait au-dessus du dessin, et son propre repère se posait sur elle.
  const sections = vues
    .filter((x) => x.coupe && dans(project(x.m.start, c.v), rect))
    .flatMap((x) => coinsDeSection(x.m, c.v));

  const vuesDesToles = c.toles.flatMap((pl) => voirLaTole(pl, c.v, rect) ?? []);
  const points = [
    ...vues.flatMap((x) => x.sil),
    ...c.toles.flatMap((pl) => pl.outline.map((q) => project(sommet(pl, q), c.v))),
    ...vuesDesToles.flatMap((x) => (x.coupee ? x.bord : [])),
  ].filter((q) => dans(q, rect));
  const emprise = boite(points.length + sections.length > 0 ? [...points, ...sections] : [n0]);
  const interieur: Bbox = { min: pt(zone.min.x + MARGE, zone.min.y + MARGE), max: pt(zone.max.x - MARGE - 12, zone.max.y - MARGE) };
  const echelle = choisirEchelle(emprise, interieur, 1.02);
  const t = cadrer(emprise, interieur, echelle);
  const P = (q: Pt): Pt => appliquer(t, q);
  const debut = s.length;

  /* --- Barres --- */
  // Où pointer le repère de chaque pièce DESSINÉE : sur sa partie visible.
  const ancres = new Map<string, Pt>();
  for (const x of vues) {
    if (x.coupe) {
      const q = project(x.m.start, c.v);
      if (!dans(q, rect)) continue;
      sectionCoupee(s, t, x.m, c.v);
      ancres.set(x.m.id, P(q));
      continue;
    }
    if (x.sil.length < 3) continue;
    tracerAvecRuptures(s, x.sil.map(P), rect, t);
    lignesInterieures(s, t, x.m, c.v, rect);
    const g = x.sil.reduce((a, q) => pt(a.x + q.x / x.sil.length, a.y + q.y / x.sil.length), pt(0, 0));
    ancres.set(x.m.id, P(g));
  }

  /* --- Jarrets : la tôle d'âme et sa semelle --- */
  for (const j of c.jarrets) {
    const k = contourJarret(j);
    const poly = decouper([k.haut, k.bas, k.pointe].map((q) => project(q, c.v)), rect);
    if (poly.length >= 3) tracerAvecRuptures(s, poly.map(P), rect, t);
  }

  /* --- Tôles --- */
  for (const x of vuesDesToles) {
    dessinerTole(s, t, x, c.v, rect);
    ancres.set(x.pl.id, P(coeurVisible(x, c.v, rect)));
  }

  /*
   * --- Boulons, avec une au moins des pièces qu'ils serrent ---
   * ⚠ Le cadre coupait une échantignolle entre ses deux boulons : elle ne s'y dessinait pas, et
   * l'un d'eux flottait seul sur la feuille.
   */
  const dessinees = new Set([...ancres.keys(), ...c.toles.map((pl) => pl.id)]);
  const boulons = c.boulons.filter((b) => dans(project(b.at, c.v), rect) && b.pieces.some((id) => dessinees.has(id)));
  const bouts: Pt[] = [];
  for (const b of boulons) {
    dessinerBoulon(s, t, b, c.v);
    // Tête et écrou dépassent des pièces serrées, d'un diamètre environ.
    bouts.push(...[-b.d, b.grip + b.d].map((k) => project(add(b.at, scale(b.axis, k)), c.v)));
  }

  s.vue(debut, { echelle });

  const dessin = boite([...vues.flatMap((x) => x.sil), ...points, ...sections, ...bouts].map(P));
  return { t, echelle, dessin, ancres, cadre: rect, boulons };
}

/** Une barre que le plan de vue traverse se voit en section. */
function estVueEnSection(m: Member, v: ViewDir): boolean {
  const f = memberFrame(m);
  return Math.abs(dot(f.ax, v.right)) < 0.05 && Math.abs(dot(f.ax, v.up)) < 0.05;
}

/**
 * Contour d'une barre, ses côtés coupés par le cadre du détail remplacés par une
 * ligne de rupture : la pièce continue au-delà.
 */
function tracerAvecRuptures(s: DrawScene, poly: readonly Pt[], rect: Bbox, t: Transform2D): void {
  const r = { min: appliquer(t, rect.min), max: appliquer(t, rect.max) };
  const surLeBord = (a: Pt, b: Pt): boolean => {
    const eps = 0.05;
    return (
      (Math.abs(a.x - r.min.x) < eps && Math.abs(b.x - r.min.x) < eps) ||
      (Math.abs(a.x - r.max.x) < eps && Math.abs(b.x - r.max.x) < eps) ||
      (Math.abs(a.y - r.min.y) < eps && Math.abs(b.y - r.min.y) < eps) ||
      (Math.abs(a.y - r.max.y) < eps && Math.abs(b.y - r.max.y) < eps)
    );
  };
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Pt;
    const b = poly[(i + 1) % poly.length] as Pt;
    if (surLeBord(a, b)) rupture(s, a, b);
    else s.ligne(a, b, 'contour');
  }
}

/** Ligne de rupture : un trait fin brisé en son milieu. */
export function rupture(s: DrawScene, a: Pt, b: Pt): void {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (l < 1e-6) return;
  const ux = (b.x - a.x) / l;
  const uy = (b.y - a.y) / l;
  const nx = -uy;
  const ny = ux;
  const m = (k: number): Pt => pt(a.x + ux * l * k, a.y + uy * l * k);
  const h = Math.min(2.5, l / 4);
  const c = m(0.5);
  s.polyligne(
    [a, pt(c.x - ux * h * 0.6, c.y - uy * h * 0.6), pt(c.x - ux * h * 0.2 + nx * h, c.y - uy * h * 0.2 + ny * h), pt(c.x + ux * h * 0.2 - nx * h, c.y + uy * h * 0.2 - ny * h), pt(c.x + ux * h * 0.6, c.y + uy * h * 0.6), b],
    false,
    'contour-fin',
  );
}

/**
 * Arêtes intérieures d'un profil vu de côté : les semelles d'un I ou d'un U vu
 * dans le plan de son âme, l'âme cachée d'un I vu de semelle.
 */
function lignesInterieures(s: DrawScene, t: Transform2D, m: Member, v: ViewDir, rect: Bbox): void {
  const pr = getProfile(m.profileId);
  if (pr.shape !== 'I' && pr.shape !== 'U') return;
  const f = memberFrame(m);
  const n = viewNormal(v);
  const ameVisible = Math.abs(dot(f.az, n)) < 0.2;
  const fibres: { q: { y: number; z: number }; layer: 'contour-fin' | 'cachee' }[] = ameVisible
    ? [-1, 1].map((k) => ({ q: { y: 0, z: k * (pr.h / 2 - pr.tf) }, layer: 'contour-fin' as const }))
    : Math.abs(dot(f.ay, n)) < 0.2 && pr.shape === 'I'
      ? [-1, 1].map((k) => ({ q: { y: (k * pr.tw) / 2, z: 0 }, layer: 'cachee' as const }))
      : [];
  for (const { q, layer } of fibres) {
    const s0 = fibreAbscissa(f, m.start, m.cutStart, q);
    const s1 = fibreAbscissa(f, m.start, m.cutEnd, q);
    const seg = decouperSegment(project(sectionPointAt(f, m.start, s0, q), v), project(sectionPointAt(f, m.start, s1, q), v), rect);
    if (seg) s.ligne(appliquer(t, seg[0]), appliquer(t, seg[1]), layer);
  }
}

/** Ce que le détail montre d'une tôle, dans le plan de vue et en mm du modèle. */
interface ToleVue {
  readonly pl: Plate;
  readonly deChant: boolean;
  readonly bord: readonly Pt[];
  /** Elle continue au-delà du cadre. */
  readonly coupee: boolean;
}

/**
 * De face, son contour ; de chant, l'épaisseur se dessine : l'enveloppe de ses deux faces.
 * ⚠ Coupée par le cadre, comme une barre : un plat de six mètres soudé au pied d'une palée
 * traversait la feuille et s'en allait cinq mètres plus loin. Rien s'il est tout entier dehors.
 */
function voirLaTole(pl: Plate, v: ViewDir, rect: Bbox): ToleVue | null {
  const n = normale(pl);
  const deChant = Math.abs(dot(n, viewNormal(v))) < 0.2;
  const face = (k: number): Pt[] => pl.outline.map((q) => project(add(sommet(pl, q), scale(n, k * pl.thickness)), v));
  const entier = deChant ? enveloppeConvexe([...face(-0.5), ...face(0.5)]) : face(0);
  if (entier.every((q) => dans(q, rect))) return { pl, deChant, bord: entier, coupee: false };
  const bord = decouper(entier, rect);
  return bord.length < 3 ? null : { pl, deChant, bord, coupee: true };
}

/** Tôle vue de chant (hachurée) ou de face (contour et perçages). */
function dessinerTole(s: DrawScene, t: Transform2D, { pl, deChant, bord, coupee }: ToleVue, v: ViewDir, rect: Bbox): void {
  const contour = bord.map((q) => appliquer(t, q));
  if (deChant) s.hachure(contour, [], 0.9, 135);
  if (coupee) tracerAvecRuptures(s, contour, rect, t);
  else s.polyligne(contour, true, 'contour');
  if (deChant) return;
  const P = (q: Pt2): Pt => appliquer(t, project(sommet(pl, q), v));
  for (const h of pl.holes) {
    if (coupee && !dans(project(sommet(pl, h.at), v), rect)) continue;
    if (h.oblong) s.polyligne(contourDeTrou(h).map(P), true, 'contour-fin');
    else s.trou(P(h.at), (h.d / 2) * t.facteur, 0.4, 'contour-fin');
  }
}

/** Où pointe la bulle d'une tôle : en son cœur, ou dans ce qu'on en voit s'il est hors du cadre. */
function coeurVisible({ pl, bord }: ToleVue, v: ViewDir, rect: Bbox): Pt {
  const coeur = project(coeurDe(pl), v);
  if (dans(coeur, rect)) return coeur;
  const b = boite(bord);
  const q = auCoeur(bord.map((x) => ({ y: x.x, z: x.y })), { y: (b.min.x + b.max.x) / 2, z: (b.min.y + b.max.y) / 2 });
  return pt(q.y, q.z);
}

/**
 * Le cœur d'une tôle : dans sa matière.
 *
 * ⚠ Pas son ORIGINE : celle d'un gousset est sur son bord soudé — au pied du
 * poteau, pour celui de la palée. La platine de pied est visée à l'écart de son
 * centre : la ligne de repère y barrait l'entraxe des tiges, écrit au milieu.
 */
function coeurDe(pl: Plate): Vec3 {
  const ys = pl.outline.map((q) => q.y);
  const zs = pl.outline.map((q) => q.z);
  const [y0, y1, z0, z1] = [Math.min(...ys), Math.max(...ys), Math.min(...zs), Math.max(...zs)];
  const ecart = pl.kind === 'platine-pied' ? 0.35 : 0;
  return sommet(pl, auCoeur(pl.outline, { y: (y0 + y1) / 2 + ((y1 - y0) / 2) * ecart, z: (z0 + z1) / 2 + ((z1 - z0) / 2) * ecart }));
}

/**
 * Boulon à ses cotes : vu de côté, sa tête, sa tige et son écrou ; vu en bout,
 * l'hexagone de sa tête et la croix de son axe.
 */
function dessinerBoulon(s: DrawScene, t: Transform2D, b: BoltPlacement, v: ViewDir): void {
  const dn = diametreNominal(b);
  const k = t.facteur;
  const a = project(b.at, v);
  const ax = pt(dot(b.axis, v.right), dot(b.axis, v.up));
  const la = Math.hypot(ax.x, ax.y);
  const A = appliquer(t, a);
  const e = 0.75 * dn / Math.cos(Math.PI / 6); // demi-diagonale sur angles
  if (la < 0.3) {
    const r = e * k;
    s.polyligne(Array.from({ length: 6 }, (_, i) => pt(A.x + r * Math.cos((i * Math.PI) / 3), A.y + r * Math.sin((i * Math.PI) / 3))), true, 'contour-fin');
    s.cercle(A, (dn / 2) * k, 'contour-fin');
    s.ligne(pt(A.x - r - 1, A.y), pt(A.x + r + 1, A.y), 'axe');
    s.ligne(pt(A.x, A.y - r - 1), pt(A.x, A.y + r + 1), 'axe');
    return;
  }
  const u = pt(ax.x / la, ax.y / la);
  const nrm = pt(-u.y, u.x);
  const le = (d: number, lat: number): Pt => pt(A.x + (u.x * d + nrm.x * lat) * k, A.y + (u.y * d + nrm.y * lat) * k);
  const rect = (d0: number, d1: number, demi: number): Pt[] => [le(d0, -demi), le(d1, -demi), le(d1, demi), le(d0, demi)];
  const tete = 0.65 * dn;
  const ecrou = 0.8 * dn;
  const depasse = b.grip + ecrou + Math.max(3, 0.3 * dn);
  s.polyligne(rect(-tete, 0, e), true, 'contour-fin');
  s.polyligne(rect(b.grip, b.grip + ecrou, e), true, 'contour-fin');
  s.ligne(le(0, -dn / 2), le(depasse, -dn / 2), 'contour-fin');
  s.ligne(le(0, dn / 2), le(depasse, dn / 2), 'contour-fin');
  s.ligne(le(-tete - 2 / k, 0), le(depasse + 2 / k, 0), 'axe');
}

/* ------------------------------------------------------------------ */
/* Repères en marge et soudures en colonne                              */
/* ------------------------------------------------------------------ */

/**
 * Bulles de repère rangées sur le pourtour du dessin, chacune reliée à sa pièce.
 * ⚠ Posées à côté de la pièce, elles se superposaient aux symboles de soudure et
 * aux autres bulles — « PL2 » se lisait à travers un « a6 ».
 */
export function reperesEnMarge(
  s: DrawScene,
  dessin: Bbox,
  cibles: readonly { repere: string; vers: Pt }[],
): void {
  const centre = pt((dessin.min.x + dessin.max.x) / 2, (dessin.min.y + dessin.max.y) / 2);
  const ecart = 11;
  const cotes = new Map<'gauche' | 'droite' | 'haut' | 'bas', { repere: string; vers: Pt; pos: number }[]>([
    ['gauche', []],
    ['droite', []],
    ['haut', []],
    ['bas', []],
  ]);
  // ⚠ À droite aussi : le repère du poteau haut d'un auvent, dessiné à droite,
  // barrait tout le nœud depuis la marge de gauche.
  const tiers = (dessin.max.x - dessin.min.x) / 6;
  for (const c of cibles) {
    const dx = c.vers.x - centre.x;
    const dy = c.vers.y - centre.y;
    const cote = Math.abs(dy) > Math.abs(dx) * 0.6 ? (dy > 0 ? 'haut' : 'bas') : dx > tiers ? 'droite' : 'gauche';
    const deCote = cote === 'gauche' || cote === 'droite';
    (cotes.get(cote) as { repere: string; vers: Pt; pos: number }[]).push({ ...c, pos: deCote ? c.vers.y : c.vers.x });
  }
  for (const [cote, liste] of cotes) {
    liste.sort((a, b) => a.pos - b.pos);
    for (let i = 1; i < liste.length; i++) {
      const prec = liste[i - 1] as { pos: number };
      const x = liste[i] as { pos: number };
      if (x.pos - prec.pos < ecart) x.pos = prec.pos + ecart;
    }
    for (const x of liste) {
      const at = {
        gauche: pt(dessin.min.x - 12, x.pos),
        droite: pt(dessin.max.x + 12, x.pos),
        haut: pt(x.pos, dessin.max.y + 10),
        bas: pt(x.pos, dessin.min.y - 10),
      }[cote];
      bulleRepere(s, at, x.vers, x.repere);
    }
  }
}

/**
 * Chaîne de cotes des rangées de boulons d'une platine vue de chant, de son bord
 * haut à son bord bas, à côté du dessin.
 */
export function coterRangees(s: DrawScene, t: Transform2D, pl: Plate, v: ViewDir, cote: 'gauche' | 'droite'): void {
  const P = (q: Pt2): Pt => appliquer(t, project(sommet(pl, q), v));
  const ys = pl.outline.map((q) => P(q).y);
  const xs = pl.outline.map((q) => P(q).x);
  const rangees = [...new Set(pl.holes.map((h) => Math.round(P(h.at).y * 100) / 100))];
  const lignes = [Math.max(...ys), ...rangees, Math.min(...ys)].sort((a, b) => b - a);
  const x = cote === 'gauche' ? Math.min(...xs) : Math.max(...xs);
  const points = lignes.map((y) => pt(x, y));
  const valeurs = lignes.slice(1).map((y, i) => Math.round(((lignes[i] as number) - y) / t.facteur));
  if (points.length < 2) return;
  chaineDeCotes(s, points, cote === 'gauche' ? 10 : -10, valeurs, { total: true, decalageTotal: cote === 'gauche' ? 20 : -20 });
}

/** Cote simple entre deux points du modèle. */
export function coteModele(s: DrawScene, t: Transform2D, v: ViewDir, a: Vec3, b: Vec3, decalage: number): void {
  const A = appliquer(t, project(a, v));
  const B = appliquer(t, project(b, v));
  coteLineaire(s, A, B, decalage, Math.round(Math.hypot(B.x - A.x, B.y - A.y) / t.facteur));
}

/* ------------------------------------------------------------------ */

export function sommet(pl: Plate, q: Pt2): Vec3 {
  return add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z)));
}

function normale(pl: Plate): Vec3 {
  const u = pl.u;
  const w = pl.v;
  const n = { x: u.y * w.z - u.z * w.y, y: u.z * w.x - u.x * w.z, z: u.x * w.y - u.y * w.x };
  const l = Math.hypot(n.x, n.y, n.z) || 1;
  return { x: n.x / l, y: n.y / l, z: n.z / l };
}

function dans(q: Pt, r: Bbox): boolean {
  return q.x >= r.min.x - 1e-6 && q.x <= r.max.x + 1e-6 && q.y >= r.min.y - 1e-6 && q.y <= r.max.y + 1e-6;
}

function boite(pts: readonly Pt[]): Bbox {
  const xs = pts.map((q) => q.x);
  const ys = pts.map((q) => q.y);
  return { min: pt(Math.min(...xs), Math.min(...ys)), max: pt(Math.max(...xs), Math.max(...ys)) };
}

/** Polygone découpé par un rectangle (Sutherland–Hodgman). */
function decouper(poly: readonly Pt[], r: Bbox): Pt[] {
  let p = [...poly];
  const bords: ((q: Pt) => number)[] = [(q) => q.x - r.min.x, (q) => r.max.x - q.x, (q) => q.y - r.min.y, (q) => r.max.y - q.y];
  for (const d of bords) {
    if (p.length === 0) break;
    const out: Pt[] = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i] as Pt;
      const b = p[(i + 1) % p.length] as Pt;
      const da = d(a);
      const db = d(b);
      if (da >= 0) out.push(a);
      if (da >= 0 !== db >= 0) {
        const k = da / (da - db);
        out.push(pt(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k));
      }
    }
    p = out;
  }
  return p.length >= 3 ? p : [];
}

/** Segment découpé par un rectangle (Liang–Barsky), ou null s'il est dehors. */
function decouperSegment(a: Pt, b: Pt, r: Bbox): [Pt, Pt] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x - r.min.x],
    [dx, r.max.x - a.x],
    [-dy, a.y - r.min.y],
    [dy, r.max.y - a.y],
  ] as const) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return null;
      continue;
    }
    const k = q / p;
    if (p < 0) t0 = Math.max(t0, k);
    else t1 = Math.min(t1, k);
    if (t0 > t1) return null;
  }
  return [pt(a.x + dx * t0, a.y + dy * t0), pt(a.x + dx * t1, a.y + dy * t1)];
}
