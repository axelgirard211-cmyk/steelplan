import type { Pt2 } from '../../core/geometry/section';
import {
  areteVive,
  rogner,
  trianguleContours,
  trianguler,
  type Cote,
  type Region,
} from './region';
import { NATURE, type Tailleur } from './solide';

/**
 * PRISME — une section filée le long de x, arrêtée par deux plans, entaillée et
 * percée.
 *
 * Barre, tôle, jarret : tout ce que l'atelier débite est cela. La section est
 * dans le plan (y, z), le repère (x, y, z) est direct.
 */

/** Plan de bout : la fibre (y, z) s'y arrête à l'abscisse x + py·y + pz·z. */
export interface Bout {
  readonly x: number;
  readonly py: number;
  readonly pz: number;
}

/** Demi-plan de la section : les points qui vérifient n·q > d. */
export interface DemiPlan {
  readonly n: Pt2;
  readonly d: number;
}

/**
 * Matière retirée entre deux abscisses : UN demi-plan pour un grugeage, DEUX
 * opposés — une bande — pour une fente. Une abscisse infinie ouvre jusqu'au bout.
 */
export interface Retrait {
  readonly de: number;
  readonly a: number;
  readonly dans: readonly DemiPlan[];
}

/** Trou rond percé droit, selon y ou z, dans la paroi la plus proche de `at`. */
export interface Trou {
  readonly s: number;
  readonly at: Pt2;
  readonly d: number;
  readonly selon: 'y' | 'z';
}

/** Part du ciel vue du fond d'un trou. */
const OUVERTURE_TROU = 0.3;

/** Facettes d'un trou rond. */
export const FACETTES_TROU = 16;

const abscisse = (b: Bout, q: Pt2): number => b.x + b.py * q.y + b.pz * q.z;
/** Bout d'équerre, à l'abscisse `x`. */
export const droit = (x: number): Bout => ({ x, py: 0, pz: 0 });

/**
 * Taille le prisme et rend les trous qu'il n'a PAS su percer — à cheval sur un
 * congé ou sur une entaille. L'appelant les montre autrement : un trou qui
 * disparaîtrait de la vue passerait pour un trou oublié.
 */
export function taillerPrisme(
  t: Tailleur,
  base: Region,
  debut: Bout,
  fin: Bout,
  o: { readonly retraits?: readonly Retrait[]; readonly trous?: readonly Trou[] } = {},
): Trou[] {
  const ys = base.exterieur.map((c) => c.a);
  const plusLoin = Math.max(...ys.map((q) => abscisse(debut, q))) + 0.1;
  const plusPres = Math.min(...ys.map((q) => abscisse(fin, q))) - 0.1;
  const retraits = o.retraits ?? [];
  const coupes = [...new Set(retraits.flatMap((r) => [r.de, r.a]))]
    .filter((x) => x > plusLoin && x < plusPres)
    .sort((a, b) => a - b);

  // Une zone par tranche où la section ne change pas.
  const bornes = [debut, ...coupes.map(droit), fin];
  const zones = bornes.slice(1).map((_, i) => {
    const de = coupes[i - 1] ?? plusLoin;
    const a = coupes[i] ?? plusPres;
    const actifs = retraits.filter((r) => r.de <= de + 1e-6 && r.a >= a - 1e-6);
    return { actifs, regions: retirer([base], actifs) };
  });

  const restants = new Set(o.trous ?? []);
  zones.forEach(({ actifs, regions }, i) => {
    const [b0, b1] = [bornes[i] as Bout, bornes[i + 1] as Bout];
    const [avant, apres] = [zones[i - 1], zones[i + 1]];
    for (const r of regions) {
      flancs(t, r, b0, b1, avant ? sommets(avant.regions) : [], apres ? sommets(apres.regions) : [], restants);
      if (!avant) couvercle(t, r, b0, -1);
      if (!apres) couvercle(t, r, b1, 1);
    }
    if (avant) joint(t, base, avant.actifs, actifs, b0);
  });
  return [...restants];
}

const sommets = (regions: readonly Region[]): Pt2[] =>
  regions.flatMap((r) => [r.exterieur, ...r.vides].flat().map((c) => c.a));

/** Ce qui reste des régions une fois la matière des retraits partie. */
function retirer(regions: Region[], retraits: readonly Retrait[]): Region[] {
  return retraits.reduce(
    (reste, { dans }) => reste.flatMap((r) => dans.flatMap((p) => rogner(r, p.n, p.d))),
    regions,
  );
}

/** Ce que le retrait emporte de ces régions. */
function emporte(regions: Region[], { dans }: Retrait): Region[] {
  return dans.reduce(
    (reste, p) => reste.flatMap((r) => rogner(r, { y: -p.n.y, z: -p.n.z }, -p.d)),
    regions,
  );
}

