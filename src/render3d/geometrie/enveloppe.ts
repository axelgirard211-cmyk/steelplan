import { hauteurDuPan, type PanneauEnveloppe } from '../../core/build/enveloppe';
import { cross, dot } from '../../core/math/vec3';
import type { SystemeEnveloppe } from '../../core/model/enveloppe';
import { mm, type Forme } from './forme';
import { NATURE, Tailleur, type Solide } from './solide';

/**
 * PAN DE COUVERTURE OU DE BARDAGE — la tôle nervurée, telle qu'elle se pose.
 *
 * Le pan est un profil filé suivant ses ondes : une peau extérieure, une peau
 * intérieure, et ce qu'il y a entre elles. On le taille bande par bande, d'un pli
 * au suivant ; chaque bande s'arrête au bord du pan et au droit des ouvertures.
 *
 * Repère : x vers l'extérieur, z suivant les ondes, y complète.
 */

/** Un pli du profil : abscisse suivant la pose, et hauteur des deux peaux (mm). */
interface Pli {
  readonly s: number;
  readonly dehors: number;
  readonly dedans: number;
}

/** Épaisseur dessinée d'une tôle nue (mm). ⚠ La vraie, 0,63, se perdrait dans la profondeur de l'image. */
const TOLE = 1.5;
/** Nervure courante : trois au mètre, quarante-cinq de haut. */
const PAS = 1000 / 3;
const NERVURE = { plage: 218, flanc: 38, crete: 39 } as const;
/** Nervure d'un panneau de toiture, au-dessus de son épaisseur (mm). */
const NERVURE_PANNEAU = 35;
/** Joint creux entre deux panneaux de façade (mm). */
const JOINT = { large: 14, fond: 7 } as const;

/** Hauteur de la crête au-dessus des appuis : c'est elle qui porte les façonnés (mm). */
export function creteDe(p: Pick<PanneauEnveloppe, 'nature'>, sys: SystemeEnveloppe): number {
  return sys.id.startsWith('sandwich') && p.nature === 'couverture' ? sys.epaisseur + NERVURE_PANNEAU : sys.epaisseur;
}

/** Plis d'un motif répété sur toute la largeur du pan. */
function repeter(largeur: number, pas: number, motif: readonly (readonly [number, number])[], tracer: (h: number) => Omit<Pli, 's'>): Pli[] {
  const out: Pli[] = [];
  for (let s0 = 0; s0 < largeur; s0 += pas) for (const [s, h] of motif) out.push({ s: s0 + s, ...tracer(h) });
  // La dernière largeur est recoupée au bord du pan.
  const dedans = out.filter((p) => p.s < largeur - 0.5);
  const suite = out[dedans.length];
  const der = dedans[dedans.length - 1] as Pli;
  const t = suite ? (largeur - der.s) / (suite.s - der.s) : 0;
  const entre = (a: number, b: number): number => a + (b - a) * t;
  dedans.push(suite ? { s: largeur, dehors: entre(der.dehors, suite.dehors), dedans: entre(der.dedans, suite.dedans) } : { ...der, s: largeur });
  return dedans;
}

function plisDe(p: PanneauEnveloppe, sys: SystemeEnveloppe): Pli[] {
  const { plage, flanc, crete } = NERVURE;
  const onde: readonly (readonly [number, number])[] = [
    [0, 0],
    [plage, 0],
    [plage + flanc, 1],
    [plage + flanc + crete, 1],
  ];
  const e = sys.epaisseur;
  const nervures = (tracer: (h: number) => Omit<Pli, 's'>): Pli[] => repeter(p.largeur, PAS, onde, tracer);
  if (sys.id.startsWith('sandwich')) {
    if (p.nature === 'couverture') return nervures((h) => ({ dehors: e + NERVURE_PANNEAU * h, dedans: 0 }));
    const { large, fond } = JOINT;
    const joint = [[0, 1], [large / 2, 1], [large / 2 + 1, 0], [sys.largeurUtile - large / 2 - 1, 0], [sys.largeurUtile - large / 2, 1]] as const;
    return repeter(p.largeur, sys.largeurUtile, joint, (h) => ({ dehors: e - fond * h, dedans: 0 }));
  }
  const creux = 45 - TOLE;
  // Sous l'étanchéité, plane, c'est le bac qui est nervuré ; en double peau, le plateau est lisse.
  if (sys.id === 'etancheite') return nervures((h) => ({ dehors: e, dedans: creux * h }));
  if (sys.id === 'double-peau') return nervures((h) => ({ dehors: e - 45 + TOLE + creux * h, dedans: 0 }));
  return nervures((h) => ({ dehors: TOLE + creux * h, dedans: creux * h }));
}

