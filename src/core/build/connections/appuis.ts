import { getProfile } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import type { Bout } from '../../geometry/coupeDAbout';
import { contourJarret } from '../../geometry/jarret';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { contient, cotesDe, jusquA, longueur2, morceaux, rectangleDe, type CotePlan } from '../../geometry/polygone';
import { sectionOutline, type Pt2 } from '../../geometry/section';
import { add, cross, distance, dot, length, lerp, normalize, scale, sub, type Vec3 } from '../../math/vec3';
import type { Haunch, Plate } from '../types';
import { plateFrame } from './geom';

/**
 * PAR OÙ DEUX PIÈCES SE TOUCHENT — donc où court le cordon qui les tient.
 *
 * Une même ligne donne sa longueur à la gamme de soudage, son point d'amorce au plan
 * et son bourrelet à la vue 3D.
 *
 * ⚠ Lue sur les pièces EN PLACE, et non au rang des sommets ni au nom de la tôle : une
 * tôle retaillée ou déplacée à la main n'est plus celle que le générateur a posée. Un
 * raidisseur recoupé n'avait plus ses six sommets : on y prenait pour soudé un bord
 * quelconque, ou aucun, et le modèle entier refusait le geste.
 */
export type PieceSoudee = Member | Plate | Haunch;

export interface Appui {
  /** Se touchent-elles ? Sinon, ce qui suit dit seulement où elles sont le plus près. */
  readonly touche: boolean;
  /** Un about vient buter sur l'autre pièce : le cordon fait le tour de son profil. */
  readonly tour: { readonly barre: Member; readonly bout: Bout } | null;
  /** Pourtour de la zone où les deux pièces sont à plat l'une sur l'autre. */
  readonly rives: readonly RiveSoudee[];
  /** Bords par lesquels une tôle debout s'appuie. */
  readonly bords: readonly BordSoude[];
}

/** Rive d'une pièce À PLAT sur une paroi : un cordon, dans l'angle. */
export interface RiveSoudee {
  readonly a: Vec3;
  readonly b: Vec3;
  /** Court sur la pièce qui dépasse, en s'écartant de l'autre (unitaire). */
  readonly dehors: Vec3;
  /** Suit l'épaisseur de l'autre (unitaire). */
  readonly monte: Vec3;
}

/** Bord d'une tôle DEBOUT contre une paroi, à mi-épaisseur : un cordon de chaque côté. */
export interface BordSoude {
  readonly a: Vec3;
  readonly b: Vec3;
  /** Dans le plan de la tôle, en s'écartant de la paroi (unitaire). */
  readonly monte: Vec3;
  /** Normale de la tôle, et la moitié de son épaisseur : d'un cordon à l'autre. */
  readonly lateral: Vec3;
  readonly demi: number;
  readonly sur: NatureDeParoi;
}

export type NatureDeParoi = 'semelle' | 'ame' | 'chant' | 'face' | 'about';

/** Au-delà de ce jeu, un cordon d'angle ne ferme plus le joint (mm). */
const JEU = 2;
/** Écart toléré entre deux faces posées l'une sur l'autre (mm). */
const JEU_A_PLAT = 3;
/** Cosinus au-dessus duquel deux faces sont à plat. */
const A_PLAT = 0.95;

const RIEN: Appui = { touche: true, tour: null, rives: [], bords: [] };

/** Par où `soudee` touche `porteuse` ; si rien ne touche, par où elle en est le plus près. */
export function appuiEntre(porteuse: PieceSoudee, soudee: PieceSoudee): Appui {
  if (estTole(soudee)) return appuiDUneTole(soudee, porteuse);
  if (estJarret(soudee)) {
    const bord = ameDuJarret(soudee, estTole(porteuse) ? 'racine' : 'rive');
    return { ...RIEN, touche: paroisDe(porteuse).some((w) => estSur(w, bord.a) && estSur(w, bord.b)), bords: [bord] };
  }
  const parois = paroisDe(porteuse);
  const bute = aboutContre(soudee, parois);
  if (bute) return { ...RIEN, tour: { barre: soudee, bout: bute } };
  const rives = facesDe(soudee).flatMap((p) => parois.flatMap((q) => rivesCommunes(p, q)));
  return rives.length > 0 ? { ...RIEN, rives } : { ...RIEN, touche: false, tour: { barre: soudee, bout: aboutVers(soudee, porteuse) } };
}

