import { getProfile } from '../catalog/index';
import { EN_ATTENTE, type Hole } from '../geometry/holes';
import { memberFrame, sectionPointAt, type Member } from '../geometry/member';
import { sectionOutline, type Pt2 } from '../geometry/section';
import { add, cross, dot, normalize, scale, sub, type Vec3 } from '../math/vec3';
import type { Plate } from './types';

/**
 * IMPLANTATION DE LA BOULONNERIE.
 *
 * ⚠ Une seule source pour TROIS usages : le comptage, le dessin 3D et la liste
 * de boulonnerie. Un boulon traverse plusieurs pièces et apparaît donc une fois
 * par pièce percée ; c'est l'alignement de ces trous qui en fait un seul.
 * Compter d'un côté et dessiner de l'autre garantirait qu'un jour la vue 3D
 * montre six cents boulons quand la nomenclature en commande cinq cent
 * quarante — et personne ne saurait lequel croire.
 */

export type BoltKind = 'boulon' | 'ancrage';

/** Le réglage d'assemblage (`connections`) où se lisent le diamètre et la classe. */
export type ReglageDeBoulon = 'rafterToColumn' | 'ridge' | 'gusset' | 'splice' | 'secondaryBolt' | 'columnBase';

export interface BoltPlacement {
  /** Point d'appui de la TÊTE, sur la face extérieure de la première pièce. */
  readonly at: Vec3;
  /** Axe de la tige, orienté de la tête vers l'écrou. */
  readonly axis: Vec3;
  /** Diamètre de perçage (mm), jeu compris. */
  readonly d: number;
  /** Épaisseur totale serrée (mm) : ce que la tige doit traverser. */
  readonly grip: number;
  readonly kind: BoltKind;
  /** Assemblage desservi, pour la liste de boulonnerie. */
  readonly usage: string;
  readonly reglage: ReglageDeBoulon;
  /** Identifiants des pièces serrées, de la tête à l'écrou. */
  readonly pieces: readonly string[];
}

/** Un trou, vu comme un tronçon de la future tige. */
interface Occurrence {
  readonly centre: Vec3;
  readonly axe: Vec3;
  readonly epaisseur: number;
  readonly piece: string;
  readonly d: number;
  /** Nature de la tôle, ou rôle de la barre. */
  readonly nature: string;
  /** Pièce pour laquelle ce trou de barre a été percé ; `null` dans une tôle. */
  readonly pour: string | null;
}

/**
 * Seul, un trou ne reçoit de tige que sous une platine de pied, où c'est le béton
 * qui le prolonge. Ailleurs, il n'a rien à serrer.
 */
const tigeSeule = (o: Occurrence): boolean => o.nature === 'platine-pied';

type Emploi = Pick<BoltPlacement, 'usage' | 'reglage'>;

const EMPLOIS: Readonly<Record<string, Emploi>> = {
  'platine-about': { usage: 'platines d’about au faîtage', reglage: 'ridge' },
  'platine-pied': { usage: 'platines de pied', reglage: 'columnBase' },
  gousset: { usage: 'goussets de treillis', reglage: 'gusset' },
  eclisse: { usage: 'éclisses de continuité', reglage: 'splice' },
  'gousset-cv': { usage: 'contreventements', reglage: 'gusset' },
  'plat-tube': { usage: 'contreventements', reglage: 'gusset' },
  'gousset-tete': { usage: 'têtes de potelets', reglage: 'gusset' },
  'attache-lisse': { usage: 'chevêtres d’ouverture', reglage: 'secondaryBolt' },
};

/**
 * Ce qu'assemble cette tige, et le réglage qui l'a percée.
 *
 * ⚠ Se lit sur les pièces traversées, jamais sur le diamètre : la classe s'y
 * devinait, et un faîtage calculé en M20 10.9 se commandait en 8.8 dès que le
 * genou, au même diamètre, l'était.
 */
function emploiDe(g: readonly Occurrence[]): Emploi {
  const tole = g.find((o) => o.nature in EMPLOIS && o.nature !== 'platine-pied') ?? g.find((o) => o.nature in EMPLOIS);
  if (!tole) return emploiEntreBarres(g);
  if (tole.nature === 'platine-about') {
    if (g.some((o) => o.nature === 'poteau')) return { usage: 'platines d’about sur poteaux', reglage: 'rafterToColumn' };
    if (g.some((o) => o.nature === 'membrure-inf')) return { usage: 'appuis de fermes', reglage: 'gusset' };
  }
  return EMPLOIS[tole.nature] as Emploi;
}