/**
 * Fond des entailles : la matière mise à nu là où une section succède à une
 * autre — le devant d'un grugeage, le fond d'une fente.
 */
function joint(t: Tailleur, base: Region, avant: readonly Retrait[], apres: readonly Retrait[], b: Bout): void {
  const nu = (vides: readonly Retrait[], pleins: readonly Retrait[], sens: 1 | -1): void => {
    let reste = retirer([base], pleins);
    for (const r of vides) {
      if (pleins.includes(r)) continue;
      for (const fond of emporte(reste, r)) couvercle(t, fond, b, sens);
      reste = retirer(reste, [r]);
    }
  };
  nu(apres, avant, 1); // la matière d'avant s'arrête ici
  nu(avant, apres, -1); // celle d'après y commence
}

/** Face plane au droit d'un bout, tournée vers l'extérieur de la matière. */
function couvercle(t: Tailleur, r: Region, b: Bout, sens: 1 | -1): void {
  const l = Math.hypot(1, b.py, b.pz) * sens;
  const n = [1 / l, -b.py / l, -b.pz / l] as const;
  const { points, faces } = trianguler(r);
  const rangs = points.map((q) => t.sommet(abscisse(b, q), q.y, q.z, ...n));
  for (const f of faces) {
    const [i, j, k] = f.map((x) => rangs[x] as number) as [number, number, number];
    if (sens > 0) t.triangle(i, j, k);
    else t.triangle(i, k, j);
  }
  for (const cycle of [r.exterieur, ...r.vides]) {
    cycle.forEach((c, k) => {
      const xa = abscisse(b, c.a);
      t.arete(xa, c.a.y, c.a.z, abscisse(b, c.b), c.b.y, c.b.z);
      if (areteVive(cycle[(k + cycle.length - 1) % cycle.length] as Cote, c)) {
        t.accroche(xa, c.a.y, c.a.z, NATURE.sommet);
      }
    });
  }
}

/* ------------------------------------------------------------------ */
/* Flancs                                                              */
/* ------------------------------------------------------------------ */

/** Trou débouchant sur un côté : son bord, en part `t` du côté et en abscisse. */
interface Debouche {
  readonly bord: readonly { readonly t: number; readonly s: number }[];
}

/**
 * Bandes latérales d'une région entre deux bouts, percées au passage.
 *
 * ⚠ `avant` et `apres` sont les sommets des sections voisines. Là où une entaille
 * coupe un plat, la voisine a un sommet que celle-ci n'a pas : on l'ajoute au bord
 * de la bande. Sans lui, la jonction ne se referme pas au pixel près, et l'on voit
 * scintiller le fond à travers la pièce.
 */
function flancs(
  t: Tailleur,
  r: Region,
  b0: Bout,
  b1: Bout,
  avant: readonly Pt2[],
  apres: readonly Pt2[],
  trous: Set<Trou>,
): void {
  const debouches = percer(t, r, b0, b1, trous);
  for (const cycle of [r.exterieur, ...r.vides]) {
    let joint: readonly [number, number, Pt2] | null = null;
    cycle.forEach((c, k) => {
      const [sa0, sb0, sb1, sa1] = [abscisse(b0, c.a), abscisse(b0, c.b), abscisse(b1, c.b), abscisse(b1, c.a)];
      // La pointe d'un jarret : ses deux bouts se rejoignent, il n'y a pas de flanc.
      if (sa1 - sa0 < 1e-6 && sb1 - sb0 < 1e-6) {
        joint = null;
        return;
      }
      const depart = joint && joint[2].y === c.na.y && joint[2].z === c.na.z ? joint : null;
      const rangs = [
        depart ? depart[0] : t.sommet(sa0, c.a.y, c.a.z, 0, c.na.y, c.na.z, c.oa),
        t.sommet(sb0, c.b.y, c.b.z, 0, c.nb.y, c.nb.z, c.ob),
        t.sommet(sb1, c.b.y, c.b.z, 0, c.nb.y, c.nb.z, c.ob),
        depart ? depart[1] : t.sommet(sa1, c.a.y, c.a.z, 0, c.na.y, c.na.z, c.oa),
      ];
      joint = [rangs[1] as number, rangs[2] as number, c.nb];
      if (areteVive(cycle[(k + cycle.length - 1) % cycle.length] as Cote, c)) {
        t.arete(sa0, c.a.y, c.a.z, sa1, c.a.y, c.a.z);
      }

      /** Point à la part `u` du côté, à l'abscisse `x`. */
      const poser = (u: number, x: number): number => {
        const y = c.a.y + (c.b.y - c.a.y) * u;
        const z = c.a.z + (c.b.z - c.a.z) * u;
        return t.sommet(x, y, z, 0, c.na.y, c.na.z, c.oa + (c.ob - c.oa) * u);
      };
      // Face percée : dépliée à plat — largeur, abscisse — puis triangulée.
      const perces = debouches.get(c) ?? [];
      const large = Math.hypot(c.b.y - c.a.y, c.b.z - c.a.z);
      const bords = perces.map(({ bord }) =>
        bord.map((q) => {
          rangs.push(poser(q.t, q.s));
          return { y: q.t * large, z: q.s };
        }),
      );
      const contour = [
        { y: 0, z: sa0 },
        { y: large, z: sb0 },
        { y: large, z: sb1 },
        { y: 0, z: sa1 },
      ];
      const faces = bords.length > 0 ? trianguleContours([contour, ...bords]).faces : PLEIN;
      const bas = surLeCote(c, avant).map((u) => poser(u, abscisse(b0, pointDe(c, u))));
      // Le bord du haut se parcourt en sens inverse : du coin 2 au coin 3.
      const haut = surLeCote(c, apres)
        .reverse()
        .map((u) => poser(u, abscisse(b1, pointDe(c, u))));
      for (const f of faces) facette(t, f as [number, number, number], rangs, bas, haut);
    });
  }
}

