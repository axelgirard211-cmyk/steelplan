import { getProfile } from '../catalog/index';
import { holeSignature } from '../geometry/holes';
import { notchSignature } from '../geometry/notches';
import { cutAngleDeg, cutLengths, memberFrame, type Member, type MemberRole } from '../geometry/member';
import { auMillimetre } from '../math/nombre';
import { dot, scale, add, sub, type Vec3 } from '../math/vec3';
import { longueurSemelleJarret } from './jarret';
import type { Haunch, Plate } from './types';

/**
 * Repérage automatique.
 *
 * Deux pièces portent le même repère si et seulement si elles sont
 * INTERCHANGEABLES en atelier : même profil, même nuance, même longueur de
 * débit et mêmes angles de coupe. Le nombre de repères distincts est donc
 * exactement le nombre de pièces différentes à fabriquer — c'est la donnée qui
 * pilote la liste de débit.
 */
const PREFIXES: Readonly<Record<MemberRole, string>> = {
  poteau: 'PO',
  traverse: 'TR',
  console: 'CO',
  jarret: 'JA',
  panne: 'PA',
  lisse: 'LI',
  potelet: 'PT',
  chevetre: 'CH',
  'membrure-sup': 'MS',
  'membrure-inf': 'MI',
  montant: 'MO',
  diagonale: 'DI',
  contreventement: 'CV',
  lierne: 'LN',
  attache: 'AT',
  equerre: 'EQ',
  libre: 'LB',
};

/**
 * Section doublement symétrique : la pièce se retourne d'un demi-tour autour de
 * son axe sans changer de nature.
 */
export function estDoublementSymetrique(profileId: string): boolean {
  const forme = getProfile(profileId).shape;
  return forme === 'I' || forme === 'CHS' || forme === 'BOX' || forme === 'RECT' || forme === 'ROND';
}

/**
 * SIGNATURES — ce qui fait qu'une pièce est la même qu'une autre.
 *
 * Exportées parce que la question se pose aussi d'un INDICE à l'autre : le repère
 * TR1 de l'indice A peut s'appeler TR2 à l'indice B sans qu'un trou ait bougé.
 * Seule la signature dit si la pièce déjà débitée est encore bonne.
 *
 * Tolérance de regroupement : 1 mm sur les longueurs, 0,1° sur les angles.
 */
export function signatureDeBarre(m: Member): string {
  const l = cutLengths(m);
  // La mise en miroir ne compte que sur une section dissymétrique : deux
  // cornières dos à dos sont deux pièces différentes, deux IPE non.
  const forme = getProfile(m.profileId).shape;
  const miroir = (forme === 'L' || forme === 'U') && m.mirrored ? 'M' : '';
  return [
    m.role,
    m.profileId + miroir,
    m.grade,
    auMillimetre(l.max),
    auMillimetre(l.min),
    cutAngleDeg(m, 'start').toFixed(1),
    cutAngleDeg(m, 'end').toFixed(1),
    // Deux pièces percées différemment ne sont pas interchangeables, même si
    // elles sortent de la même barre à la même longueur.
    holeSignature(m.holes, { demiTourAutourDeLAxe: estDoublementSymetrique(m.profileId) }),
    // Deux pièces grugées différemment ne sont pas non plus interchangeables.
    notchSignature(m.notches),
    // Ni deux tubes fendus différemment.
    (m.fentes ?? []).map((f) => `${f.about}:${auMillimetre(f.longueur)}x${f.largeur}`).join(','),
  ].join('|');
}

/**
 * Attribue les repères. Les pièces sont numérotées dans leur ordre
 * d'apparition, ce qui rend le repérage stable : ajouter une travée ne
 * renumérote pas les pièces existantes.
 */
export function assignMarks(members: readonly Member[]): Member[] {
  const parSignature = new Map<string, string>();
  const compteurs = new Map<string, number>();

  return members.map((m) => {
    const sig = signatureDeBarre(m);
    let mark = parSignature.get(sig);
    if (!mark) {
      const prefixe = PREFIXES[m.role];
      const n = (compteurs.get(prefixe) ?? 0) + 1;
      compteurs.set(prefixe, n);
      mark = `${prefixe}${n}`;
      parSignature.set(sig, mark);
    }
    return { ...m, mark };
  });
}