/**
 * Tous les boulons du modèle, chacun une seule fois.
 *
 * ⚠⚠ Un boulon, c'est un ensemble de trous COAXIAUX traversant des pièces
 * EMPILÉES — et rien d'autre. Les règles par cas qu'on lisait ici (« trou de
 * barre appairé à une tôle ⇒ un boulon », « deux tôles face à face ⇒ un seul
 * jeu », « tôle non réclamée ⇒ tige d'ancrage ») ignoraient chacune un montage :
 * les deux cornières d'une barre double et leur gousset donnaient deux boulons
 * pour une tige, et l'éclisse de la seconde face d'âme, que nul trou ne citait,
 * était comptée… en tiges d'ancrage. Le regroupement géométrique n'a pas de cas
 * particulier, il n'en oublie donc aucun.
 *
 * C'est aussi l'UNIQUE source de la liste de boulonnerie et de la vue 3D : une
 * troisième écriture des mêmes règles vivait dans la nomenclature, et c'est
 * elle qui commandait des M12×230.
 */
export function listerBoulons(
  members: readonly Member[],
  plates: readonly Plate[],
): readonly BoltPlacement[] {
  // La même liste sert au métré, à la 3D, à l'IFC et à chaque planche de détail.
  return apparier(members, plates).boulons;
}

/** Un trou auquel rien ne fait face : il ne reçoit pas de boulon. */
export interface TrouSeul {
  readonly piece: string;
  readonly centre: Vec3;
  /** Pièce pour laquelle il a été percé dans une barre ; `null` dans une tôle. */
  readonly pour: string | null;
}

export const trousSeuls = (members: readonly Member[], plates: readonly Plate[]): readonly TrouSeul[] => apparier(members, plates).seuls;

interface Appariement {
  readonly plates: readonly Plate[];
  readonly boulons: readonly BoltPlacement[];
  readonly seuls: readonly TrouSeul[];
}

const LISTES = new WeakMap<readonly Member[], Appariement>();

function apparier(members: readonly Member[], plates: readonly Plate[]): Appariement {
  const connue = LISTES.get(members);
  if (connue?.plates === plates) return connue;
  const groupes = regrouperCoaxiaux(occurrencesDe(members, plates));
  const neuve: Appariement = {
    plates,
    boulons: groupes.filter((g) => g.length > 1 || tigeSeule(g[0] as Occurrence)).map(placer),
    seuls: groupes.flatMap((g) => (g.length === 1 && !tigeSeule(g[0] as Occurrence) ? g : [])),
  };
  LISTES.set(members, neuve);
  return neuve;
}

function occurrencesDe(members: readonly Member[], plates: readonly Plate[]): Occurrence[] {
  const occurrences: Occurrence[] = [];
  const liernes = new Set(members.filter((m) => m.role === 'lierne').map((m) => m.id));
  for (const m of members) {
    if (m.holes.length === 0) continue;
    const f = memberFrame(m);
    const profil = getProfile(m.profileId);
    for (const h of m.holes) {
      // Un trou en attente est percé, mais aucun boulon ne le traverse ; un
      // passage de lierne non plus : la lierne s'y bloque par ses écrous.
      if (h.from === EN_ATTENTE || liernes.has(h.from)) continue;
      occurrences.push({
        centre: sectionPointAt(f, m.start, h.s, milieuDeParoi(profil, h)),
        axe: h.through === 'y' ? f.ay : f.az,
        epaisseur: epaisseurParoi(profil, h),
        piece: m.id,
        d: h.d,
        nature: m.role,
        pour: h.from,
      });
    }
  }
  for (const pl of plates) {
    const { u, w, n } = repereTole(pl);
    for (const h of pl.holes) {
      occurrences.push({
        centre: add(pl.origin, add(scale(u, h.at.y), scale(w, h.at.z))),
        axe: n,
        epaisseur: pl.thickness,
        piece: pl.id,
        d: h.d,
        nature: pl.kind,
        pour: null,
      });
    }
  }
  return occurrences;
}