/** Une bande de pan : ce qui est plein entre deux plis, du bas vers le haut. */
interface Bande {
  readonly bas: number;
  /** Cote du haut, ou bord du pan, qui peut être en pente. */
  readonly haut: number | 'bord';
}

export function formeDePan(p: PanneauEnveloppe, sys: SystemeEnveloppe): Forme {
  const y = cross(p.ondes, p.normale);
  // La pose va d'un bout à l'autre du bâtiment, sur les deux longs pans dans le
  // même sens : vue de dehors, elle va tantôt vers la droite, tantôt vers la gauche.
  const sens = dot(y, p.pose) > 0 ? 1 : -1;
  const cle = [
    'e',
    sys.id,
    p.nature,
    sens,
    mm(p.largeur),
    p.haut.map(([s, v]) => `${mm(s)},${mm(v)}`).join(' '),
    p.percements.map((t) => [t.s0, t.s1, t.v0, t.v1].map(mm).join(',')).join(' '),
  ].join('|');
  return { cle, tailler: () => taillerPan(p, plisDe(p, sys), sens), pose: { x: p.normale, y, z: p.ondes, o: p.origine } };
}

type Point = readonly [number, number, number];

function taillerPan(p: PanneauEnveloppe, plis: readonly Pli[], sens: 1 | -1): Solide {
  const t = new Tailleur();
  const poser = ([h, s, v]: Point): Point => [h, s * sens, v];
  /** Quadrilatère tourné vers `n`, dans le repère (hauteur, pose, ondes). */
  const face = (coins: readonly [Point, Point, Point, Point], n: Point, ouvert = 1): void => {
    const [a, b, c, d] = coins.map(poser) as [Point, Point, Point, Point];
    const [nx, ny, nz] = poser(n);
    const l = Math.hypot(nx, ny, nz);
    const [i, j, k, m] = [a, b, c, d].map((q) => t.sommet(q[0], q[1], q[2], nx / l, ny / l, nz / l, ouvert)) as [number, number, number, number];
    // Les deux diagonales suffisent à dire de quel côté regarde le quadrilatère.
    const [u, w] = [c.map((q, z) => q - (a[z] as number)), d.map((q, z) => q - (b[z] as number))] as [number[], number[]];
    const vers = ((u[1] as number) * (w[2] as number) - (u[2] as number) * (w[1] as number)) * nx
      + ((u[2] as number) * (w[0] as number) - (u[0] as number) * (w[2] as number)) * ny
      + ((u[0] as number) * (w[1] as number) - (u[1] as number) * (w[0] as number)) * nz;
    if (vers > 0) t.quad(i, j, k, m);
    else t.quad(m, k, j, i);
  };
  const arete = (a: Point, b: Point): void => t.arete(...poser(a), ...poser(b));

  const bord = (s: number): number => hauteurDuPan(p, s);
  const cotes = [...new Set(p.percements.flatMap((q) => [q.v0, q.v1]))].sort((a, b) => a - b);
  const abscisses = abscissesDe(p, plis, cotes);
  const profil = abscisses.map((s) => hauteurs(plis, s));

  /** Ce qui est plein entre deux abscisses voisines. */
  const bandes = abscisses.slice(1).map((s1, k): Bande[] => {
    const milieu = ((abscisses[k] as number) + s1) / 2;
    let pleins: Bande[] = [{ bas: 0, haut: 'bord' }];
    for (const q of p.percements) {
      if (q.s0 > milieu || q.s1 < milieu) continue;
      pleins = pleins.flatMap(({ bas, haut }): Bande[] => {
        const h = haut === 'bord' ? bord(milieu) : haut;
        if (q.v1 <= bas || q.v0 >= h) return [{ bas, haut }];
        return [...(q.v0 > bas + 1 ? [{ bas, haut: q.v0 }] : []), ...(q.v1 < h - 1 ? [{ bas: q.v1, haut }] : [])];
      });
    }
    return pleins;
  });
  /** Une bande à une abscisse, recoupée à la hauteur de toutes les ouvertures : ses voisines l'y rejoignent. */
  const paliers = (b: Bande, s0: number, s1: number): [number, number][] => {
    const [h0, h1] = b.haut === 'bord' ? [bord(s0), bord(s1)] : [b.haut, b.haut];
    const entre = cotes.filter((v) => v > b.bas + 0.01 && v < Math.max(h0, h1) - 0.01 && v <= Math.min(h0, h1) + 0.01);
    return [[b.bas, b.bas], ...entre.map((v): [number, number] => [v, v]), [h0, h1]];
  };

  bandes.forEach((pleins, k) => {
    const [s0, s1] = [abscisses[k] as number, abscisses[k + 1] as number];
    const [a, b] = [profil[k] as Omit<Pli, 's'>, profil[k + 1] as Omit<Pli, 's'>];
    const ds = s1 - s0;
    for (const plein of pleins) {
      const l = paliers(plein, s0, s1);
      l.slice(1).forEach(([v0, v1], i) => {
        const [u0, u1] = l[i] as [number, number];
        face([[a.dehors, s0, u0], [b.dehors, s1, u1], [b.dehors, s1, v1], [a.dehors, s0, v0]], [ds, a.dehors - b.dehors, 0]);
        face([[a.dedans, s0, u0], [b.dedans, s1, u1], [b.dedans, s1, v1], [a.dedans, s0, v0]], [-ds, b.dedans - a.dedans, 0]);
      });
      const [bas, haut] = [l[0], l[l.length - 1]] as [[number, number], [number, number]];
      for (const [[v0, v1], n] of [[bas, -1], [haut, 1]] as const) {
        face([[a.dedans, s0, v0], [a.dehors, s0, v0], [b.dehors, s1, v1], [b.dedans, s1, v1]], [0, (-n * (v1 - v0)) / ds, n]);
        arete([a.dehors, s0, v0], [b.dehors, s1, v1]);
      }
    }
  });

  // Chants : là où une bande s'arrête et que sa voisine ne la prolonge pas.
  abscisses.forEach((s, k) => {
    const { dehors, dedans } = profil[k] as Omit<Pli, 's'>;
    const couvre = (l: readonly Bande[] | undefined, v: number): boolean => (l ?? []).some((b) => v > b.bas && v < (b.haut === 'bord' ? bord(s) : b.haut));
    const niveaux = [0, ...cotes.filter((v) => v > 0.01 && v < bord(s) - 0.01), bord(s)];
    niveaux.slice(1).forEach((v1, i) => {
      const v0 = niveaux[i] as number;
      const [avant, apres] = [couvre(bandes[k - 1], (v0 + v1) / 2), couvre(bandes[k], (v0 + v1) / 2)];
      if (avant === apres) return;
      face([[dedans, s, v0], [dehors, s, v0], [dehors, s, v1], [dedans, s, v1]], [0, avant ? 1 : -1, 0], 0.8);
      arete([dehors, s, v0], [dehors, s, v1]);
      for (const v of [v0, v1]) t.accroche(...poser([dehors, s, v]), NATURE.sommet);
    });
  });
  for (const [s, v] of p.haut) t.accroche(...poser([hauteurs(plis, s).dehors, s, v]), NATURE.sommet);
  return t.solide();
}