export const estTole = (x: PieceSoudee): x is Plate => 'outline' in x;
export const estJarret = (x: PieceSoudee): x is Haunch => 'rootDepth' in x;
const estBarre = (x: PieceSoudee): x is Member => !estTole(x) && !estJarret(x);

/**
 * La pièce porteuse, puis celle qu'on soude dessus.
 *
 * ⚠ Une tôle se soude SUR une barre, dans quelque ordre qu'on les donne — à moins que
 * la barre ne vienne y buter par un bout. Prise à l'envers, l'oreille posée au milieu
 * d'une traverse demandait un cordon tout autour de l'about de la traverse. Un jarret,
 * lui, tient à sa traverse et à sa platine, et porte ce qu'on pose sous sa semelle.
 */
export function ordreDeSoudage<T extends PieceSoudee>(a: T, b: T): readonly [T, T] {
  if (estTole(a) && estBarre(b) && !coiffe(b, a)) return [b, a];
  const jarret = estJarret(a) || estJarret(b);
  return jarret && !appuiEntre(a, b).touche && appuiEntre(b, a).touche ? [b, a] : [a, b];
}

function appuiDUneTole(pl: Plate, sur: PieceSoudee): Appui {
  const barre = estTole(sur) || estJarret(sur) ? null : sur;
  const bout = barre && coiffe(barre, pl);
  if (barre && bout) return { ...RIEN, tour: { barre, bout } };
  const parois = paroisDe(sur);
  const rives = facesDe(pl).flatMap((p) => parois.flatMap((q) => rivesCommunes(p, q)));
  if (rives.length > 0) return { ...RIEN, rives };
  const bords = parois.flatMap((w) => bordsContre(pl, w));
  return bords.length > 0 ? { ...RIEN, bords } : { ...RIEN, touche: false, bords: bordLePlusProche(pl, sur) };
}

/* ------------------------------------------------------------------ */
/* Abouts                                                               */
/* ------------------------------------------------------------------ */

const BOUTS: readonly Bout[] = ['start', 'end'];
const coupe = (m: Member, bout: Bout): Member['cutStart'] => (bout === 'start' ? m.cutStart : m.cutEnd);

/** Point de la section, sur la coupe d'un about. */
export function surLaCoupe(m: Member, bout: Bout, q: Pt2 = { y: 0, z: 0 }): Vec3 {
  const f = memberFrame(m);
  return sectionPointAt(f, m.start, fibreAbscissa(f, m.start, coupe(m, bout), q), q);
}

/**
 * De quel bout de la barre ce point est-il ? ⚠ Compté entre ses COUPES, non entre les
 * nœuds de son épure : la platine d'une console est à deux cents millimètres de l'axe du
 * poteau, et à cent du bout libre, où l'on dessinait ses cordons.
 */
export function boutDuCote(m: Member, q: Vec3): Bout {
  const milieu = scale(add(surLaCoupe(m, 'start'), surLaCoupe(m, 'end')), 0.5);
  return dot(sub(q, milieu), memberFrame(m).ax) < 0 ? 'start' : 'end';
}

/** Le bout de cette barre que la tôle coiffe, à plat contre sa coupe. */
export function coiffe(m: Member, pl: Plate): Bout | null {
  const { n } = plateFrame(pl);
  const f = memberFrame(m);
  const profil = getProfile(m.profileId);
  const d = sub(pl.origin, m.start);
  const surLeProfil = Math.abs(dot(d, f.ay)) <= profil.b / 2 && Math.abs(dot(d, f.az)) <= profil.h / 2;
  return (
    BOUTS.find((bout) => {
      const { normal, point } = coupe(m, bout);
      if (Math.abs(dot(n, normal)) < 0.9998 || Math.abs(Math.abs(dot(sub(pl.origin, point), normal)) - pl.thickness / 2) > JEU_A_PLAT) return false;
      // ⚠ Descendue sous un jarret, une platine a son centre hors du profil : c'est l'axe de la barre qui la perce.
      return surLeProfil || contient(pl.outline, dansLePlan(plateFrame(pl), pl.origin, surLaCoupe(m, bout)));
    }) ?? null
  );
}

