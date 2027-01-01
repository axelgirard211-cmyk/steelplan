import { aireDe } from './geometrie2d';
import type { Pt } from './scene';

/** Enveloppe convexe (Andrew), sens trigonométrique. */
export function enveloppeConvexe(points: readonly Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const demi = (l: readonly Pt[]): Pt[] => {
    const out: Pt[] = [];
    for (const q of l) {
      while (out.length >= 2 && tourne(out[out.length - 2] as Pt, out[out.length - 1] as Pt, q) <= 0) out.pop();
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...demi(p), ...demi([...p].reverse())];
}

const tourne = (o: Pt, a: Pt, b: Pt): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/**
 * Bord d'une tôle projetée, d'après ses deux faces.
 *
 * ⚠ L'enveloppe de ses coins comblait les encoches : une équerre en L dessinée à la main
 * se lisait comme un trapèze sur le plan d'assemblage.
 */
export function bordDeTole([avant, arriere]: readonly [readonly Pt[], readonly Pt[]]): Pt[] {
  const tout = enveloppeConvexe([...avant, ...arriere]);
  const face = aireDe(enveloppeConvexe(avant));
  // Vue par la tranche, ou sans angle rentrant : son bord est l'enveloppe.
  return face < aireDe(tout) / 2 || Math.abs(aireDe(avant)) > 0.999 * face ? tout : [...avant];
}
