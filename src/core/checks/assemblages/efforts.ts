import type { EndForces, Frame2dResult } from '../../analysis/frame2d';
import type { FrameAnalysisModel, Segment } from '../../analysis/frameModel';
import type { Combination } from '../../analysis/loadCases';
import { getProfile } from '../../catalog/index';

/**
 * EFFORTS AUX NŒUDS D'ASSEMBLAGE D'UN PORTIQUE.
 *
 * ⚠ Les efforts sont lus AUX NŒUDS, pas au milieu des barres. C'est toute la
 * différence : le moment d'un genou est le moment à l'about de la traverse, et
 * il n'a rien à voir avec le moment maximal de la barre, qui tombe en travée.
 * Vérifier un assemblage sur le moment maximal de la pièce qu'il tient reviendrait
 * à le surdimensionner sans savoir de combien.
 *
 * Ils sont rendus dans le repère de la PLATINE. Au genou elle est d'aplomb : effort
 * normal horizontal, tranchant vertical. Sur une toiture à 35 % les confondre avec ceux
 * de la barre inclinée échange un tiers du tranchant contre de l'effort normal. Au
 * faîtage, elle est dans le plan bissecteur des deux versants, qui penche quand leurs
 * pentes diffèrent. Au joint de deux tronçons, elle est d'équerre sur la barre.
 */

export interface EffortsAssemblage {
  /** Moment au nu de l'assemblage (N·mm) ; POSITIF quand il tend la fibre HAUTE. */
  readonly m: number;
  /** Effort tranchant dans le plan de la platine (N). */
  readonly v: number;
  /** Effort normal à la platine (N) ; positif en traction. */
  readonly n: number;
  readonly combinaison: string;
}

/** Efforts d'un genou, et ce qu'il faut savoir des deux barres qu'il assemble. */
export interface EffortsDeGenou extends EffortsAssemblage {
  readonly profilPoteau: string;
  readonly profilTraverse: string;
  /** Pente (tangente) de la traverse, du poteau vers la travée ; négative au poteau haut d'un toit à une pente. */
  readonly montee: number;
  /** Son cosinus. */
  readonly cosinus: number;
  /** Effort normal (positif en traction) et moment du poteau en tête (N, N·mm). */
  readonly poteau: { readonly n: number; readonly m: number };
  /** « portique courant, poteau gauche » */
  readonly lieu: string;
}

/** Efforts au joint des deux tronçons d'une traverse. */
export interface EffortsDeRaccord extends EffortsAssemblage {
  readonly profilTraverse: string;
  /** « portique courant, versant gauche » */
  readonly lieu: string;
}

export interface EffortsDuPortique {
  /** Un par poteau : un bâtiment monopente ou dissymétrique a deux genoux différents. */
  readonly genoux: readonly EffortsDeGenou[];
  readonly faitage: (EffortsAssemblage & { readonly profilTraverse: string }) | null;
  /** Un par traverse livrée en deux tronçons. */
  readonly raccords: readonly EffortsDeRaccord[];
}

/**
 * Relève les efforts d'assemblage d'un portique analysé, pour une combinaison.
 *
 * ⚠ TOUS les genoux. On ne lisait que le premier rencontré : celui du poteau
 * gauche. Sur un monopente le poteau haut est le plus fléchi, sur deux versants
 * inégaux c'est l'un ou l'autre selon la neige, et le vent de droite charge le
 * genou de droite.
 *
 * `amplification` est celle du second ordre, la même que pour les barres : un
 * genou d'ossature souple prend les mêmes moments majorés que son poteau.
 * `boulonnes` dit à quel tronçon chaque tronçon de traverse est assemblé.
 */
