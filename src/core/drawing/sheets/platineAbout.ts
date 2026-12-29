import type { Plate } from '../../build/types';
import { getProfile } from '../../catalog/index';
import { contourJarret, semelleALaRacine } from '../../geometry/jarret';
import { memberFrame } from '../../geometry/member';
import type { Pt2 } from '../../geometry/section';
import type { Weld } from '../../geometry/weld';
import { add, scale, type Vec3 } from '../../math/vec3';
import { dansLaBarre } from '../barre/vue';
import { bulleRepere, rayonDeBulle } from '../dimension';
import { etaler } from '../encombrement';
import { pt, type Bbox, type DrawScene, type Pt } from '../scene';
import { symboleSoudure } from '../weldSymbol';
import type { ElementFabrication } from './element';

/**
 * UNE PLATINE D'ABOUT VUE DE FACE — ce qu'elle cache, et les cordons déposés autour.
 *
 * ⚠ Au genou, la vue montrait la traverse derrière sa platine, mais pas le jarret : six
 * rangées de boulons pour un profil qui n'en touche que trois. L'âme de la traverse y
 * portait la longueur de cordon de celle du jarret, et les flèches visaient le coin de
 * la platine, où rien ne se soude.
 */

/** Les cordons d'une platine se donnent un par un, sauf celui qui fait le tour du profil. */
export function cordonsDeLaPlatine(e: ElementFabrication, pl: Plate): Weld[] {
  const cordons = e.soudures.filter((w) => w.between[1] === pl.id);
  return cordons.some((w) => w.pourtour) ? [] : cordons;
}

/** Les jarrets que la platine cache : l'âme de chacun sous la traverse, et sa semelle en bas. */
export function jarretsDerriere(e: ElementFabrication, pl: Plate): Pt2[][] {
  const hauteur = hauteurDans(e);
  return e.jarrets.flatMap((h) => {
    const profil = getProfile(h.profileId);
    if (profil.shape !== 'I' || !cordonsDeLaPlatine(e, pl).some((w) => w.between[0] === h.id)) return [];
    const [ame, semelle] = [profil.tw / 2, profil.b / 2];
    const k = contourJarret(h);
    const [haut, bas] = [hauteur(k.haut), hauteur(k.bas)];
    const dessus = bas + ((haut - bas) * semelleALaRacine(h)) / h.rootDepth;
    const demi: Pt2[] = [{ y: ame, z: haut }, { y: ame, z: dessus }, { y: semelle, z: dessus }, { y: semelle, z: bas }];
    return [[...demi, ...demi.map((q) => ({ y: -q.y, z: q.z })).reverse()]];
  });
}

/** Où la platine est dessinée, et la place laissée autour d'elle. */
export interface PlatineDessinee {
  /** Du repère de la vue (mm, vers la droite et vers le haut) au papier. */
  readonly papier: (x: number, y: number) => Pt;
  readonly boite: Bbox;
  readonly zone: Bbox;
  /** Ce qui est soudé dessus, et se voit devant elle : l'échantignolle du plat qui ferme un poteau. */
  readonly posees?: readonly { readonly id: string; readonly repere: string; readonly contour: readonly Pt[] }[];
}

/** D'un symbole au suivant, et de sa ligne de référence à son bord : triangles et textes compris (mm). */
const PAS_DES_SYMBOLES = 7;
const DEMI_SYMBOLE = 3.6;
/** Du bord du dessin au coude des lignes de repère, et du coude au bout du symbole (mm). */
const RECUL = 8;
const LARGEUR_DU_SYMBOLE = 28;
/** Le blanc autour d'une bulle, et d'un trait à celui de l'axe, qu'il cacherait (mm). */
const AUTOUR_D_UNE_BULLE = 1.5;
const A_COTE_DE_L_AXE = 2;