/** Le bout par lequel une barre vient buter sur une de ces parois. */
function aboutContre(m: Member, parois: readonly Paroi[]): Bout | null {
  return (
    BOUTS.find((bout) => {
      const q = surLaCoupe(m, bout);
      return parois.some((w) => Math.abs(dot(coupe(m, bout).normal, w.n)) > A_PLAT && Math.abs(dot(sub(q, w.o), w.n)) < JEU_A_PLAT && contient(w.contour, dansLePlan(w, w.o, q), 1));
    }) ?? null
  );
}

/** Le bout d'une barre qui regarde une autre pièce. */
function aboutVers(b: Member, sur: PieceSoudee): Bout {
  const loin = (q: Vec3): number => {
    if (estTole(sur)) return distance(q, sur.origin);
    if (estJarret(sur)) return distance(q, scale(add(sur.root, sur.tip), 0.5));
    const { ax } = memberFrame(sur);
    const s = Math.max(0, Math.min(distance(sur.start, sur.end), dot(sub(q, sur.start), ax)));
    return distance(q, add(sur.start, scale(ax, s)));
  };
  return loin(b.start) <= loin(b.end) ? 'start' : 'end';
}

/* ------------------------------------------------------------------ */
/* Faces posées l'une sur l'autre, bords posés sur une face              */
/* ------------------------------------------------------------------ */

/** Face plane d'une pièce. */
interface Paroi {
  readonly sur: NatureDeParoi;
  /** Un point de la face, ses deux axes, et la normale qui sort du métal. */
  readonly o: Vec3;
  readonly u: Vec3;
  readonly v: Vec3;
  readonly n: Vec3;
  /** Étendue de la face, dans ses axes. */
  readonly contour: readonly Pt2[];
  /** Au-delà du côté `i` de ce contour, n'y a-t-il plus de métal ? */
  readonly libre: (i: number) => boolean;
}

const dansLePlan = ({ u, v }: Pick<Paroi, 'u' | 'v'>, o: Vec3, q: Vec3): Pt2 => {
  const d = sub(q, o);
  return { y: dot(d, u), z: dot(d, v) };
};
const horsDuPlan = ({ u, v }: Pick<Paroi, 'u' | 'v'>, q: Pt2): Vec3 => add(scale(u, q.y), scale(v, q.z));

/**
 * Le pourtour de ce que deux faces ont en commun : les rives de `p` posées sur `q`, et
 * celles de `q` que `p` déborde — c'est par-dessous qu'on y soude.
 */
function rivesCommunes(p: Paroi, q: Paroi): RiveSoudee[] {
  if (dot(p.n, q.n) > -A_PLAT) return [];
  const enFace = q.contour.map((x) => dansLePlan(p, p.o, add(q.o, horsDuPlan(q, x))));
  const poser = (k: CotePlan, autre: readonly Pt2[], vers: 1 | -1, monte: Vec3): RiveSoudee[] => {
    // Un demi-millimètre à côté du trait : dessus, on ne saurait dire dedans ou dehors.
    const garde = (x: Pt2): boolean => contient(autre, { y: x.y + (vers * k.dehors.y) / 2, z: x.z + (vers * k.dehors.z) / 2 });
    return morceaux(k.a, k.b, autre, garde).flatMap(([x, y]) => {
      const [a, b] = [add(p.o, horsDuPlan(p, x)), add(p.o, horsDuPlan(p, y))];
      const jeu = Math.abs(dot(sub(scale(add(a, b), 0.5), q.o), q.n));
      return jeu < JEU_A_PLAT ? [{ a, b, dehors: horsDuPlan(p, k.dehors), monte }] : [];
    });
  };
  return [
    ...cotesDe(p.contour).flatMap((k) => (p.libre(k.rang) ? poser(k, enFace, -1, q.n) : [])),
    ...cotesDe(enFace).flatMap((k) => (q.libre(k.rang) ? poser(k, p.contour, 1, scale(q.n, -1)) : [])),
  ];
}

