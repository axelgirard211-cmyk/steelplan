import type { BoltLine } from '../bom/boulonnerie';
import type { Bom } from '../bom/index';
import type { PieceSoudee } from '../build/signatures';
import type { StructuralModel } from '../build/types';
import { decimal } from '../math/nombre';
import { fiches, type EtatDePiece, type Fiche, type Genre } from './fiches';

export type { EtatDePiece, Genre } from './fiches';

/**
 * CE QUI CHANGE D'UN INDICE À L'AUTRE, repère par repère.
 *
 * ⚠ La question de l'atelier n'est pas « qu'est-ce qui a bougé dans le projet »,
 * c'est « QUELLES PIÈCES DÉJÀ FAITES SONT ENCORE BONNES ». Les repères n'y
 * répondent pas : ils se numérotent dans l'ordre d'apparition, si bien qu'un
 * TR1 peut s'appeler TR2 à l'indice suivant sans qu'un trou ait bougé — et qu'un
 * PA1 peut garder son nom avec 50 mm de plus.
 *
 * On compare donc les SIGNATURES, celles-là mêmes qui font le repérage :
 *  — même signature : même pièce, bonne à garder, quel que soit son nom ;
 *  — signature disparue et signature nouvelle, de même nature : pièce modifiée,
 *    et l'on dit en quoi ;
 *  — barre inchangée dont une tôle soudée a changé : bonne à la scie, à reprendre
 *    à la soudure.
 */

export type Statut =
  /** Même pièce, même repère, même nombre. */
  | 'identique'
  /** Même pièce, autre repère : l'étiquette est à refaire, pas la pièce. */
  | 'renommee'
  /** Même pièce, en plus ou en moins. */
  | 'quantite'
  /** Barre bonne, mais ce qu'elle porte de soudé a changé. */
  | 'soudee'
  | 'modifiee'
  | 'nouvelle'
  | 'supprimee';

export interface PieceComparee {
  readonly genre: Genre;
  readonly designation: string;
  readonly statut: Statut;
  readonly avant: EtatDePiece | null;
  readonly apres: EtatDePiece | null;
  /** Ce qui diffère, en clair. */
  readonly differences: readonly string[];
  /** Comment reprendre une pièce déjà faite plutôt que la refaire ; vide si on ne peut pas. */
  readonly reprise: string;
  /** Pièces à lancer en fabrication, et leur masse (kg). */
  readonly aFabriquer: number;
  readonly masseAFabriquer: number;
}

export interface LigneBoulonnerie {
  readonly designation: string;
  readonly avant: number;
  readonly apres: number;
}

export interface ComparaisonPieces {
  readonly pieces: readonly PieceComparee[];
  /** Boulonnerie dont le nombre change : ce qui reste à commander, ou en trop. */
  readonly boulonnerie: readonly LigneBoulonnerie[];
  readonly compte: Readonly<Record<Statut, number>>;
  readonly aFabriquer: number;
  readonly masseAFabriquer: number;
  readonly masseAvant: number;
  readonly masseApres: number;
}

export function comparerPieces(
  avant: { readonly model: StructuralModel; readonly bom: Bom },
  apres: { readonly model: StructuralModel; readonly bom: Bom },
): ComparaisonPieces {
  const fa = fiches(avant.model, avant.bom);
  const fb = fiches(apres.model, apres.bom);
  const pieces: PieceComparee[] = [];

  const restantes = new Map(fa.map((f) => [f.cle, f]));
  const nouvelles: Fiche[] = [];
  for (const b of fb) {
    const a = restantes.get(b.cle);
    if (!a) nouvelles.push(b);
    else {
      restantes.delete(b.cle);
      pieces.push(memePiece(a, b));
    }
  }

  // Les disparues et les nouvelles de même nature : la même pièce, modifiée.
  for (const [a, b] of apparier([...restantes.values()], nouvelles)) {
    if (a && b) pieces.push(pieceModifiee(a, b));
    else if (b) pieces.push(seule(null, b));
    else if (a) pieces.push(seule(a, null));
  }

  pieces.sort((x, y) => ORDRE[x.genre] - ORDRE[y.genre] || triRepere(nomDe(x), nomDe(y)));
  const compte = { identique: 0, renommee: 0, quantite: 0, soudee: 0, modifiee: 0, nouvelle: 0, supprimee: 0 };
  for (const x of pieces) compte[x.statut] += 1;
  return {
    pieces,
    boulonnerie: comparerBoulonnerie(avant.bom.bolts, apres.bom.bolts),
    compte,
    aFabriquer: pieces.reduce((s, x) => s + x.aFabriquer, 0),
    masseAFabriquer: pieces.reduce((s, x) => s + x.masseAFabriquer, 0),
    masseAvant: avant.bom.totals.massSteel,
    masseApres: apres.bom.totals.massSteel,
  };
}