/**
 * Diamètre NOMINAL d'un boulon posé, retrouvé depuis son perçage : le jeu
 * normalisé (1, 2 ou 3 mm), plus la marge des trous d'ancrage.
 */
export function diametreNominal(b: Pick<BoltPlacement, 'd' | 'kind'>): number {
  const d0 = b.kind === 'ancrage' ? b.d - 4 : b.d;
  return d0 <= 15 ? d0 - 1 : d0 <= 26 ? d0 - 2 : d0 - 3;
}

/** Perçage d'une barre, situé dans l'espace : pour le montrer en 3D. */
export interface PercageDeBarre {
  /** Barre percée. */
  readonly piece: string;
  /** Milieu du trou, à mi-épaisseur de la paroi. */
  readonly centre: Vec3;
  readonly axe: Vec3;
  readonly d: number;
  readonly epaisseur: number;
}

/**
 * Tous les trous percés dans les barres, boulonnés ou non. Une barre est
 * extrudée pleine : sans eux, un trou en attente ou un passage de lierne ne se
 * verrait nulle part.
 */
export function percagesDesBarres(members: readonly Member[]): PercageDeBarre[] {
  const out: PercageDeBarre[] = [];
  for (const m of members) {
    if (m.holes.length === 0) continue;
    const f = memberFrame(m);
    const profil = getProfile(m.profileId);
    for (const h of m.holes) {
      out.push({
        piece: m.id,
        centre: sectionPointAt(f, m.start, h.s, milieuDeParoi(profil, h)),
        axe: h.through === 'y' ? f.ay : f.az,
        d: h.d,
        epaisseur: epaisseurParoi(profil, h),
      });
    }
  }
  return out;
}

/** Nombre de boulons du modèle : la liste, comptée. */
export function compterBoulons(
  members: readonly Member[],
  plates: readonly Plate[],
): number {
  return listerBoulons(members, plates).length;
}

/** Tolérance d'alignement de deux trous sur une même tige (mm). */
const TOL_LATERALE = 1.5;
/** Vide qu'une cale comble entre deux pièces percées l'une pour l'autre (mm). */
const CALAGE_MAXI = 120;

/** `b` est-il sur la droite de perçage de `a` ? Sa distance le long de cette droite, ou `null`. */
function surLaMemeTige(a: Occurrence, b: Occurrence): number | null {
  if (b.piece === a.piece || b.d !== a.d || Math.abs(dot(a.axe, b.axe)) < 0.999) return null;
  const ab = sub(b.centre, a.centre);
  const axial = dot(ab, a.axe);
  const lat = sub(ab, scale(a.axe, axial));
  return Math.hypot(lat.x, lat.y, lat.z) > TOL_LATERALE ? null : Math.abs(axial);
}

/**
 * Union des trous coaxiaux et contigus. Deux trous appartiennent à la même tige
 * s'ils sont sur la même droite (à 1,5 mm près) et séparés de moins que leurs
 * deux parois réunies — le centre d'un trou est coté tantôt à mi-épaisseur,
 * tantôt sur une face, d'où cette marge d'une épaisseur entière.
 *
 * Les centres sont rangés dans une grille de 60 mm : seules les cases voisines
 * sont comparées, et la régénération du modèle reste instantanée.
 */