/**
 * Abscisses où taillent les bandes : les plis, les sommets du bord haut, les bords
 * des ouvertures, et là où le bord haut passe à la hauteur d'une ouverture.
 */
function abscissesDe(p: PanneauEnveloppe, plis: readonly Pli[], cotes: readonly number[]): number[] {
  const croisees = p.haut.slice(1).flatMap(([s1, v1], k) => {
    const [s0, v0] = p.haut[k] as readonly [number, number];
    return cotes.flatMap((v) => ((v - v0) * (v - v1) < 0 ? [s0 + ((s1 - s0) * (v - v0)) / (v1 - v0)] : []));
  });
  const toutes = [...plis.map((q) => q.s), ...p.haut.map(([s]) => s), ...p.percements.flatMap((q) => [q.s0, q.s1]), ...croisees].sort((a, b) => a - b);
  return toutes.filter((s, k) => k === 0 || s - (toutes[k - 1] as number) > 0.01);
}

function hauteurs(plis: readonly Pli[], s: number): Omit<Pli, 's'> {
  const k = Math.max(1, plis.findIndex((q) => q.s >= s - 1e-6));
  const [a, b] = [plis[k - 1] as Pli, plis[k] as Pli];
  const t = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s)));
  return { dehors: a.dehors + (b.dehors - a.dehors) * t, dedans: a.dedans + (b.dedans - a.dedans) * t };
}