const ORDRE: Readonly<Record<Genre, number>> = { barre: 0, jarret: 1, tole: 2 };
const nomDe = (x: PieceComparee): string => (x.apres ?? x.avant)?.repere ?? '';

/** Tri « à la main » : PO2 avant PO10. */
function triRepere(a: string, b: string): number {
  return a.localeCompare(b, 'fr', { numeric: true });
}

/* ------------------------------------------------------------------ */
/* Même pièce                                                          */
/* ------------------------------------------------------------------ */

function memePiece(a: Fiche, b: Fiche): PieceComparee {
  const enPlus = Math.max(0, b.quantite - a.quantite);
  const soudure = soudureModifiee(a, b);
  const differences: string[] = [];
  if (a.repere !== b.repere) differences.push(`s’appelait ${a.repere}`);
  if (a.quantite !== b.quantite) differences.push(`${a.quantite} → ${b.quantite} pièces`);
  if (soudure) differences.push(...soudure.differences);
  const statut: Statut = soudure
    ? 'soudee'
    : a.quantite !== b.quantite
      ? 'quantite'
      : a.repere !== b.repere
        ? 'renommee'
        : 'identique';
  return {
    genre: b.genre,
    designation: b.designation,
    statut,
    avant: a,
    apres: b,
    differences,
    reprise: soudure ? `${soudure.n} pièce${soudure.n > 1 ? 's' : ''} à reprendre à la soudure, barre inchangée` : '',
    aFabriquer: enPlus,
    masseAFabriquer: enPlus * b.masseUnitaire,
  };
}

/**
 * Les barres sont les mêmes ; portent-elles les mêmes tôles, aux mêmes places ?
 *
 * On compte les assemblages, écrits avec des signatures : ceux que l'état d'arrivée
 * demande et que l'état de départ n'offre pas sont à reprendre.
 */
function soudureModifiee(a: Fiche, b: Fiche): { n: number; differences: string[] } | null {
  let n = 0;
  let exemple: { avant: readonly PieceSoudee[]; apres: readonly PieceSoudee[] } | null = null;
  for (const [cle, v] of b.assemblages) {
    const offerts = a.assemblages.get(cle)?.n ?? 0;
    if (v.n <= offerts) continue;
    n += v.n - offerts;
    // Le représentant de départ : un assemblage que l'arrivée ne demande plus.
    const quitte = [...a.assemblages].find(([k, w]) => w.n > (b.assemblages.get(k)?.n ?? 0));
    if (!exemple && quitte) exemple = { avant: quitte[1].soudees, apres: v.soudees };
  }
  // Seules les pièces qui existaient déjà se reprennent : les autres sont neuves.
  n = Math.min(n, a.quantite);
  if (n === 0 || !exemple) return null;
  return { n, differences: differencesDeSoudure(exemple.avant, exemple.apres) };
}

