import type { Plate } from '../../build/types';
import { contourDeTrou, designationDeTrou } from '../../geometry/holes';
import type { Pt2 } from '../../geometry/section';
import { ECART_LISIBLE } from '../barre/axial';
import { cotesCumulees, type Largeur } from '../barre/cotes';
import { inscrire } from '../barre/suites';
import { chaineDeCotes, coteLineaire, coteRepetee } from '../dimension';
import { etaler } from '../encombrement';
import { emprise } from '../geometrie2d';
import { largeurTexte } from '../metriques';
import { ECHELLES, libelleEchelle } from '../scale';
import { DrawScene, pt, type Bbox, type Pt } from '../scene';
import { marquerAxe } from './debit';

/**
 * LA TÔLE À PLAT — le plan de découpe d'une platine.
 *
 * ⚠ C'est le seul document qui rende une tôle fabricable. La nomenclature donne
 * ses dimensions hors-tout et le NOMBRE de ses perçages, jamais leur position :
 * on ne découpe pas une platine avec « 4 trous Ø22 ». Cette vue porte les trous,
 * cotés en haut et à gauche, et le contour : chaque sommet du côté dont il est le
 * plus proche. Un gousset aux coins abattus ne donnait que sa largeur et sa
 * hauteur ; on ne pouvait pas le tracer.
 */

/** Hauteur des cotes et de la légende (mm). */
const TEXTE = 2.2;
/** De la tôle à sa première ligne de cote, puis d'une ligne à la suivante (mm). */
const DECAL = 7;
/** Jeu entre la tôle et ses lignes d'attache (mm). */
const JEU = 1.5;
/** Ce que les cotes d'un bord laissent aux files de nombres de l'autre : les flancs sur la largeur, la tête et le pied sur la hauteur (mm). */
const RESERVE = { largeur: 50, hauteur: 45 } as const;

/** La plus grande place qu'une tôle cotée peut prendre sur la feuille (mm). */
export interface Place {
  readonly largeur: number;
  readonly hauteur: number;
}

/** Une tôle cotée : son échelle, et la place qu'elle prend sur le papier depuis son coin bas gauche. */
export interface VueDeTole {
  readonly echelle: number;
  readonly place: Bbox;
}

/**
 * La plus grande échelle normalisée à laquelle la tôle tient dans cette place,
 * cotes et légende comprises.
 *
 * ⚠ La place se MESURE sur le tracé lui-même. Estimée à seize millimètres de
 * chaque côté, elle rapetissait les tôles sans raison ou laissait deux chaînes de
 * cotes voisines se chevaucher.
 */
export function vueDeTole(pl: Plate, nombre: number, { largeur, hauteur }: Place): VueDeTole {
  const essayer = (echelle: number): VueDeTole => {
    const brouillon = new DrawScene();
    tracerTole(brouillon, pl, nombre, echelle, pt(0, 0), { largeur, hauteur });
    return { echelle, place: emprise(brouillon.entities) };
  };
  for (const echelle of ECHELLES) {
    const v = essayer(echelle);
    if (v.place.max.x - v.place.min.x <= largeur && v.place.max.y - v.place.min.y <= hauteur) return v;
  }
  return essayer(ECHELLES[ECHELLES.length - 1] as number);
}

/** Une tôle à plat au milieu d'une zone, à la plus grande échelle qui y tienne ; rend cette échelle. */
export function dessinerToleAPlat(s: DrawScene, pl: Plate, nombre: number, zone: Bbox): number {
  const maxi: Place = { largeur: zone.max.x - zone.min.x, hauteur: zone.max.y - zone.min.y };
  const { echelle, place } = vueDeTole(pl, nombre, maxi);
  const milieu = pt((zone.min.x + zone.max.x) / 2, (zone.min.y + zone.max.y) / 2);
  tracerTole(s, pl, nombre, echelle, pt(milieu.x - (place.min.x + place.max.x) / 2, milieu.y - (place.min.y + place.max.y) / 2), maxi);
  return echelle;
}

