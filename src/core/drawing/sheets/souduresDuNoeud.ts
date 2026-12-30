import type { Weld } from '../../geometry/weld';
import { chevauche, seCroisent, segmentCoupeBoite, textesDeLaScene, traitsDeLaScene, type Boite, type Segment } from '../encombrement';
import { distanceAuSegment } from '../geometrie2d';
import { pt, type Bbox, type DrawScene, type Pt } from '../scene';
import { empriseDuSymbole, symboleSoudure } from '../weldSymbol';

/**
 * SYMBOLES DE SOUDURE D'UN NŒUD, chacun dans un BLANC du dessin.
 *
 * ⚠ Ils se posaient à une distance fixe de leur cordon, puis montaient de sept
 * millimètres tant qu'ils se touchaient entre eux — sans regarder ce qu'il y
 * avait dessous. Au genou, « a9 ▷ 2 × 170 » se lisait sur la semelle de la
 * traverse, et les lignes de repère se croisaient. Ici, chaque coude essaie des
 * places de plus en plus loin et garde la moins chère : jamais sur un texte ni
 * sur un autre symbole, le moins possible sur un trait, sans croiser les flèches
 * déjà posées.
 */

interface Pose {
  readonly at: Pt;
  readonly coude: Pt;
}

/** Une place pour un coude, et ce qu'elle coûte à la lecture. */
interface Place {
  readonly coude: Pt;
  readonly cout: number;
}

/** Ce que tous les symboles d'un nœud ont autour d'eux. */
interface Dessin {
  readonly zone: Bbox;
  readonly traits: readonly Segment[];
  readonly textes: readonly Boite[];
  readonly bulles: readonly Bulle[];
}

interface Bulle {
  readonly c: Pt;
  readonly r: number;
}

/** Longueurs et inclinaisons de ligne de repère essayées. */
const LONGUEURS = [9, 13, 18, 24, 30, 37, 45, 54, 64, 75, 88, 102];
const ANGLES = Array.from({ length: 24 }, (_, k) => (k + 0.5) * 15 * (Math.PI / 180));
const DIRECTIONS = ANGLES.map((a) => pt(Math.cos(a), Math.sin(a)));

/**
 * Ce que coûte, en millimètres de ligne de repère, chaque gêne à la lecture.
 *
 * ⚠ Traverser une bulle coûtait autant que croiser une flèche : au poteau haut d'un
 * auvent, la soudure de l'échantignolle passait à travers « AT1 ».
 */
const COUT = { traitSousLeSymbole: 60, symbolesSuperposes: 400, flechesCroisees: 45, flecheSurUnTexte: 45, flecheSurUneBulle: 120, flecheSurUnTrait: 0.6 };
/** Au-delà, un symbole en gêne un autre, une bulle ou un texte : une ligne longue et quelques traits croisés n'y arrivent guère. */
const GENE = 60;

export function poserSoudures(s: DrawScene, zone: Bbox, cordons: readonly { w: Weld; at: Pt }[]): void {
  // Rien de ce qui se pose ici ne sort de la vue : le reste de la planche ne gêne pas.
  const portee = {
    x0: Math.min(zone.min.x, ...cordons.map((c) => c.at.x)),
    y0: Math.min(zone.min.y, ...cordons.map((c) => c.at.y)),
    x1: Math.max(zone.max.x, ...cordons.map((c) => c.at.x)),
    y1: Math.max(zone.max.y, ...cordons.map((c) => c.at.y)),
  };
  const dessin: Dessin = {
    zone,
    traits: traitsDeLaScene(s).filter(([a, b]) => segmentCoupeBoite(a, b, portee)),
    textes: textesDeLaScene(s).filter((t) => chevauche(t, portee, 0.8)),
    bulles: s.entities.flatMap((e) => (e.kind === 'cercle' && e.layer === 'reperage' ? [{ c: e.c, r: e.r }] : [])),
  };
  const poses: (Pose | undefined)[] = cordons.map(() => undefined);
  const autresQue = (...exclus: number[]): Pose[] => poses.filter((x, j): x is Pose => x !== undefined && !exclus.includes(j));
  // Le premier posé ne sait rien des suivants : un second tour lui rend sa chance.
  for (let tour = 0; tour < 3; tour++) {
    let bouge = false;
    for (const [i, c] of cordons.entries()) {
      const { coude } = meilleurePlace(c.at, dessin, autresQue(i));
      const avant = poses[i]?.coude;
      if (!avant || avant.x !== coude.x || avant.y !== coude.y) bouge = true;
      poses[i] = { at: c.at, coude };
    }
    if (!bouge) break;
  }
  echangerLesPlaces(poses as Pose[], dessin, autresQue);
  for (const [i, c] of cordons.entries()) symboleSoudure(s, c.at, (poses[i] as Pose).coude, c.w);
}

