import { couperDemiPlan } from '../core/build/connections/geom';
import { getProfile } from '../core/catalog/index';
import type { Profile } from '../core/catalog/types';
import { cutLengths, fibreAbscissa, memberFrame, type CutPlane, type Member } from '../core/geometry/member';
import type { Notch, NotchSide } from '../core/geometry/notches';
import { sectionOutline, type Pt2 } from '../core/geometry/section';

/**
 * CONTOURS EXTÉRIEURS d'une pièce grugée, bloc AK du format DSTV.
 *
 * ⚠ Un grugeage n'est PAS un trou : c'est un enlèvement de matière en rive, et
 * le format ne le décrit que par la silhouette obtenue. Le décrire autrement — en
 * BO, ou pas du tout — ferait sortir de la machine une pièce non grugée, qui ne
 * s'emboîterait pas.
 *
 * Une silhouette PAR FACE touchée : l'âme entaillée ne dit pas à la machine que
 * la semelle est partie avec. Une face intacte n'a pas de contour, l'en-tête la
 * décrit entièrement — coupes de biais comprises.
 */
export type FaceDeContour = 'v' | 'o' | 'u';

/** Point d'une face : abscisse depuis la pointe de la pièce, ordonnée depuis le bord d'origine. */
interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Contour {
  readonly face: FaceDeContour;
  /** Fermé : le premier point est répété à la fin, et lui seul. */
  readonly points: readonly Point[];
  /** Ordonnée du bord opposé à l'origine de la face. */
  readonly bord: number;
}

/** Une entaille en rive d'une face : de `x0` à `x1`, profonde de `d`. */
interface Entaille {
  readonly x0: number;
  readonly x1: number;
  readonly d: number;
}

/** Une face vue de l'extérieur : sa hauteur, et où chacune de ses fibres est coupée. */
interface VueDeFace {
  readonly face: FaceDeContour;
  readonly hauteur: number;
  /** Abscisse de chaque coupe au bas (`y` = 0) et en haut de la vue. */
  readonly debut: readonly [number, number];
  readonly fin: readonly [number, number];
}

const JEU = 0.01;

export function contoursGruges(m: Member): Contour[] {
  const p = getProfile(m.profileId);
  if (m.notches.length === 0 || !(p.shape === 'I' || p.shape === 'U' || p.shape === 'L' || p.shape === 'BOX')) return [];
  const { s0 } = cutLengths(m);
  const de = (cote: NotchSide): Entaille[] =>
    m.notches.filter((n) => n.side === cote && n.depth > 0).map((n: Notch) => ({ x0: n.s0 - s0, x1: n.s1 - s0, d: n.depth }));
  const [haut, bas, avant, arriere] = [de('sup'), de('inf'), de('gauche'), de('droite')];
  const out: Contour[] = [];

  if (haut.length + bas.length > 0) out.push(...silhouettes(vueDeFace(m, p, 'v'), bas, haut, []));
  const tf = p.shape === 'L' || p.shape === 'BOX' ? p.t : p.tf;
  for (const [face, dessus] of [['o', haut], ['u', bas]] as const) {
    // Une cornière n'a pas de semelle haute : son aile dressée finit à l'air libre.
    if (face === 'o' && p.shape === 'L') continue;
    /*
     * Un grugeage moins profond que la semelle l'amincit sans la couper : ce
     * n'est pas un contour, et le format n'a pas de mot pour lui.
     */
    const emportee = dessus.filter((n) => n.d >= tf - JEU);
    if (emportee.length + avant.length + arriere.length === 0) continue;
    // L'ordonnée d'une semelle part du bord ARRIÈRE : les entailles arrière sont en bas de la vue.
    out.push(...silhouettes(vueDeFace(m, p, face), arriere, avant, emportee));
  }
  return out;
}

/** Fibres de la section qui bordent une face à l'ordonnée `t`, sur l'épaisseur de sa paroi. */
function fibres(p: Profile, face: FaceDeContour, t: number): Pt2[] {
  const c = sectionOutline(p).outer;
  const ys = c.map((q) => q.y);
  const zs = c.map((q) => q.z);
  const [yMin, yMax, zMin, zMax] = [Math.min(...ys), Math.max(...ys), Math.min(...zs), Math.max(...zs)];
  const e = 't' in p ? p.t : 'tf' in p ? p.tf : 0;
  if (face === 'o') return [zMax, zMax - e].map((z) => ({ y: yMax - t, z }));
  if (face === 'u') return [zMin, zMin + e].map((z) => ({ y: yMax - t, z }));
  const ame = p.shape === 'I' ? [-p.tw / 2, p.tw / 2] : [yMin, yMin + ('tw' in p ? p.tw : e)];
  return ame.map((y) => ({ y, z: zMin + t }));
}

