import { chevauche, segmentCoupeBoite, textesDeLaScene, traitsDeLaScene, type Boite, type Segment } from './encombrement';
import { largeurTexte } from './metriques';
import { pt, type DrawScene, type Pt } from './scene';

/**
 * TRAIT DE COUPE — le symbole normalisé qui dit OÙ une coupe est prise.
 *
 * ⚠ Sans lui, une planche intitulée « Coupe transversale — file 3 » oblige le
 * lecteur à compter les files sur la vue en plan pour savoir ce qu'il regarde.
 * C'est exactement le genre de comptage dont on se trompe, et c'est la raison
 * pour laquelle la convention existe : le trait de coupe et le titre de la
 * planche portent la MÊME lettre, et le lien se lit sans réfléchir.
 *
 * Le symbole suit l'ISO 128 : deux amorces en trait fort aux extrémités du plan
 * de coupe, une flèche perpendiculaire à chaque amorce indiquant le SENS DU
 * REGARD, et la lettre repère à côté de chaque flèche.
 */

/** Longueur des amorces en trait fort (mm papier). */
const AMORCE = 9;
/** Longueur de la flèche de sens du regard (mm papier). */
const FLECHE = 7;
const TETE = 2.4;

/**
 * Trace un trait de coupe entre `a` et `b`, la flèche pointant du côté `regard`.
 *
 * `regard` est un vecteur unitaire PAPIER perpendiculaire à la coupe : il donne
 * le côté vers lequel l'observateur regarde. Se tromper de sens retourne la
 * coupe, et un bâtiment dissymétrique s'en trouve dessiné en miroir.
 */
export function traitDeCoupe(
  s: DrawScene,
  a: Pt,
  b: Pt,
  lettre: string,
  regard: { x: number; y: number },
): void {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (l < 1e-6) return;
  const ux = (b.x - a.x) / l;
  const uy = (b.y - a.y) / l;
  const n = Math.hypot(regard.x, regard.y) || 1;
  const rx = regard.x / n;
  const ry = regard.y / n;

  /*
   * Le trait n'est PAS continu d'un bout à l'autre : la convention ne trace que
   * les amorces, pour ne pas barrer le dessin qu'on est en train de couper. Un
   * trait plein masquerait précisément les pièces que la coupe doit montrer.
   */
  for (const [origine, sens] of [
    [a, 1],
    [b, -1],
  ] as const) {
    const fin = pt(origine.x + ux * AMORCE * sens, origine.y + uy * AMORCE * sens);
    s.ligne(origine, fin, 'contour');

    // Flèche du sens du regard, posée sur l'amorce, à son extrémité extérieure.
    const p0 = origine;
    const p1 = pt(p0.x + rx * FLECHE, p0.y + ry * FLECHE);
    s.ligne(p0, p1, 'contour');
    s.polyligne(
      [
        p1,
        pt(p1.x - rx * TETE + ux * TETE * 0.45, p1.y - ry * TETE + uy * TETE * 0.45),
        pt(p1.x - rx * TETE - ux * TETE * 0.45, p1.y - ry * TETE - uy * TETE * 0.45),
      ],
      true,
      'contour',
    );

    // La lettre, au-delà de la flèche, du côté du regard.
    s.texte(pt(p1.x + rx * 4, p1.y + ry * 4), lettre, {
      hauteur: 4,
      gras: true,
      ancrage: 'centre',
      ligneDeBase: 'milieu',
      layer: 'reperage',
    });
  }
}

/**
 * Lettre de coupe à partir de son rang : A, B, C…
 *
 * ⚠ Les lettres I et O sont écartées : sur un tirage, « Coupe I-I » se lit comme
 * un chiffre et « O-O » comme un zéro. C'est la règle de tous les bureaux de
 * dessin, et elle coûte une ligne.
 */
const LETTRES = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function lettreDeCoupe(rang: number): string {
  return LETTRES[rang % LETTRES.length] ?? 'Z';
}

/**
 * RENVOI DE DÉTAIL — le cercle qui dit « ce nœud est dessiné en grand ailleurs ».
 *
 * ⚠ Sans lui, les planches de détail flottaient dans le dossier sans attache :
 * « Détail — assemblage traverse / poteau » ne disait pas QUEL genou, ni où le
 * trouver sur l'ouvrage. Le renvoi relie les deux par une même lettre, comme le
 * trait de coupe relie la vue en plan à sa coupe.
 *
 * Le symbole est celui des planches de bureau d'études : un cercle fin autour de
 * la zone détaillée, une ligne de rappel vers l'extérieur, et une bulle portant
 * la lettre, suivie du mot « Détail ».
 */
export interface Renvoi {
  readonly centre: Pt;
  /** Rayon de la zone détaillée (mm papier). */
  readonly rayon: number;
  readonly lettre: string;
  /** Vers l'EXTÉRIEUR de l'ouvrage : là où il y a de la place, plutôt qu'en travers de la charpente qu'il désigne. */
  readonly dehors: { readonly x: number; readonly y: number };
}