/** Une bande sans trou : deux triangles sur ses quatre coins. */
const PLEIN: readonly (readonly number[])[] = [
  [0, 1, 2],
  [0, 2, 3],
];

/**
 * Pose un triangle de la bande. Celui qui touche un bout — coins 0-1 ou 2-3 — est
 * déplié en éventail sur les sommets que la section voisine y a laissés.
 */
function facette(
  t: Tailleur,
  f: readonly [number, number, number],
  rangs: readonly number[],
  bas: readonly number[],
  haut: readonly number[],
): void {
  for (let k = 0; k < 3; k++) {
    const [a, b, c] = [f[k], f[(k + 1) % 3], f[(k + 2) % 3]] as [number, number, number];
    const entre = a === 0 && b === 1 ? bas : a === 2 && b === 3 ? haut : null;
    if (!entre?.length) continue;
    const suite = [rangs[a] as number, ...entre, rangs[b] as number];
    for (let i = 0; i + 1 < suite.length; i++) {
      t.triangle(suite[i] as number, suite[i + 1] as number, rangs[c] as number);
    }
    return;
  }
  t.triangle(rangs[f[0]] as number, rangs[f[1]] as number, rangs[f[2]] as number);
}

const pointDe = (c: Cote, u: number): Pt2 => ({
  y: c.a.y + (c.b.y - c.a.y) * u,
  z: c.a.z + (c.b.z - c.a.z) * u,
});

/** Parts du côté où tombent des sommets voisins, de son départ à son arrivée. */
function surLeCote(c: Cote, voisins: readonly Pt2[]): number[] {
  const dy = c.b.y - c.a.y;
  const dz = c.b.z - c.a.z;
  const l2 = dy * dy + dz * dz;
  const parts = new Set<number>();
  for (const q of voisins) {
    const u = ((q.y - c.a.y) * dy + (q.z - c.a.z) * dz) / l2;
    if (u < 1e-6 || u > 1 - 1e-6) continue;
    const e = pointDe(c, u);
    if (Math.hypot(q.y - e.y, q.z - e.z) < 1e-6) parts.add(Math.round(u * 1e9) / 1e9);
  }
  return [...parts].sort((x, y) => x - y);
}

/**
 * Perce la région : retire de `trous` ceux qui y tiennent, taille leur paroi et
 * rend, par côté, les bords à évider.
 */
function percer(t: Tailleur, r: Region, b0: Bout, b1: Bout, trous: Set<Trou>): Map<Cote, Debouche[]> {
  const parCote = new Map<Cote, Debouche[]>();
  const poses: Trou[] = [];
  for (const h of trous) {
    const paroi = paroiPercee(r, h);
    if (!paroi) continue;
    const ray = h.d / 2;
    if (poses.some((q) => q.selon === h.selon && chevauchent(q, h))) continue;

    // Le bord du trou, tel qu'il débouche sur chacune des deux faces.
    const travers = h.selon === 'z' ? h.at.y : h.at.z;
    const bord = (c: Cote): { t: number; s: number }[] => {
      const [fa, fb] = h.selon === 'z' ? [c.a.y, c.b.y] : [c.a.z, c.b.z];
      return ANGLES.map(({ cos, sin }) => ({ t: (travers + ray * sin - fa) / (fb - fa), s: h.s + ray * cos }));
    };
    const tient = (c: Cote, q: { t: number; s: number }): boolean => {
      const p = pointDe(c, q.t);
      return q.t > 1e-4 && q.t < 1 - 1e-4 && q.s > abscisse(b0, p) + 0.05 && q.s < abscisse(b1, p) - 0.05;
    };
    const bords = paroi.map((c) => ({ c, bord: bord(c) }));
    if (!bords.every(({ c, bord: q }) => q.every((x) => tient(c, x)))) continue;

    trous.delete(h);
    poses.push(h);
    for (const { c, bord: q } of bords) {
      const l = parCote.get(c);
      if (l) l.push({ bord: q });
      else parCote.set(c, [{ bord: q }]);
    }
    paroiDeTrou(t, h, bords.map(({ c, bord: q }) => q.map((x) => surCote(c, x))) as [P3[], P3[]]);
  }
  return parCote;
}