/** Le point est-il sur cette face, à la tolérance d'un congé près au bord ? */
const estSur = (w: Paroi, q: Vec3): boolean => Math.abs(dot(sub(q, w.o), w.n)) < JEU && contient(w.contour, dansLePlan(w, w.o, q), 5);

/** Les bords d'une tôle debout qui s'appuient sur cette face. */
function bordsContre(pl: Plate, w: Paroi): BordSoude[] {
  const f = plateFrame(pl);
  const demi = pl.thickness / 2;
  const penche = Math.abs(dot(f.n, w.n));
  if (penche > A_PLAT) return [];
  // Ses chants sont d'équerre : penchée, c'est son arête qui touche, et non son plan moyen.
  const jeu = (q: Vec3): number => Math.abs(dot(sub(q, w.o), w.n) - demi * penche);
  return cotesDe(pl.outline).flatMap((k) => {
    const [a, b, monte] = [add(pl.origin, horsDuPlan(f, k.a)), add(pl.origin, horsDuPlan(f, k.b)), scale(horsDuPlan(f, k.dehors), -1)];
    if (dot(monte, w.n) < 0.1 || jeu(a) > JEU || jeu(b) > JEU) return [];
    const [pa, pb] = [dansLePlan(w, w.o, a), dansLePlan(w, w.o, b)];
    const t = (q: Pt2): number => longueur2(pa, q) / longueur2(pa, pb);
    return morceaux(pa, pb, w.contour, (q) => contient(w.contour, q, 0.5)).map(
      ([x, y]): BordSoude => ({ a: lerp(a, b, t(x)), b: lerp(a, b, t(y)), monte, lateral: f.n, demi, sur: w.sur }),
    );
  });
}

/**
 * Rien ne touche : le bord le plus proche, et le plus long à un demi-millimètre près. ⚠ De la tôle
 * d'en face, et non de son plan : quatre bords en étaient à la même distance, et le cordon de la
 * tête d'un potelet penché à la main courait sur son côté.
 */
function bordLePlusProche(pl: Plate, sur: PieceSoudee): BordSoude[] {
  const f = plateFrame(pl);
  const ecart = (q: Vec3): number => {
    if (estTole(sur)) {
      const [{ u, v, n }, r] = [plateFrame(sur), sub(q, sur.origin)];
      return Math.hypot(jusquA(sur.outline, { y: dot(r, u), z: dot(r, v) }), dot(r, n));
    }
    if (estJarret(sur)) return distance(q, scale(add(sur.root, sur.tip), 0.5));
    const { ax } = memberFrame(sur);
    const r = sub(q, sur.start);
    return length(sub(r, scale(ax, dot(r, ax))));
  };
  const cotes = cotesDe(pl.outline).map((k) => {
    const [a, b] = [add(pl.origin, horsDuPlan(f, k.a)), add(pl.origin, horsDuPlan(f, k.b))];
    return { a, b, monte: scale(horsDuPlan(f, k.dehors), -1), l: distance(a, b), ecart: ecart(scale(add(a, b), 0.5)) };
  });
  const mini = Math.min(...cotes.map((c) => c.ecart));
  const proches = cotes.filter((c) => c.ecart < mini + 0.5);
  const maxi = Math.max(...proches.map((c) => c.l));
  const pres = proches.find((c) => c.l > maxi - 1e-3);
  return pres ? [{ a: pres.a, b: pres.b, monte: pres.monte, lateral: f.n, demi: pl.thickness / 2, sur: 'face' }] : [];
}

/* ------------------------------------------------------------------ */
/* Faces d'une tôle, d'un jarret                                         */
/* ------------------------------------------------------------------ */

/** Les faces par lesquelles une pièce se pose à plat sur une autre. */
function facesDe(x: PieceSoudee): Paroi[] {
  if (estTole(x)) return facesDeTole(x);
  return estJarret(x) ? facesDeJarret(x) : facesDeBarre(x);
}