/** La face vue de l'extérieur ; un about en biseau y est pris à son arête la plus longue. */
function vueDeFace(m: Member, p: Profile, face: FaceDeContour): VueDeFace {
  const hauteur = face === 'v' ? p.h : p.b;
  const f = memberFrame(m);
  const { s0 } = cutLengths(m);
  const x = (plan: CutPlane, t: number): number[] => fibres(p, face, t).map((q) => fibreAbscissa(f, m.start, plan, q) - s0);
  return {
    face,
    hauteur,
    debut: [Math.min(...x(m.cutStart, 0)), Math.min(...x(m.cutStart, hauteur))],
    fin: [Math.max(...x(m.cutEnd, 0)), Math.max(...x(m.cutEnd, hauteur))],
  };
}

/**
 * Ce qui reste d'une face : entaillée en bas et en haut, coupée par ses deux
 * abouts, et en plusieurs tronçons là où elle est emportée sur toute sa hauteur.
 */
function silhouettes(v: VueDeFace, bas: readonly Entaille[], haut: readonly Entaille[], emportee: readonly Entaille[]): Contour[] {
  const H = v.hauteur;
  const g = Math.min(...v.debut) - 1;
  const d = Math.max(...v.fin) + 1;
  /*
   * ⚠ Une entaille d'about emporte tout ce qui est devant elle. Sur une coupe de
   * biais, elle commence derrière la pointe : prise à la lettre, elle laisserait
   * devant elle un crochet de quelques millimètres.
   */
  const jusquAuBout = (n: Entaille): Entaille => ({
    ...n,
    x0: n.x0 <= Math.max(...v.debut) + JEU ? g : n.x0,
    x1: n.x1 >= Math.min(...v.fin) - JEU ? d : n.x1,
  });
  const enBas = bas.map(jusquAuBout);
  const enHaut = haut.map(jusquAuBout);

  const troncons: [number, number][] = [];
  let x = g;
  for (const n of emportee.map(jusquAuBout).sort((a, b) => a.x0 - b.x0)) {
    if (n.x0 > x) troncons.push([x, n.x0]);
    x = Math.max(x, n.x1);
  }
  if (x < d) troncons.push([x, d]);

  return troncons.flatMap(([a, b]) => {
    const plein = [
      ...marches(enBas, a, b).map((q) => ({ y: q.x, z: q.d })),
      ...marches(enHaut, a, b).map((q) => ({ y: q.x, z: H - q.d })).reverse(),
    ];
    const pente = (l: readonly [number, number]): number => (l[1] - l[0]) / H;
    const apresLOrigine = couperDemiPlan(plein, { y: -1, z: pente(v.debut) }, -v.debut[0]);
    const reste = couperDemiPlan(apresLOrigine, { y: 1, z: -pente(v.fin) }, v.fin[0]);
    const points = anneau(reste.map((q) => ({ x: q.y, y: q.z })), v.face);
    return points.length < 4 ? [] : [{ face: v.face, points, bord: H }];
  });
}

/** Rive entaillée, de `a` à `b` : ses marches successives. */
function marches(entailles: readonly Entaille[], a: number, b: number): { x: number; d: number }[] {
  const xs = [...new Set([a, b, ...entailles.flatMap((n) => [n.x0, n.x1])])].filter((x) => x >= a && x <= b).sort((x, y) => x - y);
  return xs.slice(1).flatMap((x1, i) => {
    const x0 = xs[i] as number;
    const milieu = (x0 + x1) / 2;
    const d = Math.max(0, ...entailles.filter((n) => n.x0 <= milieu && milieu <= n.x1).map((n) => n.d));
    return [{ x: x0, d }, { x: x1, d }];
  });
}

/**
 * Contour fermé, prêt à écrire : au centième, sans point doublé ni aligné, le
 * premier point en bas à gauche.
 *
 * ⚠ Parcouru dans le sens direct, vu de l'extérieur de la face. Sur la semelle
 * haute, vue de dessus, l'ordonnée descend depuis le bord arrière : le sens
 * direct y est celui des ordonnées qui montent d'abord.
 */
function anneau(brut: readonly Point[], face: FaceDeContour): Point[] {
  const centieme = (v: number): number => Math.round(v * 100) / 100 + 0;
  const r = brut.map((q) => ({ x: centieme(q.x), y: centieme(q.y) }));
  const au = (i: number): Point => r[(i + r.length) % r.length] as Point;
  for (let i = 0; i < r.length && r.length > 2; ) {
    const [a, b, c] = [au(i - 1), au(i), au(i + 1)];
    const croix = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    // Un point à moins d'un centième de la droite de ses voisins n'est pas un sommet.
    if (Math.abs(croix) <= JEU * Math.hypot(c.x - a.x, c.y - a.y)) {
      r.splice(i, 1);
      i = Math.max(0, i - 2);
    } else i += 1;
  }
  if (r.length < 3) return [];
  const depart = r.reduce((k, q, i) => (q.x + q.y < au(k).x + au(k).y ? i : k), 0);
  const [premier, ...suite] = [...r.slice(depart), ...r.slice(0, depart)] as [Point, ...Point[]];
  return [premier, ...(face === 'o' ? suite.reverse() : suite), premier];
}
