import { phraseDesRives } from '../../geometry/coupe';
import type { CutLengths } from '../../geometry/member';
import { roundMm } from '../../math/tolerance';
import { coteLineaire } from '../dimension';
import { etaler, poserAuMieux } from '../encombrement';
import { pt, type Bbox, type DrawScene, type Pt } from '../scene';
import type { Axial } from './axial';
import { ECART_LISIBLE } from './axial';
import { inscrire } from './suites';
import { nombreDeTrace } from './trace';
import type { Vue } from './vue';

/**
 * COTATION D'UNE VUE DE BARRE.
 *
 * ⚠ Cotation CUMULÉE depuis l'about d'origine, et non chaîne de cotes
 * partielles. Sur une barre percée en vingt endroits, une chaîne accumule les
 * arrondis — vingt cotes au millimètre, c'est jusqu'à un centimètre d'erreur au
 * bout — et oblige le traceur à additionner. La cote cumulée se reporte au mètre
 * ruban depuis un seul point, et c'est aussi ainsi que le fichier de la machine
 * repère ses trous.
 *
 * ⚠ Ce point est la POINTE de l'about, celle où le mètre s'accroche. Il était pris
 * là où la coupe rencontre l'axe : au milieu de l'âme, à 18 mm du bord d'une
 * traverse, et aucun trou ne tombait à sa cote.
 */

const TEXTE = 2.0;

export interface CoteCumulee {
  /** Abscisse modèle cotée. */
  readonly s: number;
  /** Point papier coté, sur la vue. */
  readonly vise: Pt;
}

/** Le zéro d'une ligne de cotes : son abscisse, sur la pièce et sur le papier, et l'ordonnée du point dont il part. */
export interface Origine {
  readonly s: number;
  readonly x: number;
  readonly depuis?: number;
}

/** Ce qu'une ligne de cotes peut occuper de la feuille (mm papier). */
export interface Largeur {
  readonly de: number;
  readonly a: number;
}

/**
 * Ligne de cotes cumulées sous (ou sur) une vue. `yLigne` est l'ordonnée papier
 * de la ligne d'origine ; les valeurs sont écrites verticalement, et décalées
 * sur un petit renvoi quand deux abscisses sont trop proches pour deux textes.
 * Elles restent dans la `place` qu'on leur donne, et des points serrés au même
 * pas se disent d'un nombre.
 */
export function cotesCumulees(
  s: DrawScene,
  origine: Origine,
  points: readonly CoteCumulee[],
  yLigne: number,
  sens: 1 | -1,
  hauteur = TEXTE,
  place: Largeur = { de: -Infinity, a: Infinity },
): number {
  const uniques = [...new Map(points.map((p) => [Math.round(p.s), p])).values()].sort((a, b) => a.s - b.s);
  if (uniques.length === 0) return yLigne;

  // Origine : le petit cercle et le zéro, comme on le dessine à la main, au droit
  // de la pointe dont ils partent.
  const yO = yLigne;
  const x0 = origine.x;
  if (origine.depuis !== undefined) s.ligne(pt(x0, origine.depuis), pt(x0, yO - sens * 0.9), 'cotation');
  s.cercle(pt(x0, yO), 0.9, 'cotation');
  s.texte(pt(x0 - 1.5, yO - sens * 1.2), '0', { hauteur, ancrage: 'droite', ligneDeBase: 'milieu' });
  const xMax = Math.max(x0, ...uniques.map((p) => p.vise.x));
  s.ligne(pt(x0, yO), pt(xMax, yO), 'cotation');

  const ecrits = inscrire(uniques, (p) => p.s - origine.s, (p) => p.vise.x, ECART_LISIBLE, place.a - place.de);
  // Deux abscisses trop proches pour deux nombres : ils s'écartent, sur un renvoi.
  const textes = etaler(ecrits.map((q) => q.u), ECART_LISIBLE, place.de, place.a);
  for (const [i, { point: p, u: x, texte }] of ecrits.entries()) {
    const xt = textes[i] as number;
    if (p) {
      // Ligne d'attache, de la vue jusqu'à la ligne de cote.
      s.ligne(pt(x, p.vise.y - sens * 1.5), pt(x, yO + sens * 0.8), 'cotation');
      if (Math.abs(xt - x) > 0.05) s.ligne(pt(x, yO + sens * 0.8), pt(xt, yO + sens * 2.4), 'cotation');
    }
    s.texte(pt(xt + 0.7, yO + sens * 2.4), texte, {
      hauteur,
      rotation: 90,
      ancrage: sens > 0 ? 'gauche' : 'droite',
      ligneDeBase: 'milieu',
    });
  }
  // Encombrement de la cotation : la ligne, plus la hauteur du plus long texte.
  const long = Math.max(...ecrits.map((q) => q.texte.length));
  return yO + sens * (2.4 + long * hauteur * 0.62 + 1);
}