export function effortsAuxNoeuds(
  fm: FrameAnalysisModel,
  res: Frame2dResult,
  comb: Combination,
  options: { readonly amplification: number; readonly portique: string; readonly boulonnes: ReadonlyMap<string, string> },
): EffortsDuPortique {
  const combinaison = `${comb.id} — ${comb.label}`;
  const a = options.amplification;
  const roles = rolesParNoeud(fm);
  const milieu = (Math.min(...fm.nodes.map((n) => n.y)) + Math.max(...fm.nodes.map((n) => n.y))) / 2;

  const genoux: EffortsDeGenou[] = [];
  for (const [noeud, s] of roles) {
    if (!s.has('poteau') || !s.has('traverse')) continue;
    const traverse = plusFlechi(fm, res, noeud, 'traverse');
    const poteau = plusFlechi(fm, res, noeud, 'poteau');
    if (!traverse || !poteau) continue;
    // Du point de travail, sur l'axe du poteau, au nu de sa semelle intérieure.
    const nu = getProfile(poteau.seg.profileId).h / 2 / Math.max(0.2, Math.abs(traverse.seg.c));
    const efforts = enRepereDePlatine(traverse, nu);
    genoux.push({
      m: a * efforts.m,
      v: a * efforts.v,
      n: a * efforts.n,
      combinaison,
      profilPoteau: poteau.seg.profileId,
      profilTraverse: traverse.seg.profileId,
      montee: ((traverse.cote === 'a' ? 1 : -1) * traverse.seg.s) / Math.max(1e-9, Math.abs(traverse.seg.c)),
      cosinus: Math.abs(traverse.seg.c),
      poteau: { n: a * (poteau.cote === 'a' ? poteau.f.N1 : poteau.f.N2), m: a * Math.abs(poteau.m) },
      lieu: `${options.portique}, poteau ${(fm.nodes[noeud]?.y ?? 0) < milieu ? 'gauche' : 'droit'}`,
    });
  }

  const { sommet, joints } = noeudsDeTraverses(fm, roles, options.boulonnes);
  const raccords = joints.flatMap((noeud): EffortsDeRaccord[] => {
    const t = plusFlechi(fm, res, noeud, 'traverse');
    if (!t) return [];
    const { seg, f, cote, m } = t;
    const versant = seg.c * seg.s >= 0 ? 'gauche' : 'droit';
    return [
      {
        // Le repère local d'une barre dessinée de droite à gauche a son z vers le bas.
        m: -a * m * Math.sign(seg.c || 1),
        v: a * Math.abs(cote === 'a' ? f.V1 : f.V2),
        n: a * (cote === 'a' ? f.N1 : f.N2),
        combinaison,
        profilTraverse: seg.profileId,
        lieu: joints.length > 1 ? `${options.portique}, versant ${versant}` : options.portique,
      },
    ];
  });

  const traverse = sommet === null ? null : plusFlechi(fm, res, sommet, 'traverse');
  if (!traverse) return { genoux, faitage: null, raccords };
  const e = enRepereDePlatine(traverse, 0, inclinaisonAuFaitage(fm, sommet as number));
  return {
    genoux,
    faitage: { m: a * e.m, v: a * e.v, n: a * e.n, combinaison, profilTraverse: traverse.seg.profileId },
    raccords,
  };
}

/** Les rôles des barres qui aboutissent à chaque nœud. */
function rolesParNoeud(fm: FrameAnalysisModel): Map<number, Set<string>> {
  const roles = new Map<number, Set<string>>();
  for (const seg of fm.segments) {
    for (const n of [seg.a, seg.b]) {
      const s = roles.get(n) ?? new Set<string>();
      s.add(seg.role);
      roles.set(n, s);
    }
  }
  return roles;
}

/**
 * Les nœuds que partagent DEUX traverses, et elles seules : le faîtage, d'où toutes
 * descendent, et les joints de continuité, où l'une prolonge l'autre.
 * Un bâtiment monopente n'a pas de faîtage : il n'y a rien à y assembler.
 *
 * ⚠ Le faîtage était « le plus haut de ces nœuds » : la traverse d'un monopente
 * livrée en deux tronçons s'en découvrait un, en plein milieu de sa pente.
 */
function noeudsDeTraverses(
  fm: FrameAnalysisModel,
  roles: ReadonlyMap<number, ReadonlySet<string>>,
  boulonnes: ReadonlyMap<string, string>,
): { sommet: number | null; joints: number[] } {
  let sommet: number | null = null;
  let zMax = -Infinity;
  const joints: number[] = [];
  for (const [n, s] of roles) {
    if (!s.has('traverse') || s.size !== 1) continue;
    const abouts = fm.segments.filter((x) => x.a === n || x.b === n);
    const barres = [...new Set(abouts.map((x) => x.memberId))];
    if (barres.length < 2) continue;
    if (barres.some((id) => barres.includes(boulonnes.get(id) ?? ''))) {
      joints.push(n);
      continue;
    }
    const z = fm.nodes[n]?.z ?? -Infinity;
    const monte = abouts.some((x) => (fm.nodes[x.a === n ? x.b : x.a]?.z ?? 0) > z);
    if (!monte && z > zMax) {
      zMax = z;
      sommet = n;
    }
  }
  return { sommet, joints: joints.sort((i, j) => (fm.nodes[i]?.y ?? 0) - (fm.nodes[j]?.y ?? 0)) };
}