/** Trace la tôle, ses cotes et sa légende, le coin bas gauche de son rectangle englobant en `o`, sans que ses files de nombres sortent de `maxi`. */
export function tracerTole(s: DrawScene, pl: Plate, nombre: number, echelle: number, o: Pt, maxi: Place): void {
  const [y0, y1] = bornes(pl.outline.map((q) => q.y));
  const [z0, z1] = bornes(pl.outline.map((q) => q.z));
  const P = (q: Pt2): Pt => pt(o.x + (q.y - y0) / echelle, o.y + (q.z - z0) / echelle);
  const [gauche, droite, bas, haut] = [P({ y: y0, z: z0 }).x, P({ y: y1, z: z0 }).x, P({ y: y0, z: z0 }).y, P({ y: y0, z: z1 }).y];

  const debut = s.length;
  s.polyligne(pl.outline.map(P), true, 'contour');
  for (const h of pl.holes) {
    if (h.oblong) s.polyligne(contourDeTrou(h).map(P), true, 'contour');
    else s.cercle(P(h.at), h.d / 2 / echelle, 'contour');
    marquerAxe(s, P(h.at), Math.max(h.d / 2 / echelle + 1.5, 2));
  }
  s.vue(debut, { echelle });

  /*
   * Le contour : chaque sommet se cote du côté dont il est le plus proche. Ceux
   * d'un rectangle n'ont que la largeur et la hauteur à dire.
   */
  const interieur = (v: number, a: number, b: number): boolean => v > a + 0.5 && v < b - 0.5;
  const surUnBord = pl.outline.filter((q) => interieur(q.y, y0, y1));
  const surUnFlanc = pl.outline.filter((q) => interieur(q.z, z0, z1));
  const [enTete, auPied] = [surUnBord.filter((q) => q.z > (z0 + z1) / 2), surUnBord.filter((q) => q.z <= (z0 + z1) / 2)];
  const [aDroite, aGauche] = [surUnFlanc.filter((q) => q.y > (y0 + y1) / 2), surUnFlanc.filter((q) => q.y <= (y0 + y1) / 2)];
  // Contour en cotes cumulées, trous aussi : une seule façon de lire une tôle.
  const cumule = surUnBord.length + surUnFlanc.length > 0;

  // Où se tient une file de nombres : au droit de la tôle, ou un peu au large quand elle est petite.
  const autour = (a: number, b: number, l: number): Largeur => ({ de: Math.min(a, (a + b - l) / 2), a: Math.max(b, (a + b + l) / 2) });
  const enLong = autour(gauche, droite, maxi.largeur - RESERVE.largeur);
  const enHauteur = autour(bas, haut, maxi.hauteur - RESERVE.hauteur);

  // Les trous : en haut leurs abscisses, à gauche leurs ordonnées.
  let yHaut = haut;
  let xGauche = gauche;
  const ys = distinctesTriees(pl.holes.map((h) => h.at.y));
  const zs = distinctesTriees(pl.holes.map((h) => h.at.z));
  if (ys.length > 0 && (cumule || serre([y0, ...ys], echelle))) {
    yHaut = enHaut(s, y0, gauche, ys.map((y) => P({ y, z: z1 })), ys, yHaut, enLong);
  } else if (ys.length > 0) {
    coterAxe(s, ys, y0, (y) => P({ y, z: z1 }));
    yHaut += DECAL + (ys.length > 1 ? 6 : 0) + TEXTE;
  }
  if (zs.length > 0 && (cumule || serre([z0, ...zs], echelle))) {
    xGauche = surLeCote(s, z0, bas, zs.map((z) => P({ y: y0, z })), zs, xGauche, -1, enHauteur);
  } else if (zs.length > 0) {
    coterAxe(s, zs, z0, (z) => P({ y: y0, z }));
    xGauche -= DECAL + (zs.length > 1 ? 6 : 0) + TEXTE;
  }

  // Le contour, une ligne plus au large.
  if (enTete.length > 0) enHaut(s, y0, gauche, enTete.map(P), enTete.map((q) => q.y), yHaut, enLong);
  if (aGauche.length > 0) surLeCote(s, z0, bas, aGauche.map(P), aGauche.map((q) => q.z), xGauche, -1, enHauteur);
  let yBas = bas - DECAL - JEU;
  if (auPied.length > 0) yBas = enBas(s, y0, gauche, [...auPied.map(P), pt(droite, bas)], [...auPied.map((q) => q.y), y1], bas, enLong);
  else coteLineaire(s, pt(gauche, bas), pt(droite, bas), -DECAL, y1 - y0, { hauteurTexte: TEXTE });
  if (aDroite.length > 0) surLeCote(s, z0, bas, [...aDroite.map(P), pt(droite, haut)], [...aDroite.map((q) => q.z), z1], droite, 1, enHauteur);
  else coteLineaire(s, pt(droite, bas), pt(droite, haut), -DECAL, z1 - z0, { hauteurTexte: TEXTE });

  /*
   * ⚠ L'échelle s'écrit sous chaque tôle : elles n'ont pas toutes la même, et
   * l'ISO 5455 la demande alors à côté du repère.
   */
  const trous = [...new Set(pl.holes.map((h) => designationDeTrou(h)))];
  const x = (gauche + droite) / 2;
  s.texte(pt(x, yBas - 2 * TEXTE), `${pl.mark} — ${nombre}× ép. ${pl.thickness} mm — ${pl.grade}`, { hauteur: TEXTE, gras: true, ancrage: 'centre' });
  s.texte(pt(x, yBas - 3.6 * TEXTE), [...(trous.length > 0 ? [`${pl.holes.length} × ${trous.join(' / ')}`] : []), `éch. ${libelleEchelle(echelle)}`].join(' — '), {
    hauteur: TEXTE,
    ancrage: 'centre',
  });
}