/**
 * Même principe pour les jarrets, regroupés sur profil, longueur, hauteur — et
 * semelle.
 *
 * ⚠ Leur racine est d'aplomb, leur dos suit la traverse : sous une toiture à une
 * seule pente, le jarret du poteau bas s'ouvre et celui du poteau haut se ferme.
 * Même longueur, même hauteur, et pourtant deux pièces : ils portaient un seul
 * repère, donc un seul plan de découpe, faux pour l'un des deux.
 */
export function signatureDeJarret(h: Haunch): string {
  const l = auMillimetre(Math.hypot(h.tip.x - h.root.x, h.tip.y - h.root.y, h.tip.z - h.root.z));
  return `${h.profileId}|${h.grade}|${l}|${auMillimetre(h.rootDepth)}|${auMillimetre(longueurSemelleJarret(h))}`;
}

export function assignHaunchMarks(haunches: readonly Haunch[]): Haunch[] {
  const parSignature = new Map<string, string>();
  let n = 0;
  return haunches.map((h) => {
    const sig = signatureDeJarret(h);
    let mark = parSignature.get(sig);
    if (!mark) {
      n += 1;
      mark = `JA${n}`;
      parSignature.set(sig, mark);
    }
    return { ...h, mark };
  });
}

/**
 * Repérage des tôles. Deux tôles sont la même pièce si elles ont mêmes
 * dimensions, même épaisseur, même nuance ET même perçage — À RETOURNEMENT PRÈS.
 *
 * ⚠ Une tôle plane se retourne : le gousset du pied gauche d'une croix est celui
 * du pied droit, posé l'autre face en avant. Comparés dans leur repère de pose,
 * ils prenaient deux repères, deux fichiers de découpe et deux lignes de
 * commande pour une seule pièce. La signature est donc prise dans la plus petite
 * des huit présentations de la tôle — retournée, tournée d'un quart de tour.
 */
export function signatureDeTole(pl: Plate): string {
  /*
   * Un détail répété donne des tôles aux cotes EXACTEMENT égales : deux cents
   * tôles pour une quinzaine de contours. Les huit présentations ne s'écrivent
   * qu'au premier de chaque sorte.
   */
  let cotes = `${pl.kind}|${pl.grade}|${pl.thickness}`;
  for (const q of pl.outline) cotes += `|${q.y},${q.z}`;
  for (const h of pl.holes) cotes += `|${h.at.y},${h.at.z},${h.d},${h.oblong ? `${h.oblong.longueur}${h.oblong.sens}` : ''}`;
  let signature = SIGNATURES_DE_TOLE.get(cotes);
  if (signature === undefined) {
    const forme = presentationsDeTole(pl).map((v) => `${v.contour}|${v.trous.join(';')}`).sort()[0] as string;
    signature = `${pl.kind}|${pl.grade}|${pl.thickness}|${forme}`;
    if (SIGNATURES_DE_TOLE.size > 2000) SIGNATURES_DE_TOLE.clear();
    SIGNATURES_DE_TOLE.set(cotes, signature);
  }
  return signature;
}

const SIGNATURES_DE_TOLE = new Map<string, string>();

export function assignPlateMarks(plates: readonly Plate[]): Plate[] {
  const prefixes: Record<Plate['kind'], string> = {
    'platine-about': 'PL',
    'platine-pied': 'PP',
    gousset: 'GO',
    eclisse: 'EC',
    'gousset-cv': 'GC',
    'plat-tube': 'PC',
    'gousset-tete': 'GT',
    'attache-lisse': 'AL',
    raidisseur: 'RD',
    libre: 'TO',
  };
  const parSignature = new Map<string, string>();
  const compteurs = new Map<string, number>();

  return plates.map((pl) => {
    const sig = signatureDeTole(pl);
    let mark = parSignature.get(sig);
    if (!mark) {
      const prefixe = prefixes[pl.kind];
      const n = (compteurs.get(prefixe) ?? 0) + 1;
      compteurs.set(prefixe, n);
      mark = `${prefixe}${n}`;
      parSignature.set(sig, mark);
    }
    return { ...pl, mark };
  });
}