/** Tout ce sur quoi l'on peut souder : ces faces, et ce que la scie ou la découpe a laissé — les chants d'une tôle, les abouts d'une barre. */
function paroisDe(x: PieceSoudee): Paroi[] {
  return [...facesDe(x), ...(estTole(x) ? chantsDe(x) : estJarret(x) ? [] : aboutsDe(x))];
}

function chantsDe(pl: Plate): Paroi[] {
  const f = plateFrame(pl);
  return cotesDe(pl.outline).map((k): Paroi => {
    const n = horsDuPlan(f, k.dehors);
    const l = longueur2(k.a, k.b);
    return {
      sur: 'chant',
      o: add(add(pl.origin, horsDuPlan(f, k.a)), scale(f.n, -pl.thickness / 2)),
      u: horsDuPlan(f, { y: (k.b.y - k.a.y) / l, z: (k.b.z - k.a.z) / l }),
      v: f.n,
      n,
      contour: rectangleDe(0, l, 0, pl.thickness),
      libre: () => true,
    };
  });
}

function facesDeTole(pl: Plate): Paroi[] {
  const { u, v, n } = plateFrame(pl);
  return [1, -1].map((k): Paroi => ({
    sur: 'face',
    o: add(pl.origin, scale(n, (k * pl.thickness) / 2)),
    u,
    v,
    n: scale(n, k),
    contour: pl.outline,
    libre: () => true,
  }));
}

/** L'âme d'un jarret, debout contre la platine par sa racine, ou sous la traverse par sa rive. */
function ameDuJarret(h: Haunch, par: 'racine' | 'rive'): BordSoude {
  const { haut, bas, pointe } = contourJarret(h);
  const profil = getProfile(h.profileId);
  const [vers, dedans] = par === 'racine' ? [bas, pointe] : [pointe, bas];
  const u = normalize(sub(vers, haut));
  const r = sub(dedans, haut);
  const monte = normalize(sub(r, scale(u, dot(r, u))));
  return { a: haut, b: vers, monte, lateral: cross(u, monte), demi: (profil.shape === 'I' ? profil.tw : 0) / 2, sur: 'semelle' };
}

/** Le dessous de la semelle d'un jarret, et les deux faces de son âme. */
function facesDeJarret(h: Haunch): Paroi[] {
  const profil = getProfile(h.profileId);
  if (profil.shape !== 'I') return [];
  const { haut, bas, pointe } = contourJarret(h);
  const u = normalize(sub(pointe, bas));
  const travers = normalize(cross(sub(haut, bas), u));
  const v = cross(u, travers);
  const versLeHaut = Math.sign(dot(sub(haut, bas), v)) || 1;
  return [
    {
      sur: 'semelle',
      o: sub(bas, scale(travers, profil.b / 2)),
      u,
      v: travers,
      n: scale(v, -versLeHaut),
      contour: rectangleDe(0, length(sub(pointe, bas)), 0, profil.b),
      libre: () => true,
    },
    ...[1, -1].map((k): Paroi => ({
      sur: 'ame',
      o: add(bas, scale(travers, (k * profil.tw) / 2)),
      u,
      v,
      n: scale(travers, k),
      contour: [haut, bas, pointe].map((q) => dansLePlan({ u, v }, bas, q)),
      libre: () => false,
    })),
  ];
}

/* ------------------------------------------------------------------ */
/* Faces d'une barre                                                    */
/* ------------------------------------------------------------------ */

/** Ses deux coupes, à la forme de la section ; celles d'un rond se coiffent, elles ne portent rien d'autre. */
function aboutsDe(m: Member): Paroi[] {
  const section = getProfile(m.profileId);
  if (section.shape === 'CHS' || section.shape === 'ROND') return [];
  const { ay } = memberFrame(m);
  return BOUTS.map((bout): Paroi => {
    const n = coupe(m, bout).normal;
    const u = normalize(sub(ay, scale(n, dot(ay, n))));
    const v = cross(n, u);
    const o = surLaCoupe(m, bout);
    return { sur: 'about', o, u, v, n, contour: sectionVive(section).map((q) => dansLePlan({ u, v }, o, surLaCoupe(m, bout, q))), libre: () => true };
  });
}