function differencesDeSoudure(avant: readonly PieceSoudee[], apres: readonly PieceSoudee[]): string[] {
  const reste = apres.map((x) => ({ x, cle: x.signature }));
  const parties: PieceSoudee[] = [];
  for (const x of avant) {
    const i = reste.findIndex((r) => r.cle === x.signature);
    if (i >= 0) reste.splice(i, 1);
    else parties.push(x);
  }
  if (parties.length === 0 && reste.length === 0) return ['pièces soudées déplacées'];
  const noms = (l: readonly PieceSoudee[]): string => [...new Set(l.map((x) => x.mark))].sort(triRepere).join(', ');
  const venues = reste.map((r) => r.x);
  if (parties.length > 0 && venues.length > 0) {
    // Même nom des deux côtés : c'est la tôle elle-même qui a changé.
    return noms(parties) === noms(venues)
      ? [`tôle soudée modifiée : ${noms(venues)}`]
      : [`soudé : ${noms(parties)} → ${noms(venues)}`];
  }
  return parties.length > 0 ? [`n’est plus soudé : ${noms(parties)}`] : [`soudé en plus : ${noms(venues)}`];
}

/* ------------------------------------------------------------------ */
/* Pièce modifiée                                                      */
/* ------------------------------------------------------------------ */

/**
 * Apparie disparues et nouvelles : d'abord le même repère, puis la plus proche de
 * même nature. Ce qui reste seul est vraiment nouveau, ou vraiment supprimé.
 */
function apparier(anciennes: Fiche[], nouvelles: Fiche[]): [Fiche | null, Fiche | null][] {
  const paires: [Fiche | null, Fiche | null][] = [];
  const libres = new Set(anciennes);
  const enAttente: Fiche[] = [];
  for (const b of nouvelles) {
    const a = [...libres].find((x) => x.nature === b.nature && x.repere === b.repere);
    if (a) {
      libres.delete(a);
      paires.push([a, b]);
    } else enAttente.push(b);
  }
  const candidats = enAttente
    .flatMap((b) => [...libres].filter((a) => a.nature === b.nature).map((a) => ({ a, b, d: distance(a, b) })))
    .sort((x, y) => x.d - y.d);
  const faites = new Set<Fiche>();
  for (const { a, b } of candidats) {
    if (!libres.has(a) || faites.has(b)) continue;
    libres.delete(a);
    faites.add(b);
    paires.push([a, b]);
  }
  for (const b of enAttente) if (!faites.has(b)) paires.push([null, b]);
  for (const a of libres) paires.push([a, null]);
  return paires;
}

/** Éloignement de deux pièces de même nature : le profil d'abord, puis les cotes. */
function distance(a: Fiche, b: Fiche): number {
  const cotes = a.grandeurs.reduce((s, g, i) => s + Math.abs(g.valeur - (b.grandeurs[i]?.valeur ?? 0)), 0);
  return (a.profil === b.profil ? 0 : 1e6) + (a.nuance === b.nuance ? 0 : 1e5) + cotes;
}

function pieceModifiee(a: Fiche, b: Fiche): PieceComparee {
  const differences: string[] = [];
  if (a.repere !== b.repere) differences.push(`s’appelait ${a.repere}`);
  if (a.profil !== b.profil) differences.push(`${a.profil} → ${b.profil}`);
  if (a.nuance !== b.nuance) differences.push(`${a.nuance} → ${b.nuance}`);
  let cotes = false;
  for (const [i, g] of b.grandeurs.entries()) {
    const de = a.grandeurs[i]?.valeur ?? 0;
    // Au pas de la signature : 1 mm, ou 0,1°. L'écart se prend sur ce qu'on écrit.
    const ecart = Number(g.valeur.toFixed(g.decimales)) - Number(de.toFixed(g.decimales));
    if (ecart === 0) continue;
    cotes = true;
    differences.push(
      `${g.nom} ${decimal(de, g.decimales)} → ${decimal(g.valeur, g.decimales)} ${g.unite} ` +
        `(${ecart > 0 ? '+' : '−'}${decimal(Math.abs(ecart), g.decimales)})`,
    );
  }
  const trous = comparerTrous(a, b);
  if (trous.texte) differences.push(trous.texte);
  if (!trous.memeContour && !cotes) differences.push(b.genre === 'tole' ? 'contour modifié' : 'coupe ou grugeage modifié');
  if (a.quantite !== b.quantite) differences.push(`${a.quantite} → ${b.quantite} pièces`);

  /*
   * Reprise possible : même pièce brute, et tous les trous déjà percés restent
   * utiles. Tout le reste se refait — on ne rallonge pas une barre.
   */
  const memeBrut = a.profil === b.profil && a.nuance === b.nuance && !cotes && trous.memeContour;
  const reprise =
    memeBrut && trous.enMoins === 0 && trous.enPlus > 0
      ? `percer ${trous.enPlus} trou${trous.enPlus > 1 ? 's' : ''} de plus sur la pièce existante`
      : '';
  const neuves = reprise ? Math.max(0, b.quantite - a.quantite) : b.quantite;
  return {
    genre: b.genre,
    designation: b.designation,
    statut: 'modifiee',
    avant: a,
    apres: b,
    differences: differences.length > 0 ? differences : ['géométrie modifiée'],
    reprise,
    aFabriquer: neuves,
    masseAFabriquer: neuves * b.masseUnitaire,
  };
}