/** Une façon de poser la tôle sur la table : son contour et ses trous, écrits. */
export interface PresentationDeTole {
  readonly contour: string;
  readonly trous: readonly string[];
}

/** Les huit présentations d'une tôle : retournée, et tournée d'un quart de tour. */
export function presentationsDeTole(pl: Plate): PresentationDeTole[] {
  const vues: ((y: number, z: number) => [number, number])[] = [
    (y, z) => [y, z],
    (y, z) => [-y, z],
    (y, z) => [y, -z],
    (y, z) => [-y, -z],
    (y, z) => [z, y],
    (y, z) => [-z, y],
    (y, z) => [z, -y],
    (y, z) => [-z, -y],
  ];
  return vues.map((t) => {
    const c = pl.outline.map((q) => t(q.y, q.z));
    const y0 = Math.min(...c.map((q) => q[0]));
    const z0 = Math.min(...c.map((q) => q[1]));
    const cle = (y: number, z: number): string => `${auMillimetre(y - y0)},${auMillimetre(z - z0)}`;
    // Un oblong tourne avec la tôle : un quart de tour change son axe.
    const tourne = t(1, 0)[0] === 0;
    const trous = pl.holes.map((h) => {
      const [y, z] = t(h.at.y, h.at.z);
      const o = h.oblong ? `,${auMillimetre(h.oblong.longueur)}${(h.oblong.sens === 'y') !== tourne ? 'y' : 'z'}` : '';
      return `${cle(y, z)},${h.d}${o}`;
    });
    return { contour: c.map(([y, z]) => cle(y, z)).sort().join(';'), trous: trous.sort() };
  });
}

/**
 * REPÈRES D'ASSEMBLAGE — ce qui est peint sur la pièce finie.
 *
 * Le repère de débit dit « même barre » ; il ne dit pas « même pièce livrée ».
 * Deux traverses débitées à l'identique peuvent recevoir des échantignolles
 * différentes — celles des pignons ne portent qu'une panne — et ne sont alors
 * plus interchangeables au montage. L'élément de fabrication, qui prenait la
 * première barre du repère pour représenter toutes les autres, décrivait
 * pourtant leurs tôles et leurs pièces soudées comme si elles l'étaient.
 *
 * Signature : le repère de débit, plus chaque tôle, jarret et pièce soudés,
 * avec sa position dans le repère de la barre. Si toutes les barres d'un repère
 * de débit ont la même, le repère d'assemblage EST le repère de débit — c'est le
 * cas courant, et il ne change rien aux plans. Sinon, chaque variante reçoit une
 * lettre : TR1A, TR1B.
 */
export function assignAssemblyMarks(
  members: readonly Member[],
  plates: readonly Plate[],
  haunches: readonly Haunch[],
): Member[] {
  const signatures = new Map<string, string>();
  const soudees = piecesSoudees(members, plates, haunches);
  for (const m of members) {
    if (m.porteur !== null) continue;
    signatures.set(m.id, `${m.mark}|${ecrireAssemblage(m, soudees.get(m.id) ?? [], (x) => x.mark)}`);
  }

  /*
   * Variantes de chaque repère de débit, de la plus FRÉQUENTE à la plus rare :
   * la pièce courante prend la lettre A, les pièces singulières — un poteau
   * d'angle et ses équerres — les suivantes. À fréquence égale, l'ordre
   * d'apparition, qui rend le repérage stable.
   */
  const compte = new Map<string, number>();
  const ordre = new Map<string, number>();
  for (const m of members) {
    const sig = signatures.get(m.id);
    if (sig === undefined) continue;
    compte.set(sig, (compte.get(sig) ?? 0) + 1);
    if (!ordre.has(sig)) ordre.set(sig, ordre.size);
  }
  const variantes = new Map<string, string[]>();
  for (const m of members) {
    const sig = signatures.get(m.id);
    if (sig === undefined) continue;
    const l = variantes.get(m.mark) ?? [];
    if (!l.includes(sig)) l.push(sig);
    variantes.set(m.mark, l);
  }
  for (const l of variantes.values()) {
    l.sort((a, b) => (compte.get(b) ?? 0) - (compte.get(a) ?? 0) || (ordre.get(a) ?? 0) - (ordre.get(b) ?? 0));
  }
  const repere = (m: Member): string => {
    const l = variantes.get(m.mark) ?? [];
    if (l.length <= 1) return m.mark;
    return `${m.mark}${lettre(l.indexOf(signatures.get(m.id) ?? ''))}`;
  };

  const principales = new Map(members.filter((m) => m.porteur === null).map((m) => [m.id, repere(m)]));
  return members.map((m) => ({
    ...m,
    // Une pièce soudée porte le repère de son porteur : elle part avec lui.
    assemblage: m.porteur === null ? (principales.get(m.id) ?? m.mark) : (principales.get(m.porteur) ?? m.mark),
  }));
}

