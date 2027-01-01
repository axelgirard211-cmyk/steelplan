import type { Profile } from '../catalog/types';
import type { Hole } from './holes';
import { sectionOutline, type Pt2 } from './section';

/**
 * LES PAROIS QUE TRAVERSE UN FORET dans une section.
 *
 * Il perce selon la hauteur, à `fixe` en largeur, ou l'inverse. Un I lui en oppose deux
 * selon la hauteur, ses semelles, et une selon la largeur : son âme.
 */

/** D'où à où va une paroi, le long du perçage (mm). */
export type Paroi = readonly [de: number, a: number];

/** Gardées par profil : une panne percée tous les mètres redemande cent fois la même. */
const DEJA = new WeakMap<Profile, Map<string, readonly Paroi[]>>();
const GARDEES = 500;

export function paroisTraversees(profil: Profile, through: Hole['through'], fixe: number): readonly Paroi[] {
  let l = DEJA.get(profil);
  if (!l) DEJA.set(profil, (l = new Map()));
  const cle = through + fixe;
  let parois = l.get(cle);
  if (!parois) {
    if (l.size >= GARDEES) l.clear();
    l.set(cle, (parois = traverser(profil, through, fixe)));
  }
  return parois;
}

function traverser(profil: Profile, through: Hole['through'], fixe: number): Paroi[] {
  const sec = sectionOutline(profil, 4);
  const x: number[] = [];
  for (const poly of [sec.outer, ...sec.holes]) {
    for (let i = 0; i < poly.length; i++) {
      const [a, b] = [poly[i] as Pt2, poly[(i + 1) % poly.length] as Pt2];
      const [fa, fb, la, lb] = through === 'z' ? [a.y, b.y, a.z, b.z] : [a.z, b.z, a.y, b.y];
      if (fa > fixe !== fb > fixe) x.push(la + ((lb - la) * (fixe - fa)) / (fb - fa));
    }
  }
  x.sort((a, b) => a - b);
  const out: Paroi[] = [];
  for (let i = 0; i + 1 < x.length; i += 2) out.push([x[i] as number, x[i + 1] as number]);
  return out;
}

/**
 * La paroi d'un trou ; `null` s'il passe à côté du profil.
 *
 * ⚠ Un trou est coté tantôt sur la face de contact, tantôt au milieu de la paroi : c'est
 * la plus proche du point coté.
 */
export function paroiDuTrou(profil: Profile, h: Pick<Hole, 'at' | 'through'>): Paroi | null {
  const [fixe, vise] = h.through === 'z' ? [h.at.y, h.at.z] : [h.at.z, h.at.y];
  const ecart = ([de, a]: Paroi): number => Math.max(0, de - vise, vise - a);
  let mieux: Paroi | null = null;
  for (const x of paroisTraversees(profil, h.through, fixe)) if (mieux === null || ecart(x) < ecart(mieux)) mieux = x;
  return mieux;
}

/**
 * Le trou, ramené au milieu de sa paroi.
 *
 * ⚠ La tête d'un boulon se pose à une demi-épaisseur de là. Partie du point coté, qui est
 * parfois sur la face, elle se dessinait à moitié noyée dans la semelle du poteau.
 */
export function auMilieuDeSaParoi(profil: Profile, h: Pick<Hole, 'at' | 'through'>): Pt2 {
  const paroi = paroiDuTrou(profil, h);
  if (!paroi) return h.at;
  const milieu = (paroi[0] + paroi[1]) / 2;
  return h.through === 'z' ? { y: h.at.y, z: milieu } : { y: milieu, z: h.at.z };
}

/** Le trou là où il est coté ; au milieu de sa paroi si elle n'y est pas, la barre étant plus fine ou plus haute que prévu. */
export function dansSaParoi(profil: Profile, h: Pick<Hole, 'at' | 'through'>): Pt2 {
  const paroi = paroiDuTrou(profil, h);
  const vise = h.through === 'z' ? h.at.z : h.at.y;
  return paroi && (vise < paroi[0] - 1 || vise > paroi[1] + 1) ? auMilieuDeSaParoi(profil, h) : h.at;
}