/** Les symboles de soudure à droite de la platine, chacun à la hauteur de son cordon, puis les bulles de ce qui est posé dessus et la sienne. */
export function annoterPlatine(s: DrawScene, e: ElementFabrication, pl: Plate, { papier, boite, zone, posees = [] }: PlatineDessinee): void {
  const hauteur = hauteurDans(e);
  const profil = getProfile(e.membre.profileId);
  const demiAme = profil.shape === 'I' || profil.shape === 'U' ? profil.tw / 2 : 0;
  // Ce qu'une flèche ne doit pas longer : les rangées de boulons, et l'axe du profil.
  const rangees = pl.holes.map((h) => hauteur(add(pl.origin, add(scale(pl.u, h.at.y), scale(pl.v, h.at.z)))));
  const occupees = [...new Set([0, ...rangees].map(Math.round))].sort((a, b) => a - b);

  /** Au bout de la semelle, ou sur la face de l'âme, dans le plus large des intervalles libres. */
  const vise = (w: Weld): Pt => {
    const z = hauteur(w.at);
    if (w.lieu !== 'ame') return papier(w.length / 2, z);
    const libres = occupees
      .slice(1)
      .map((r, i) => ({ milieu: (r + (occupees[i] as number)) / 2, large: Math.round((r - (occupees[i] as number)) / 10) }))
      .filter((x) => Math.abs(x.milieu - z) < w.length / 2)
      .sort((a, b) => b.large - a.large || Math.abs(a.milieu - z) - Math.abs(b.milieu - z));
    return papier(demiAme, libres[0]?.milieu ?? z);
  };

  // Un par pièce et par gorge ; des deux semelles d'une traverse, celle du haut.
  const deBasEnHaut = [...cordonsDeLaPlatine(e, pl)].sort((a, b) => hauteur(a.at) - hauteur(b.at));
  const reperes = [...new Map(posees.map((x) => [x.repere, x])).values()];
  const cordons = [
    ...[...new Map(deBasEnHaut.map((w) => [`${w.between[0]}|${w.type}|${w.throat}`, w])).values()].map((w) => ({ w, q: vise(w) })),
    // Au bout de la ligne de l'aile soudée, contre le bord de la pièce.
    ...reperes.flatMap((x) => e.soudures.filter((w) => w.between[1] === x.id).map((w) => ({ w, q: pt(droiteDe(x.contour), papier(0, hauteur(w.at)).y) }))),
  ].sort((a, b) => b.q.y - a.q.y);

  const x = Math.min(zone.max.x - LARGEUR_DU_SYMBOLE, boite.max.x + RECUL);
  const ys = etaler(cordons.map(({ q }) => -q.y), PAS_DES_SYMBOLES, -zone.max.y).map((u) => -u);
  for (const [i, { w, q }] of cordons.entries()) symboleSoudure(s, q, pt(x, ys[i] as number), w);

  // ⚠ Au coude des symboles, une bulle mordait la platine dans une case au plus juste.
  const rayon = Math.max(...[pl.mark, ...reperes.map((c) => c.repere)].map(rayonDeBulle));
  const xBulle = Math.max(x, boite.max.x + rayon + AUTOUR_D_UNE_BULLE);
  const pas = 2 * rayon + AUTOUR_D_UNE_BULLE;
  const axe = papier(0, 0).y;
  const voulue = Math.min((boite.min.y + boite.max.y) / 2, (ys.at(-1) ?? Infinity) - DEMI_SYMBOLE - rayon - 1);
  const premiere = Math.max(zone.min.y + rayon + pas * reperes.length, Math.abs(voulue - axe) < A_COTE_DE_L_AXE ? axe - A_COTE_DE_L_AXE : voulue);
  /*
   * La platine déborde de ce qu'elle porte : sa bulle vient la dernière, en bas, et aucun
   * trait n'en croise un autre. Trop bas pour le côté d'une pièce, on la rejoint par-dessous.
   */
  for (const [i, { contour, repere }] of reperes.entries()) {
    const y = premiere - pas * i;
    const [gauche, droite, bas, haut] = [Math.min(...contour.map((q) => q.x)), droiteDe(contour), Math.min(...contour.map((q) => q.y)), Math.max(...contour.map((q) => q.y))];
    bulleRepere(s, pt(xBulle, y), y > bas ? pt(droite, Math.min(haut, y)) : pt(droite - (droite - gauche) / 4, bas), repere);
  }
  const y = premiere - pas * reperes.length;
  bulleRepere(s, pt(xBulle, y), pt(boite.max.x, Math.max(boite.min.y, Math.min(boite.max.y, y))), pl.mark);
}

const droiteDe = (contour: readonly Pt[]): number => Math.max(...contour.map((q) => q.x));

/** Hauteur d'un point dans la section de la barre, comptée depuis son axe (mm). */
function hauteurDans(e: ElementFabrication): (q: Vec3) => number {
  const f = memberFrame(e.membre);
  return (q) => dansLaBarre(f, e.membre.start, q).z;
}
