import type { Region } from './region';
import { FACETTES_TROU, type Trou } from './prisme';
import type { Tailleur } from './solide';

/**
 * TROU QU'ON NE SAIT PAS ÉVIDER — un bouchon noir, affleurant.
 *
 * Aucun trou du générateur n'en a besoin : ils tombent tous sur des parois
 * planes. Reste celui qu'un catalogue ou un réglage inattendu poserait sur un
 * arrondi. Il se lit alors comme une pastille noire : moins beau qu'un vide, mais
 * il est là où il sera percé.
 */
export function boucherTrous(t: Tailleur, r: Region, trous: readonly Trou[]): void {
  for (const h of trous) {
    const [fixe, vise] = h.selon === 'z' ? [h.at.y, h.at.z] : [h.at.z, h.at.y];
    const passages = [r.exterieur, ...r.vides]
      .flat()
      .flatMap((c) => {
        const [fa, fb, la, lb] = h.selon === 'z' ? [c.a.y, c.b.y, c.a.z, c.b.z] : [c.a.z, c.b.z, c.a.y, c.b.y];
        return fa > fixe === fb > fixe ? [] : [la + ((lb - la) * (fixe - fa)) / (fb - fa)];
      })
      .sort((a, b) => a - b);
    // La paroi la plus proche du point coté ; à défaut, une pastille de 10 mm.
    let [lo, hi] = [vise - 5, vise + 5];
    let ecart = Infinity;
    for (let i = 0; i + 1 < passages.length; i += 2) {
      const [a, b] = [passages[i] as number, passages[i + 1] as number];
      const e = Math.max(0, a - vise, vise - b);
      if (e < ecart) [ecart, lo, hi] = [e, a, b];
    }
    cylindre(t, h, fixe, lo - 0.3, hi + 0.3);
  }
}

function cylindre(t: Tailleur, h: Trou, fixe: number, lo: number, hi: number): void {
  const point = (k: number, l: number): [number, number, number] => {
    const a = (2 * Math.PI * k) / FACETTES_TROU;
    const s = h.s + (h.d / 2) * Math.cos(a);
    const f = fixe + (h.d / 2) * Math.sin(a);
    return h.selon === 'z' ? [s, f, l] : [s, l, f];
  };
  const axe = (sens: number): [number, number, number] => (h.selon === 'z' ? [0, 0, sens] : [0, sens, 0]);
  // Le repère (s, travers, perçage) est direct selon z, indirect selon y.
  const direct = h.selon === 'z';
  const quad = (a: number, b: number, c: number, d: number): void =>
    direct ? t.quad(a, b, c, d) : t.quad(d, c, b, a);
  const bagues = [lo, hi].map((l) =>
    Array.from({ length: FACETTES_TROU }, (_, k) => {
      const a = (2 * Math.PI * k) / FACETTES_TROU;
      const n: [number, number, number] =
        h.selon === 'z' ? [Math.cos(a), Math.sin(a), 0] : [Math.cos(a), 0, Math.sin(a)];
      return t.sommet(...point(k, l), ...n, 0);
    }),
  ) as [number[], number[]];
  for (let k = 0; k < FACETTES_TROU; k++) {
    const j = (k + 1) % FACETTES_TROU;
    quad(bagues[0][k] as number, bagues[0][j] as number, bagues[1][j] as number, bagues[1][k] as number);
  }
  for (const [l, sens] of [
    [lo, -1],
    [hi, 1],
  ] as const) {
    const fond = Array.from({ length: FACETTES_TROU }, (_, k) => t.sommet(...point(k, l), ...axe(sens), 0));
    for (let k = 1; k + 1 < FACETTES_TROU; k++) {
      const [a, b, c] = [fond[0], fond[k], fond[k + 1]] as [number, number, number];
      if (sens > 0 === direct) t.triangle(a, b, c);
      else t.triangle(a, c, b);
    }
  }
}