/**
 * Deux symboles peuvent se gêner sans qu'aucun, SEUL, trouve mieux : celui de l'échantignolle
 * barrait une bulle parce que celui de l'âme tenait le seul blanc à sa portée. On les
 * déplace alors ensemble, et l'on garde le couple s'il se lit mieux.
 */
function echangerLesPlaces(poses: Pose[], dessin: Dessin, autresQue: (...exclus: number[]) => Pose[]): void {
  for (const [i, { at }] of poses.entries()) {
    if (coutDe(at, (poses[i] as Pose).coude, dessin, autresQue(i), Infinity) < GENE) continue;
    for (let j = 0; j < poses.length; j++) {
      if (j === i) continue;
      const [ici, la] = [poses[i] as Pose, poses[j] as Pose];
      const autres = autresQue(i, j);
      const avant = coutDe(at, ici.coude, dessin, autres, Infinity) + coutDe(la.at, la.coude, dessin, [...autres, ici], Infinity);
      const premier = meilleurePlace(at, dessin, autres);
      const nouveau = { at, coude: premier.coude };
      const second = meilleurePlace(la.at, dessin, [...autres, nouveau]);
      if (premier.cout + second.cout >= avant - 1) continue;
      poses[i] = nouveau;
      poses[j] = { at: la.at, coude: second.coude };
    }
  }
}

function meilleurePlace(at: Pt, dessin: Dessin, autres: readonly Pose[]): Place {
  let meilleure: Place = { coude: pt(at.x + 14, at.y + 12), cout: Infinity };
  for (const l of LONGUEURS) {
    // Une ligne plus longue que le meilleur coût trouvé ne peut plus gagner.
    if (l >= meilleure.cout) break;
    for (const d of DIRECTIONS) {
      const coude = pt(at.x + l * d.x, at.y + l * d.y);
      const cout = coutDe(at, coude, dessin, autres, meilleure.cout);
      if (cout < meilleure.cout) meilleure = { coude, cout };
    }
  }
  return meilleure;
}

/** Ce que coûte un symbole au bout de `at` → `coude` ; l'infini dès qu'il atteint `plafond`, ou qu'il sort de la vue. */
function coutDe(at: Pt, coude: Pt, { zone, traits, textes, bulles }: Dessin, autres: readonly Pose[], plafond: number): number {
  const b = empriseDuSymbole(coude, coude.x >= at.x);
  if (b.x0 < zone.min.x || b.x1 > zone.max.x || b.y0 < zone.min.y || b.y1 > zone.max.y) return Infinity;
  const l = Math.hypot(coude.x - at.x, coude.y - at.y);
  // Une ligne de repère trop couchée se confond avec la ligne de référence.
  let c = l + (Math.abs(coude.y - at.y) < 0.35 * l ? 6 : 0);
  for (const t of textes) {
    if (chevauche(b, t, 0.8)) c += COUT.symbolesSuperposes;
    else if (segmentCoupeBoite(at, coude, t)) c += COUT.flecheSurUnTexte;
  }
  // La flèche contourne une bulle, son cercle compris, et pas seulement le repère qu'il porte.
  for (const o of bulles) {
    if (distanceAuSegment(o.c, at, coude) < o.r + 0.5) c += COUT.flecheSurUneBulle;
  }
  for (const o of autres) {
    const bo = empriseDuSymbole(o.coude, o.coude.x >= o.at.x);
    if (chevauche(b, bo, 0.8)) c += COUT.symbolesSuperposes;
    if (segmentCoupeBoite(o.at, o.coude, b) || segmentCoupeBoite(at, coude, bo) || seCroisent(at, coude, o.at, o.coude)) {
      c += COUT.flechesCroisees;
    }
  }
  if (c >= plafond) return Infinity;
  for (const [p, q] of traits) {
    if (segmentCoupeBoite(p, q, b)) c += COUT.traitSousLeSymbole;
    else if (seCroisent(at, coude, p, q)) c += COUT.flecheSurUnTrait;
    if (c >= plafond) return Infinity;
  }
  return c;
}