/* ------------------------------------------------------------------ */

/**
 * ⚠ Trous nombreux ou serrés — un gousset de treillis — : cotation CUMULÉE
 * depuis le bord, libellés écartés quand ils se toucheraient. La chaîne de cotes
 * partielles y écrivait « 11 », « 17 », « 20 » les uns sur les autres.
 */
function serre(abscisses: readonly number[], echelle: number): boolean {
  return abscisses.length > 4 || abscisses.some((v, i) => i > 0 && (v - (abscisses[i - 1] as number)) / echelle < ECART_LISIBLE + 1);
}

/** Cotes cumulées au-dessus de la tôle, depuis son bord gauche ; rend l'ordonnée où elles s'arrêtent. */
function enHaut(s: DrawScene, origine: number, x: number, vises: readonly Pt[], valeurs: readonly number[], depuis: number, place: Largeur): number {
  return cotesCumulees(s, { s: origine, x }, valeurs.map((v, i) => ({ s: v, vise: pt((vises[i] as Pt).x, (vises[i] as Pt).y + 2 * JEU) })), depuis + DECAL, 1, TEXTE, place);
}

/** Les mêmes au-dessous. */
function enBas(s: DrawScene, origine: number, x: number, vises: readonly Pt[], valeurs: readonly number[], depuis: number, place: Largeur): number {
  return cotesCumulees(s, { s: origine, x }, valeurs.map((v, i) => ({ s: v, vise: pt((vises[i] as Pt).x, (vises[i] as Pt).y - 2 * JEU) })), depuis - DECAL, -1, TEXTE, place);
}

/**
 * Cotes cumulées à gauche (`sens` −1) ou à droite de la tôle, depuis son bord bas :
 * les valeurs s'écrivent à l'horizontale, écartées quand deux ordonnées sont trop
 * proches pour deux textes. Rend l'abscisse où elles s'arrêtent.
 */