/** Rayon de la bulle de renvoi (mm papier). */
const RAYON_BULLE = 4;
/** Longueur de la ligne de rappel, du cercle de zone au centre de la bulle (mm papier). */
const RAPPEL = 14;
/** Le mot « Détail » : sa hauteur, et son écart à la bulle (mm papier). */
const MOT = { texte: 'Détail', hauteur: 2.4, ecart: 1.5 } as const;
/** De combien la ligne de rappel tourne quand sa première place est prise (degrés). */
const DETOURS = [0, 15, -15, 30, -30, 45, -45, 60, -60];
/** Blanc gardé autour de la bulle et de son mot (mm papier). */
const BLANC = 0.6;

/**
 * Trace les renvois d'une vue, et rend l'emprise de chaque bulle et de son mot,
 * pour que ni les cotes ni le repérage des pièces ne viennent écrire par-dessus.
 *
 * ⚠ Tous les cercles d'abord : la bulle du joint se posait sur celui du genou.
 */
export function renvoisDeDetail(s: DrawScene, renvois: readonly Renvoi[]): Boite[] {
  // Fin et en trait mixte : le cercle désigne, il ne dessine pas.
  for (const r of renvois) s.cercle(r.centre, r.rayon, 'axe');
  return renvois.map((r) => bulleDeDetail(s, r));
}

interface Place {
  readonly bulle: Pt;
  readonly rappel: Segment;
  /** Le mot « Détail » : à droite de la bulle, ou à gauche. */
  readonly cote: 1 | -1;
}

/** La bulle d'un renvoi, au plus près de sa direction : là où elle ne touche ni trait ni texte. */
function bulleDeDetail(s: DrawScene, { centre, rayon, lettre, dehors }: Renvoi): Boite {
  const cap = Math.atan2(dehors.y, dehors.x);
  const places = DETOURS.flatMap((d): Place[] => {
    const [ux, uy] = [Math.cos(cap + (d * Math.PI) / 180), Math.sin(cap + (d * Math.PI) / 180)];
    const vers = (l: number): Pt => pt(centre.x + ux * l, centre.y + uy * l);
    const rappel: Segment = [vers(rayon), vers(rayon + RAPPEL - RAYON_BULLE)];
    // Du côté libre de la bulle d'abord.
    const cotes = ux >= -1e-9 ? ([1, -1] as const) : ([-1, 1] as const);
    return cotes.map((cote) => ({ bulle: vers(rayon + RAPPEL), rappel, cote }));
  });
  const [textes, traits] = [textesDeLaScene(s), traitsDeLaScene(s)];
  const gene = ({ bulle, rappel, cote }: Place): number => {
    const mot = boiteDuMot(bulle, cote, BLANC);
    const boites = [autourDeLaBulle(bulle, BLANC), mot];
    return (
      boites.reduce((n, b) => n + traits.filter(([a, c]) => segmentCoupeBoite(a, c, b)).length + textes.filter((t) => chevauche(t, b, 0)).length, 0) +
      textes.filter((t) => segmentCoupeBoite(rappel[0], rappel[1], t)).length +
      (segmentCoupeBoite(rappel[0], rappel[1], mot) ? 1 : 0)
    );
  };
  const genes = places.map(gene);
  const { bulle, rappel, cote } = places[genes.indexOf(Math.min(...genes))] as Place;

  s.ligne(rappel[0], rappel[1], 'reperage');
  s.cercle(bulle, RAYON_BULLE, 'reperage');
  s.texte(bulle, lettre, { hauteur: 3.4, gras: true, ancrage: 'centre', ligneDeBase: 'milieu', layer: 'reperage' });
  s.texte(pt(bulle.x + cote * (RAYON_BULLE + MOT.ecart), bulle.y), MOT.texte, {
    hauteur: MOT.hauteur,
    ancrage: cote > 0 ? 'gauche' : 'droite',
    ligneDeBase: 'milieu',
    layer: 'reperage',
  });
  const [a, b] = [autourDeLaBulle(bulle, 0), boiteDuMot(bulle, cote, 1.5)];
  return { x0: Math.min(a.x0, b.x0), y0: a.y0, x1: Math.max(a.x1, b.x1), y1: a.y1 };
}

const autourDeLaBulle = (c: Pt, blanc: number): Boite => ({
  x0: c.x - RAYON_BULLE - blanc,
  y0: c.y - RAYON_BULLE - blanc,
  x1: c.x + RAYON_BULLE + blanc,
  y1: c.y + RAYON_BULLE + blanc,
});

function boiteDuMot(bulle: Pt, cote: 1 | -1, blanc: number): Boite {
  const pres = bulle.x + cote * (RAYON_BULLE + MOT.ecart);
  const loin = pres + cote * largeurTexte(MOT.texte, MOT.hauteur, false);
  return { x0: Math.min(pres, loin) - blanc, y0: bulle.y - MOT.hauteur / 2 - blanc, x1: Math.max(pres, loin) + blanc, y1: bulle.y + MOT.hauteur / 2 + blanc };
}