type P3 = readonly [number, number, number];

const surCote = (c: Cote, q: { t: number; s: number }): P3 => {
  const p = pointDe(c, q.t);
  return [q.s, p.y, p.z];
};

const ANGLES = Array.from({ length: FACETTES_TROU }, (_, k) => {
  const a = (2 * Math.PI * k) / FACETTES_TROU;
  return { cos: Math.cos(a), sin: Math.sin(a) };
});

function chevauchent(a: Trou, b: Trou): boolean {
  const [ta, tb] = a.selon === 'z' ? [a.at.y, b.at.y] : [a.at.z, b.at.z];
  const [pa, pb] = a.selon === 'z' ? [a.at.z, b.at.z] : [a.at.y, b.at.y];
  // Même abscisse mais parois opposées — les deux semelles : rien ne se touche.
  return Math.hypot(a.s - b.s, ta - tb) < (a.d + b.d) / 2 && Math.abs(pa - pb) < 1;
}

/**
 * Les deux côtés que traverse le trou, du plus bas au plus haut le long du
 * perçage — ou `null` s'il tombe sur un arrondi.
 *
 * ⚠ Même règle que la boulonnerie (`listerBoulons`) : la droite de perçage coupe
 * la section en tronçons de matière, et l'on perce celui qui est le plus près du
 * point coté. Deux règles, et la tige passerait à côté du trou.
 */
function paroiPercee(r: Region, h: Trou): [Cote, Cote] | null {
  const [fixe, vise] = h.selon === 'z' ? [h.at.y, h.at.z] : [h.at.z, h.at.y];
  const passages: { c: Cote; l: number }[] = [];
  for (const c of [r.exterieur, ...r.vides].flat()) {
    const [fa, fb, la, lb] =
      h.selon === 'z' ? [c.a.y, c.b.y, c.a.z, c.b.z] : [c.a.z, c.b.z, c.a.y, c.b.y];
    if (fa > fixe === fb > fixe) continue;
    passages.push({ c, l: la + ((lb - la) * (fixe - fa)) / (fb - fa) });
  }
  passages.sort((a, b) => a.l - b.l);
  let choix: [Cote, Cote] | null = null;
  let ecart = Infinity;
  for (let i = 0; i + 1 < passages.length; i += 2) {
    const [lo, hi] = [passages[i], passages[i + 1]] as [{ c: Cote; l: number }, { c: Cote; l: number }];
    const e = Math.max(0, lo.l - vise, vise - hi.l);
    if (e < ecart) {
      ecart = e;
      choix = [lo.c, hi.c];
    }
  }
  return choix;
}

/** Paroi du trou, tournée vers son axe, avec le tracé de ses deux bords. */
function paroiDeTrou(t: Tailleur, h: Trou, [bas, haut]: [P3[], P3[]]): void {
  const n = ANGLES.length;
  const normale = (k: number): P3 => {
    const { cos, sin } = ANGLES[k] as { cos: number; sin: number };
    return h.selon === 'z' ? [-cos, -sin, 0] : [-cos, 0, -sin];
  };
  const rangs = [bas, haut].map((bord) => bord.map((p, k) => t.sommet(...p, ...normale(k), OUVERTURE_TROU)));
  const [rb, rh] = rangs as [number[], number[]];
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    const [b0, b1, h0, h1] = [rb[k], rb[j], rh[k], rh[j]] as [number, number, number, number];
    if (h.selon === 'z') t.quad(b1, b0, h0, h1);
    else t.quad(b0, b1, h1, h0);
    for (const bord of [bas, haut]) t.arete(...(bord[k] as P3), ...(bord[j] as P3));
  }
  for (const bord of [bas, haut]) {
    const c = [0, 1, 2].map((i) => bord.reduce((s, p) => s + (p[i] as number), 0) / n);
    t.accroche(...(c as [number, number, number]), NATURE.centre);
  }
}