function regrouperCoaxiaux(occ: readonly Occurrence[]): Occurrence[][] {
  const parent = occ.map((_, i) => i);
  const racine = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i] as number] as number;
      i = parent[i] as number;
    }
    return i;
  };
  const PAS = 60;
  const cellule = (q: Vec3): [number, number, number] => [
    Math.floor(q.x / PAS),
    Math.floor(q.y / PAS),
    Math.floor(q.z / PAS),
  ];
  /*
   * Clé NUMÉRIQUE de case : une clé texte fabriquée vingt-sept fois par trou
   * faisait de ce regroupement le premier poste de la génération du modèle.
   * Décalage de 2^10 cases (61 km) : aucun bâtiment n'en sort.
   */
  const D = 1024;
  const cle = (x: number, y: number, z: number): number => ((x + D) * 2 * D + (y + D)) * 2 * D + (z + D);
  const grille = new Map<number, number[]>();
  occ.forEach((o, i) => {
    const [x, y, z] = cellule(o.centre);
    const k = cle(x, y, z);
    const l = grille.get(k);
    if (l) l.push(i);
    else grille.set(k, [i]);
  });

  occ.forEach((a, i) => {
    const [cx, cy, cz] = cellule(a.centre);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          for (const j of grille.get(cle(cx + dx, cy + dy, cz + dz)) ?? []) {
            if (j <= i) continue;
            const b = occ[j] as Occurrence;
            const ecart = surLaMemeTige(a, b);
            if (ecart === null || ecart > a.epaisseur + b.epaisseur + 1) continue;
            parent[racine(j)] = racine(i);
          }
        }
      }
    }
  });

  /*
   * ⚠ Percées l'une POUR l'autre, deux barres peuvent ne pas se toucher : au
   * pignon, la lisse file sur le poteau d'angle et passe à trente millimètres du
   * potelet, moins large. Une cale comble le vide, et UN boulon les serre. Chaque
   * trou recevait le sien : soixante-douze boulons commandés pour trente-six.
   */
  const taille = new Map<number, number>();
  occ.forEach((_, i) => taille.set(racine(i), (taille.get(racine(i)) ?? 0) + 1));
  const seuls = occ.flatMap((o, i) => (o.pour !== null && taille.get(racine(i)) === 1 ? [i] : []));
  const parPiece = new Map<string, number[]>();
  for (const i of seuls) {
    const { piece } = occ[i] as Occurrence;
    parPiece.set(piece, [...(parPiece.get(piece) ?? []), i]);
  }
  for (const i of seuls) {
    const a = occ[i] as Occurrence;
    for (const j of parPiece.get(a.pour as string) ?? []) {
      const b = occ[j] as Occurrence;
      const ecart = b.pour === a.piece ? surLaMemeTige(a, b) : null;
      if (ecart !== null && ecart <= a.epaisseur + b.epaisseur + CALAGE_MAXI) parent[racine(j)] = racine(i);
    }
  }

  const groupes = new Map<number, Occurrence[]>();
  occ.forEach((o, i) => {
    const r = racine(i);
    const l = groupes.get(r);
    if (l) l.push(o);
    else groupes.set(r, [o]);
  });
  return [...groupes.values()];
}

/**
 * Pose de la tige : sens, tête et serrage.
 *
 * ⚠ La tête s'appuie sur la face extérieure de la pièce la PLUS EXTERNE de
 * l'empilage. Sur un axe vertical elle est en HAUT : sous une platine de pied,
 * l'écrou se retrouvait noyé dans le béton — invisible et faux.
 */
function placer(g: readonly Occurrence[]): BoltPlacement {
  const a0 = (g[0] as Occurrence).axe;
  // Orientation de référence : vers le haut, sinon vers les y puis les x positifs.
  const versHaut =
    Math.abs(a0.z) > 0.5 ? Math.sign(a0.z) : Math.abs(a0.y) > 0.5 ? Math.sign(a0.y) : Math.sign(a0.x) || 1;
  const ref = scale(a0, versHaut);
  const tries = [...g].sort((x, y) => dot(y.centre, ref) - dot(x.centre, ref));
  const tete = tries[0] as Occurrence;
  const metal = g.reduce((s, o) => s + o.epaisseur, 0);
  // De la première face à la dernière, cale comprise ; au contact, c'est l'épaisseur de métal.
  const [haut, bas] = [tete, tries.at(-1) as Occurrence];
  const portee = dot(sub(haut.centre, bas.centre), ref) + (haut.epaisseur + bas.epaisseur) / 2;
  const grip = portee > metal + 1.5 ? portee : metal;
  const seule = g.length === 1 ? (g[0] as Occurrence) : null;
  return {
    at: add(tete.centre, scale(ref, tete.epaisseur / 2)),
    axis: scale(ref, -1),
    d: tete.d,
    grip,
    // Un trou de platine de pied que rien ne prolonge : c'est le béton qui le
    // prolonge, et c'est une tige d'ancrage.
    kind: seule?.nature === 'platine-pied' ? 'ancrage' : 'boulon',
    ...emploiDe(g),
    pieces: tries.map((o) => o.piece),
  };
}

