import type { Weld } from '../../geometry/weld';
import { chevauche, segmentCoupeBoite, textesDeLaScene, type Boite } from '../reperage';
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

type Segment = readonly [Pt, Pt];

interface Pose {
  readonly at: Pt;
  readonly coude: Pt;
}

/** Longueurs et inclinaisons de ligne de repère essayées. */
const LONGUEURS = [9, 13, 18, 24, 30, 37, 45, 54, 64, 75, 88, 102];
const ANGLES = Array.from({ length: 24 }, (_, k) => (k + 0.5) * 15 * (Math.PI / 180));
const DIRECTIONS = ANGLES.map((a) => pt(Math.cos(a), Math.sin(a)));

/** Ce que coûte, en millimètres de ligne de repère, chaque gêne à la lecture. */
const COUT = { traitSousLeSymbole: 60, symbolesSuperposes: 400, flechesCroisees: 45, flecheSurUnTexte: 45, flecheSurUnTrait: 0.6 };

export function poserSoudures(s: DrawScene, zone: Bbox, cordons: readonly { w: Weld; at: Pt }[]): void {
  // Rien de ce qui se pose ici ne sort de la vue : le reste de la planche ne gêne pas.
  const portee = {
    x0: Math.min(zone.min.x, ...cordons.map((c) => c.at.x)),
    y0: Math.min(zone.min.y, ...cordons.map((c) => c.at.y)),
    x1: Math.max(zone.max.x, ...cordons.map((c) => c.at.x)),
    y1: Math.max(zone.max.y, ...cordons.map((c) => c.at.y)),
  };
  const traits = traitsDe(s).filter(([a, b]) => segmentCoupeBoite(a, b, portee));
  const textes = textesDeLaScene(s).filter((t) => chevauche(t, portee, 0.8));
  const poses: (Pose | undefined)[] = cordons.map(() => undefined);
  // Le premier posé ne sait rien des suivants : un second tour lui rend sa chance.
  for (let tour = 0; tour < 3; tour++) {
    let bouge = false;
    for (const [i, c] of cordons.entries()) {
      const autres = poses.filter((x, j): x is Pose => x !== undefined && j !== i);
      const coude = meilleurCoude(c.at, zone, traits, textes, autres);
      const avant = poses[i]?.coude;
      if (!avant || avant.x !== coude.x || avant.y !== coude.y) bouge = true;
      poses[i] = { at: c.at, coude };
    }
    if (!bouge) break;
  }
  for (const [i, c] of cordons.entries()) symboleSoudure(s, c.at, (poses[i] as Pose).coude, c.w);
}

function meilleurCoude(at: Pt, zone: Bbox, traits: readonly Segment[], textes: readonly Boite[], autres: readonly Pose[]): Pt {
  let meilleur = pt(at.x + 14, at.y + 12);
  let cout = Infinity;
  for (const l of LONGUEURS) {
    // Une ligne plus longue que le meilleur coût trouvé ne peut plus gagner.
    if (l >= cout) break;
    for (const d of DIRECTIONS) {
      const coude = pt(at.x + l * d.x, at.y + l * d.y);
      const b = empriseDuSymbole(coude, d.x >= 0);
      if (b.x0 < zone.min.x || b.x1 > zone.max.x || b.y0 < zone.min.y || b.y1 > zone.max.y) continue;
      // Une ligne de repère trop couchée se confond avec la ligne de référence.
      let c = l + (Math.abs(d.y) < 0.35 ? 6 : 0);
      for (const t of textes) {
        if (chevauche(b, t, 0.8)) c += COUT.symbolesSuperposes;
        else if (segmentCoupeBoite(at, coude, t)) c += COUT.flecheSurUnTexte;
      }
      for (const o of autres) {
        const bo = empriseDuSymbole(o.coude, o.coude.x >= o.at.x);
        if (chevauche(b, bo, 0.8)) c += COUT.symbolesSuperposes;
        if (segmentCoupeBoite(o.at, o.coude, b) || segmentCoupeBoite(at, coude, bo) || seCroisent(at, coude, o.at, o.coude)) {
          c += COUT.flechesCroisees;
        }
      }
      if (c >= cout) continue;
      for (const [p, q] of traits) {
        if (segmentCoupeBoite(p, q, b)) c += COUT.traitSousLeSymbole;
        else if (seCroisent(at, coude, p, q)) c += COUT.flecheSurUnTrait;
        if (c >= cout) break;
      }
      if (c < cout) {
        cout = c;
        meilleur = coude;
      }
    }
  }
  return meilleur;
}

/** Tout ce que la planche a déjà tracé, ramené à des segments. */
function traitsDe(s: DrawScene): Segment[] {
  const out: Segment[] = [];
  const chaine = (pts: readonly Pt[], fermee: boolean): void => {
    for (let i = 1; i < pts.length; i++) out.push([pts[i - 1] as Pt, pts[i] as Pt]);
    if (fermee && pts.length > 2) out.push([pts[pts.length - 1] as Pt, pts[0] as Pt]);
  };
  for (const e of s.entities) {
    if (e.kind === 'ligne') out.push([e.a, e.b]);
    else if (e.kind === 'polyligne') chaine(e.points, e.fermee);
    else if (e.kind === 'hachure' || e.kind === 'remplissage') chaine(e.contour, true);
    else if (e.kind === 'cercle' || e.kind === 'arc') {
      const { c, r } = e;
      chaine([pt(c.x - r, c.y - r), pt(c.x + r, c.y - r), pt(c.x + r, c.y + r), pt(c.x - r, c.y + r)], true);
    }
  }
  return out;
}

/** Deux segments se coupent-ils franchement ? Un bout commun ne compte pas. */
function seCroisent(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const cote = (p: Pt, q: Pt, r: Pt): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return cote(a, b, c) * cote(a, b, d) < -1e-9 && cote(c, d, a) * cote(c, d, b) < -1e-9;
}