/** A, B… Z, puis AA, AB : retouchées à la main, les variantes d'un repère peuvent dépasser vingt-six. */
function lettre(n: number): string {
  return n < 26 ? String.fromCharCode(65 + n) : lettre(Math.floor(n / 26) - 1) + lettre(n % 26);
}

/** Une pièce soudée sur une barre, et sa position dans le repère de cette barre. */
export interface PieceSoudee {
  readonly mark: string;
  /** Signature de la pièce : la même d'un état du projet à l'autre. */
  readonly signature: string;
  readonly at: readonly [number, number, number];
}

/** Tôles, jarrets et pièces soudés sur chaque barre porteuse. */
export function piecesSoudees(
  members: readonly Member[],
  plates: readonly Plate[],
  haunches: readonly Haunch[],
): Map<string, PieceSoudee[]> {
  const porteuses = new Map(members.filter((m) => m.porteur === null).map((m) => [m.id, { m, f: memberFrame(m) }]));
  const out = new Map<string, PieceSoudee[]>();
  const poser = (porteur: string | null | undefined, mark: string, signature: () => string, q: Vec3): void => {
    const b = porteur ? porteuses.get(porteur) : undefined;
    if (!b) return;
    const d = sub(q, b.m.start);
    const at = [dot(d, b.f.ax), dot(d, b.f.ay), dot(d, b.f.az)].map(auMillimetre) as [number, number, number];
    const l = out.get(b.m.id);
    const piece = { mark, get signature() { return signature(); }, at };
    if (l) l.push(piece);
    else out.set(b.m.id, [piece]);
  };
  for (const pl of plates) poser(pl.porteur, pl.mark, () => signatureDeTole(pl), pl.origin);
  for (const h of haunches) poser(h.porteur, h.mark, () => signatureDeJarret(h), h.root);
  for (const x of members) poser(x.porteur, x.mark, () => signatureDeBarre(x), scale(add(x.start, x.end), 0.5));
  return out;
}

/**
 * Écriture d'un assemblage : ses pièces soudées et leur place, dans l'ordre.
 *
 * Un profil doublement symétrique se retourne d'un demi-tour autour de son axe
 * sans changer de nature : (y, z) et (−y, −z) décrivent alors la même pièce. On
 * retient la plus petite des deux écritures.
 */
export function ecrireAssemblage(
  m: Member,
  pieces: readonly PieceSoudee[],
  cle: (x: PieceSoudee) => string,
): string {
  const ecrire = (sens: 1 | -1): string =>
    pieces
      .map((x) => `${cle(x)}@${x.at[0]},${sens * x.at[1]},${sens * x.at[2]}`)
      .sort()
      .join(';');
  const a = ecrire(1);
  const b = estDoublementSymetrique(m.profileId) ? ecrire(-1) : a;
  return a < b ? a : b;
}

/** Regroupe les barres par repère, dans l'ordre d'apparition des repères. */
export function groupByMark(members: readonly Member[]): Map<string, Member[]> {
  const m = new Map<string, Member[]>();
  for (const b of members) {
    const l = m.get(b.mark);
    if (l) l.push(b);
    else m.set(b.mark, [b]);
  }
  return m;
}