interface EcartDeTrous {
  readonly texte: string;
  readonly enPlus: number;
  readonly enMoins: number;
  readonly memeContour: boolean;
}

/**
 * Trous conservés, ajoutés, disparus — la pièce présentée de la façon qui en
 * conserve le plus. Ajouter un trou peut changer la présentation retenue par la
 * signature : comparer deux signatures ferait croire que tout a bougé.
 */
function comparerTrous(a: Fiche, b: Fiche): EcartDeTrous {
  const depart = a.vues[0] ?? { contour: '', trous: [] };
  const semblables = b.vues.filter((v) => v.contour === depart.contour);
  const memeContour = semblables.length > 0;
  let meilleur: { enPlus: number; enMoins: number } | null = null;
  for (const v of memeContour ? semblables : b.vues) {
    const reste = [...v.trous];
    let enMoins = 0;
    for (const t of depart.trous) {
      const i = reste.indexOf(t);
      if (i >= 0) reste.splice(i, 1);
      else enMoins += 1;
    }
    if (!meilleur || enMoins < meilleur.enMoins) meilleur = { enPlus: reste.length, enMoins };
  }
  const { enPlus, enMoins } = meilleur ?? { enPlus: 0, enMoins: 0 };
  if (enPlus === 0 && enMoins === 0) return { texte: '', enPlus, enMoins, memeContour };
  const [de, vers] = [depart.trous.length, b.vues[0]?.trous.length ?? 0];
  const texte =
    de !== vers
      ? `${de} → ${vers} perçages`
      : `${enPlus} perçage${enPlus > 1 ? 's' : ''} déplacé${enPlus > 1 ? 's' : ''} ou d’un autre diamètre`;
  return { texte, enPlus, enMoins, memeContour };
}

function seule(a: Fiche | null, b: Fiche | null): PieceComparee {
  const f = (b ?? a) as Fiche;
  return {
    genre: f.genre,
    designation: f.designation,
    statut: b ? 'nouvelle' : 'supprimee',
    avant: a,
    apres: b,
    differences: [],
    reprise: '',
    aFabriquer: b ? b.quantite : 0,
    masseAFabriquer: b ? b.quantite * b.masseUnitaire : 0,
  };
}

/* ------------------------------------------------------------------ */
/* Boulonnerie                                                         */
/* ------------------------------------------------------------------ */

function comparerBoulonnerie(avant: readonly BoltLine[], apres: readonly BoltLine[]): LigneBoulonnerie[] {
  const compter = (l: readonly BoltLine[]): Map<string, number> => {
    const m = new Map<string, number>();
    for (const x of l) {
      // La classe n'est pas toujours dans la désignation : une tige d'ancrage 8.8
      // et une 4.6 de même longueur ne se remplacent pas.
      const cle = x.designation.includes(x.cls) ? x.designation : `${x.designation} ${x.cls}`;
      m.set(cle, (m.get(cle) ?? 0) + x.count);
    }
    return m;
  };
  const a = compter(avant);
  const b = compter(apres);
  return [...new Set([...a.keys(), ...b.keys()])]
    .map((designation) => ({ designation, avant: a.get(designation) ?? 0, apres: b.get(designation) ?? 0 }))
    .filter((l) => l.avant !== l.apres)
    .sort((x, y) => triRepere(x.designation, y.designation));
}