/** Chaque côté droit de la section en est une, d'un bout à l'autre de la barre. */
function facesDeBarre(m: Member): Paroi[] {
  const f = memberFrame(m);
  const dir = (q: Pt2): Vec3 => add(scale(f.ay, q.y), scale(f.az, q.z));
  return cotesDuProfil(m.profileId).map((k): Paroi => {
    const l = longueur2(k.a, k.b);
    const milieu = { y: (k.a.y + k.b.y) / 2, z: (k.a.z + k.b.z) / 2 };
    const [s0, s1] = [fibreAbscissa(f, m.start, m.cutStart, milieu), fibreAbscissa(f, m.start, m.cutEnd, milieu)];
    return {
      sur: k.sur,
      o: add(m.start, dir(k.a)),
      u: f.ax,
      v: dir({ y: (k.b.y - k.a.y) / l, z: (k.b.z - k.a.z) / l }),
      n: dir(k.dehors),
      contour: rectangleDe(s0, s1, 0, l),
      libre: (i) => (i === 0 ? k.libreA : i === 2 ? k.libreB : true),
    };
  });
}

interface CoteDeProfil extends CotePlan {
  readonly sur: NatureDeParoi;
  /** Le métal s'arrête-t-il à ce bout du côté ? Dans un angle rentrant, où l'âme rejoint la semelle, rien ne se soude sous une tôle qui déborde. */
  readonly libreA: boolean;
  readonly libreB: boolean;
}

const COTES = new Map<string, readonly CoteDeProfil[]>();

function cotesDuProfil(id: string): readonly CoteDeProfil[] {
  let l = COTES.get(id);
  if (!l) COTES.set(id, (l = tracerLesCotes(getProfile(id))));
  return l;
}

/** Le point le plus haut d'une section, au milieu du côté qui la ferme : sur la semelle d'un I, au bout de l'aile dressée d'une cornière. */
export function dessusDeSection(profileId: string): Pt2 {
  const [haut] = [...cotesDuProfil(profileId)].sort((x, y) => y.a.z + y.b.z - (x.a.z + x.b.z));
  return haut ? { y: (haut.a.y + haut.b.y) / 2, z: (haut.a.z + haut.b.z) / 2 } : { y: 0, z: getProfile(profileId).h / 2 };
}

/** Le tour d'une section, congés ouverts et arêtes vives : une tôle se pousse jusqu'à l'angle. Un rond en garde quarante-huit côtés, à moins d'un millimètre du vrai. */
export function sectionVive(p: Profile): readonly Pt2[] {
  const vif = p.shape === 'BOX' ? { ...p, ro: 0, ri: 0 } : p.shape === 'I' || p.shape === 'U' || p.shape === 'L' ? { ...p, r: 0 } : p;
  return sectionOutline(vif, p.shape === 'CHS' || p.shape === 'ROND' ? 12 : 1).outer;
}

/** Les côtés droits d'une section. Un rond n'en a pas. */
function tracerLesCotes(p: Profile): readonly CoteDeProfil[] {
  if (p.shape === 'CHS' || p.shape === 'ROND') return [];
  const cotes = cotesDe(sectionVive(p));
  return cotes.map((k, i) => {
    const [avant, apres] = [cotes[(i + cotes.length - 1) % cotes.length] as CotePlan, cotes[(i + 1) % cotes.length] as CotePlan];
    // Un angle sort quand le côté voisin repart du côté du métal.
    const sort = (q: Pt2, voisin: Pt2): boolean => (voisin.y - q.y) * k.dehors.y + (voisin.z - q.z) * k.dehors.z < 0;
    const sur = p.shape !== 'I' && p.shape !== 'U' ? 'face' : Math.abs(k.dehors.z) > 0.9 ? 'semelle' : longueur2(k.a, k.b) > p.h / 2 ? 'ame' : 'chant';
    return { ...k, sur, libreA: sort(k.a, avant.a), libreB: sort(k.b, apres.b) };
  });
}