function surLeCote(s: DrawScene, origine: number, y: number, vises: readonly Pt[], valeurs: readonly number[], depuis: number, sens: 1 | -1, place: Largeur): number {
  const uniques = [...new Map(valeurs.map((v, i) => [Math.round(v), { v, p: vises[i] as Pt }])).values()].sort((a, b) => a.v - b.v);
  const x = depuis + sens * DECAL;
  const xTexte = x + sens * 2.4;
  const ancrage = sens > 0 ? 'gauche' : 'droite';
  s.cercle(pt(x, y), 0.9, 'cotation');
  s.texte(pt(xTexte, y), '0', { hauteur: TEXTE, ancrage, ligneDeBase: 'milieu' });
  s.ligne(pt(x, y), pt(x, Math.max(...uniques.map((u) => u.p.y))), 'cotation');
  // Sans redescendre sur le zéro, écrit à l'origine.
  const [ecart, premier] = [TEXTE + 0.7, y + TEXTE + 0.7];
  const ecrits = inscrire(uniques, (u) => u.v - origine, (u) => u.p.y, ecart, place.a - premier);
  const textes = etaler(ecrits.map((q) => q.u), ecart, premier, place.a);
  let large = 0;
  for (const [i, { point, texte }] of ecrits.entries()) {
    const yt = textes[i] as number;
    if (point) {
      const { p } = point;
      s.ligne(pt(p.x + sens * JEU, p.y), pt(x + sens * 0.8, p.y), 'cotation');
      if (Math.abs(yt - p.y) > 0.05) s.ligne(pt(x + sens * 0.8, p.y), pt(x + sens * 2.2, yt), 'cotation');
    }
    s.texte(pt(xTexte, yt), texte, { hauteur: TEXTE, ancrage, ligneDeBase: 'milieu' });
    large = Math.max(large, largeurTexte(texte, TEXTE));
  }
  return xTexte + sens * large;
}

/**
 * Cotation des perçages sur un axe : la pince, puis les entraxes.
 *
 * ⚠ Quand les entraxes sont réguliers — le cas d'une platine d'about — on écrit
 * UNE cote « n × e » au lieu de n cotes identiques. C'est la règle déjà tenue
 * sur le plan de débit, et elle vaut ici pour la même raison : six rangées à
 * 122 mm sur une vue de 40 mm produisaient six textes empilés au même endroit,
 * illisibles là où la précision compte le plus.
 */
function coterAxe(s: DrawScene, abscisses: readonly number[], bord: number, papierDe: (v: number) => Pt): void {
  const premier = abscisses[0] as number;
  const pas = ecarts(abscisses);
  // La pince sur sa propre ligne, un cran plus au large que les entraxes : sur
  // une vue de tôle réduite, les deux libellés se recouvraient.
  coteLineaire(s, papierDe(bord), papierDe(premier), DECAL + (pas.length > 0 ? 6 : 0), premier - bord, { hauteurTexte: TEXTE });
  if (pas.length === 0) return;
  const dernier = abscisses[abscisses.length - 1] as number;
  if (pas.length >= 2 && pas.every((e) => Math.abs(e - (pas[0] as number)) <= 1)) {
    coteRepetee(s, papierDe(premier), papierDe(dernier), DECAL, pas.length, pas[0] as number, { hauteurTexte: TEXTE });
  } else {
    chaineDeCotes(s, abscisses.map(papierDe), DECAL, pas, { total: false, hauteurTexte: TEXTE });
  }
}

const bornes = (l: readonly number[]): readonly [number, number] => [Math.min(...l), Math.max(...l)];

/** Abscisses distinctes, triées : deux perçages alignés ne se cotent qu'une fois. */
function distinctesTriees(valeurs: readonly number[]): number[] {
  const out: number[] = [];
  for (const v of [...valeurs].sort((a, b) => a - b)) {
    if (out.length === 0 || Math.abs((out[out.length - 1] as number) - v) > 0.5) out.push(v);
  }
  return out;
}

const ecarts = (valeurs: readonly number[]): number[] => valeurs.slice(1).map((v, i) => v - (valeurs[i] as number));