/** Un about de tronçon : le tronçon, son extrémité au nœud, ses efforts. */
interface About {
  readonly seg: Segment;
  readonly cote: 'a' | 'b';
  readonly f: EndForces;
  readonly m: number;
}

/**
 * Tronçon LE PLUS FLÉCHI parmi ceux d'un rôle qui aboutissent au nœud, et non le
 * premier rencontré.
 *
 * ⚠ Dès qu'il y a un débord de toiture, le genou peut être un point INTÉRIEUR :
 * deux tronçons y arrivent, celui de la portée et le petit porte-à-faux d'égout.
 * Le porte-à-faux, presque déchargé, y présente un moment quasi nul — et c'est
 * lui que rencontrait la première boucle venue. Le genou d'un portique de 20 m
 * ressortait à 0,3 kN·m quand le faîtage, moins sollicité par nature, en
 * annonçait 128.
 */
function plusFlechi(fm: FrameAnalysisModel, res: Frame2dResult, noeud: number, role: string): About | null {
  let meilleur: About | null = null;
  for (const [i, seg] of fm.segments.entries()) {
    if (seg.role !== role) continue;
    const cote = seg.a === noeud ? 'a' : seg.b === noeud ? 'b' : null;
    const f = res.endForces[i];
    if (!cote || !f) continue;
    const m = cote === 'a' ? f.M1 : f.M2;
    if (!meilleur || Math.abs(m) > Math.abs(meilleur.m)) meilleur = { seg, cote, f, m };
  }
  return meilleur;
}

/** De combien le plan bissecteur des deux traverses penche au faîtage (rad), positif quand son pied va vers la droite. */
function inclinaisonAuFaitage(fm: FrameAnalysisModel, sommet: number): number {
  // Directions qui descendent du faîtage : leur somme suit les platines vers le bas.
  const bras = fm.segments
    .filter((x) => x.role === 'traverse' && (x.a === sommet || x.b === sommet))
    .map((x) => (x.a === sommet ? { y: x.c, z: x.s } : { y: -x.c, z: -x.s }));
  return Math.atan2(
    bras.reduce((t, x) => t + x.y, 0),
    -bras.reduce((t, x) => t + x.z, 0),
  );
}

/**
 * Moment, tranchant et effort normal d'une traverse à la distance `s` de son
 * about, dans le repère de la platine, qui penche de `inclinaison`.
 *
 * ⚠ Le moment du calcul est celui du POINT DE TRAVAIL, à l'axe du poteau. La
 * platine est à une demi-hauteur de poteau de là, où il a déjà baissé de V·h/2 :
 * une dizaine de pour cent sur un portique courant. C'est à son nu que la norme
 * demande de vérifier l'assemblage (EN 1993-1-8 § 5.3, figure 5.6).
 */
function enRepereDePlatine(t: About, s: number, inclinaison = 0): { m: number; v: number; n: number } {
  const { seg, f, cote } = t;
  const [m0, m1, v0] = cote === 'a' ? [f.M1, f.M2, f.V1] : [f.M2, f.M1, f.V2];
  // Diagramme parabolique du tronçon, exact sous charge répartie.
  const k = Math.min(1, s / seg.L);
  const m = m0 + v0 * k * seg.L + (m1 - m0 - v0 * seg.L) * k * k;

  // Effort exercé par le nœud sur l'about, en axes globaux.
  const fx = cote === 'a' ? -f.N1 : f.N2;
  const fy = seg.c * fx - seg.s * v0;
  const fz = seg.s * fx + seg.c * v0;
  const versPortee = (cote === 'a' ? 1 : -1) * Math.sign(seg.c || 1);
  const [c, si] = [Math.cos(inclinaison), Math.sin(inclinaison)];
  return {
    // Le repère local d'une barre dessinée de droite à gauche a son z vers le bas.
    m: -m * Math.sign(seg.c || 1),
    v: Math.abs(fz * c - fy * si),
    n: -(fy * c + fz * si) * versPortee,
  };
}
