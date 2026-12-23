import type { FrameAnalysisModel, Segment } from './frameModel';

/**
 * BARRES CONTINUES — une traverse débitée en deux tronçons reste une traverse.
 *
 * ⚠ Prise tronçon par tronçon, une traverse de vingt mètres éclissée au milieu
 * flambait sur dix, et sa flèche se mesurait sur la corde de chaque moitié : le
 * joint, qui descend le plus, y passait pour un appui. La même barre, coupée en
 * deux, paraissait deux fois plus raide.
 */
export interface BarreContinue {
  /** Tronçons d'un bout à l'autre, dans l'ordre. */
  readonly barres: readonly string[];
  /** Ses éléments de calcul, dans l'ordre, avec leur rang dans le modèle. */
  readonly entrees: readonly { readonly seg: Segment; readonly i: number }[];
  readonly bouts: readonly [number, number];
  readonly longueur: number;
  /** Plus grande distance entre deux nœuds où autre chose arrive (mm). */
  readonly maille: number;
}

/** Tronçon par tronçon, la barre continue dont il fait partie. */
export function barresContinues(fm: FrameAnalysisModel): Map<string, BarreContinue> {
  const entrees = new Map<string, { seg: Segment; i: number }[]>();
  for (const [i, seg] of fm.segments.entries()) {
    const l = entrees.get(seg.memberId);
    if (l) l.push({ seg, i });
    else entrees.set(seg.memberId, [{ seg, i }]);
  }
  const debut = (id: string): Segment => (entrees.get(id) as { seg: Segment }[])[0]?.seg as Segment;
  const fin = (id: string): Segment => (entrees.get(id) as { seg: Segment }[]).at(-1)?.seg as Segment;

  const suite = new Map<string, string>();
  const suivies = new Set<string>();
  for (const a of entrees.keys()) {
    const sa = fin(a);
    if (sa.articule) continue;
    for (const b of entrees.keys()) {
      const sb = debut(b);
      if (a === b || suivies.has(b) || sb.articule || sb.role !== sa.role || sb.a !== sa.b || sa.c * sb.c + sa.s * sb.s < 0.99996) continue;
      suite.set(a, b);
      suivies.add(b);
      break;
    }
  }

  const out = new Map<string, BarreContinue>();
  for (const id of entrees.keys()) {
    if (suivies.has(id)) continue;
    const barres = [id];
    for (let x = suite.get(id); x !== undefined && !barres.includes(x); x = suite.get(x)) barres.push(x);
    const l = barres.flatMap((x) => entrees.get(x) as { seg: Segment; i: number }[]);
    const bouts = [debut(id).a, fin(barres.at(-1) as string).b] as const;
    const longueur = l.reduce((s, x) => s + x.seg.L, 0);
    const maille = barres.length === 1 ? (fm.memberPanelLength.get(id) ?? longueur) : mailleDe(fm, barres, l.map((x) => x.seg));
    for (const x of barres) out.set(x, { barres, entrees: l, bouts, longueur, maille });
  }
  return out;
}

/** ⚠ Le joint de deux tronçons ne tient rien : seuls comptent les nœuds où une autre barre arrive. */
function mailleDe(fm: FrameAnalysisModel, barres: readonly string[], segs: readonly Segment[]): number {
  const tenus = new Set(fm.segments.filter((s) => !barres.includes(s.memberId)).flatMap((s) => [s.a, s.b]));
  let [maille, depuis] = [0, 0];
  for (const s of segs) {
    depuis += s.L;
    maille = Math.max(maille, depuis);
    if (tenus.has(s.b)) depuis = 0;
  }
  return maille;
}