/**
 * Chaîne transversale d'un groupe de perçages : du bord de la pièce au premier
 * trou, d'un trou au suivant, du dernier au bord opposé. C'est elle qui donne
 * les pinces et l'entraxe des files — la cote cumulée ne dit que l'abscisse.
 */
export function chaineTransversale(
  s: DrawScene,
  v: Vue,
  sCote: number,
  positions: readonly number[],
  xCote: number,
): void {
  const ts = [...new Set(positions.map((t) => Math.round(t * 10) / 10))].sort((a, b) => a - b);
  if (ts.length === 0) return;
  const bornes = [v.tMin, ...ts, v.tMax];
  /*
   * ⚠ Les valeurs s'écrivent HORIZONTALEMENT, à gauche de la chaîne, au milieu
   * de chaque intervalle. Une cote linéaire classique les reportait hors de
   * la ligne dès que l'intervalle était plus court que son texte — le cas
   * d'une pince de 40 mm au 1:20 — et les trois textes s'empilaient au-dessus
   * de la vue, l'un sur l'autre.
   */
  const x0 = xCote;
  const yDe = (t: number): number => v.P(sCote, t).y;
  s.ligne(pt(x0, yDe(v.tMin)), pt(x0, yDe(v.tMax)), 'cotation');
  for (const y of bornes.map(yDe)) s.ligne(pt(x0 - 1, y - 1), pt(x0 + 1, y + 1), 'cotation');
  const intervalles = bornes.slice(1).flatMap((b, i) => {
    const a = bornes[i] as number;
    return b - a < 0.5 ? [] : [{ valeur: b - a, y: (yDe(a) + yDe(b)) / 2 }];
  });
  const textes = etaler(intervalles.map((q) => q.y), 2.2);
  for (const [i, q] of intervalles.entries()) {
    s.texte(pt(x0 - 1.6, textes[i] as number), nombreDeTrace(q.valeur), { hauteur: 1.8, ancrage: 'droite', ligneDeBase: 'milieu' });
  }
  // Lignes d'attache horizontales, des trous à la chaîne.
  for (const t of ts) {
    const p = v.P(sCote, t);
    s.ligne(pt(x0 + 1, p.y), pt(p.x - 1.5, p.y), 'cotation');
  }
}

/**
 * Longueur hors tout, d'une pointe `a` à l'autre `b`, au-dessus de l'élévation.
 * Elle traverse les interruptions : sa valeur est la vraie, et seul le trait est
 * raccourci.
 */
export function coteDeLongueur(
  s: DrawScene,
  a: Pt,
  b: Pt,
  y: number,
  valeur: number,
  ax: Axial,
  xOrigine: number,
  prefixe = '',
  hauteur = 2.6,
): void {
  coteLineaire(s, pt(a.x, y), pt(b.x, y), 0, valeur, { hauteurTexte: hauteur, attaches: false, prefixe });
  for (const p of [a, b]) s.ligne(pt(p.x, p.y), pt(p.x, y + Math.sign(y - p.y) * 2), 'cotation');
  // Marque d'interruption sur la ligne de cote elle-même — sauf là où elle
  // barrerait le chiffre, que la cote écrit en son milieu.
  const milieu = (a.x + b.x) / 2;
  const demiTexte = (`${prefixe}${roundMm(valeur)}`.length * hauteur * 0.62) / 2 + 1.5;
  for (const c of ax.coupures) {
    const xm = xOrigine + (c.x0 + c.x1) / 2;
    if (Math.abs(xm - milieu) < demiTexte) continue;
    s.ligne(pt(xm - 1, y - 1.5), pt(xm + 1, y + 1.5), 'cotation');
  }
}

/**
 * Longueur des bords d'une pièce coupée de biais, sous sa cote hors tout. Contre
 * l'attache de l'about `x`, sans la toucher ; au-delà quand la pièce est plus
 * courte que le texte.
 */
export function noterRives(s: DrawScene, x: number, y: number, l: CutLengths, hauteur: number, fenetre: Bbox): void {
  const texte = phraseDesRives(l);
  if (!texte) return;
  const a = (dx: number, ancrage: 'droite' | 'gauche') => (b: DrawScene): void => {
    b.texte(pt(x + dx, y), texte, { hauteur, ancrage });
  };
  // Une pièce plus courte que sa note : passé les bulles de repère, et le nombre de sa cote.
  poserAuMieux(s, [a(-1.2, 'droite'), ...[1.2, 8, 14, 20].map((dx) => a(dx, 'gauche'))], fenetre);
}