function emploiEntreBarres(g: readonly Occurrence[]): Emploi {
  const roles = new Set(g.map((o) => o.nature));
  const reglage = 'secondaryBolt';
  if (roles.has('panne')) return { usage: 'attaches de pannes', reglage };
  if (roles.has('lisse')) return { usage: 'attaches de lisses', reglage };
  if (roles.has('contreventement')) return { usage: 'contreventements', reglage: 'gusset' };
  return { usage: 'assemblages barre à barre', reglage };
}

function repereTole(pl: Plate): { u: Vec3; w: Vec3; n: Vec3 } {
  const u = normalize(pl.u);
  const w = normalize(sub(pl.v, scale(u, dot(pl.v, u))));
  return { u, w, n: normalize(cross(u, w)) };
}

/**
 * Point du trou ramené à MI-ÉPAISSEUR de la paroi qu'il traverse.
 *
 * ⚠ Un trou de barre est coté tantôt sur la face de contact, tantôt au milieu
 * de la paroi. La tête, posée à une demi-épaisseur du centre, se dessinait alors
 * à moitié noyée dans la semelle du poteau — « le boulon n'est pas dans son
 * trou ». La section dit où est le métal : on prend, sur la droite de perçage,
 * le tronçon de matière le plus proche du point coté, et son milieu.
 */
function milieuDeParoi(profil: ReturnType<typeof getProfile>, h: Pick<Hole, 'at' | 'through'>): Pt2 {
  const sec = sectionOutline(profil, 4);
  // Perçage selon z : droite y = cte, on cherche des z ; selon y, l'inverse.
  const fixe = h.through === 'z' ? h.at.y : h.at.z;
  const vise = h.through === 'z' ? h.at.z : h.at.y;
  const coupes: number[] = [];
  for (const poly of [sec.outer, ...sec.holes]) {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i] as Pt2;
      const b = poly[(i + 1) % poly.length] as Pt2;
      const [fa, fb, la, lb] = h.through === 'z' ? [a.y, b.y, a.z, b.z] : [a.z, b.z, a.y, b.y];
      if (fa > fixe === fb > fixe) continue;
      coupes.push(la + ((lb - la) * (fixe - fa)) / (fb - fa));
    }
  }
  coupes.sort((x, y) => x - y);
  let meilleur: number | null = null;
  let ecart = Infinity;
  for (let i = 0; i + 1 < coupes.length; i += 2) {
    const lo = coupes[i] as number;
    const hi = coupes[i + 1] as number;
    const e = vise < lo ? lo - vise : vise > hi ? vise - hi : 0;
    if (e < ecart) {
      ecart = e;
      meilleur = (lo + hi) / 2;
    }
  }
  if (meilleur === null) return h.at;
  return h.through === 'z' ? { y: h.at.y, z: meilleur } : { y: meilleur, z: h.at.z };
}

/**
 * Épaisseur de la paroi traversée par un perçage. Le sens de perçage le dit :
 * selon z on traverse une semelle, selon y une âme ou une aile.
 *
 * ⚠⚠ LA SEULE fonction qui réponde à cette question, construction ET
 * nomenclature. Elle était écrite deux fois : ici et dans la liste de
 * boulonnerie. La correction des profils formés à froid n'avait été portée qu'à
 * un endroit, et la nomenclature commandait trois cents boulons M12×230 —
 * 208 mm de serrage pour une tôle de 2 mm sur une cornière de 8.
 */
export function epaisseurParoi(
  profil: ReturnType<typeof getProfile>,
  h: Pick<Hole, 'through'>,
): number {
  if (profil.shape === 'I' || profil.shape === 'U') {
    return h.through === 'z' ? profil.tf : profil.tw;
  }
  if (profil.shape === 'L' || profil.shape === 'BOX' || profil.shape === 'CHS') return profil.t;
  if (profil.shape === 'RECT') return profil.t;
  /*
   * ⚠ Un profil FORMÉ À FROID est plié dans une tôle d'épaisseur unique : quel
   * que soit le sens de perçage, on traverse `t`. Sans ce cas, ces profils
   * tombaient sur le repli ci-dessous et annonçaient une paroi de 200 mm là où
   * la tôle en fait 2 — de quoi commander des boulons dix fois trop longs.
   */
  if (profil.shape === 'Z' || profil.shape === 'C') return profil.t;
  // Barre ronde pleine : on la traverse de part en part, sur son diamètre.
  return profil.h;
}
