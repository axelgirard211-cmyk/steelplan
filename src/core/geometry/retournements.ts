import type { Profile } from '../catalog/types';
import { distance } from '../math/vec3';
import type { Member } from './member';
import type { Pt2 } from './section';

/**
 * RETOURNER UNE BARRE — sur l'établi, pas dans un miroir.
 *
 * Deux barres sont la même pièce quand l'une, retournée, vient se superposer à
 * l'autre : bout pour bout, d'un demi-tour autour de son axe, d'un quart de tour
 * si c'est un tube carré. Deux barres dont l'une est le REFLET de l'autre ne le
 * sont pas : ce sont une gauche et une droite, et aucun geste ne passe de l'une
 * à l'autre.
 *
 * Ce module dit quels gestes un profil permet. Le repérage, la comparaison de
 * deux indices, les plans et les fichiers machine le lisent tous ici.
 */
export interface Retournement {
  /** −1 : la barre est retournée bout pour bout, l'abscisse se lit de l'autre about. */
  readonly sens: 1 | -1;
  /** Vrai quand largeur et hauteur de section s'échangent. */
  readonly echange: boolean;
  readonly ky: 1 | -1;
  readonly kz: 1 | -1;
}

const r = (sens: 1 | -1, ky: 1 | -1, kz: 1 | -1, echange = false): Retournement => ({ sens, echange, ky, kz });

/** Demi-tours autour des trois axes d'une section doublement symétrique. */
const DEMI_TOURS: readonly Retournement[] = [r(1, 1, 1), r(1, -1, -1), r(-1, 1, -1), r(-1, -1, 1)];
const QUARTS_DE_TOUR: readonly Retournement[] = [
  ...DEMI_TOURS,
  r(1, 1, -1, true),
  r(1, -1, 1, true),
  r(-1, 1, 1, true),
  r(-1, -1, -1, true),
];
/** Un U se retourne bout pour bout, sa semelle haute venant en bas. */
const D_UN_U: readonly Retournement[] = [r(1, 1, 1), r(-1, 1, -1)];
/** Une cornière à ailes égales aussi, une aile venant à la place de l'autre. */
const D_UNE_CORNIERE_EGALE: readonly Retournement[] = [r(1, 1, 1), r(-1, 1, 1, true)];
/** Un Z tourne d'un demi-tour autour de son axe si ses deux ailes sont égales. */
const D_UN_Z_EGAL: readonly Retournement[] = [r(1, 1, 1), r(1, -1, -1)];
const AUCUN: readonly Retournement[] = [r(1, 1, 1)];

/** Gestes qui remettent le profil dans son propre gabarit, le geste nul compris. */
export function retournementsDe(p: Profile): readonly Retournement[] {
  switch (p.shape) {
    case 'I':
    case 'RECT':
      return DEMI_TOURS;
    case 'BOX':
      return p.b === p.h ? QUARTS_DE_TOUR : DEMI_TOURS;
    case 'CHS':
    case 'ROND':
      return QUARTS_DE_TOUR;
    case 'U':
    case 'C':
      return D_UN_U;
    case 'L':
      return p.a === p.a2 ? D_UNE_CORNIERE_EGALE : AUCUN;
    case 'Z':
      return p.aile === p.aile2 ? D_UN_Z_EGAL : AUCUN;
  }
}

/** Où va un point de la section quand la barre est retournée. */
export function retourner(g: Retournement, q: Pt2): Pt2 {
  return g.echange ? { y: g.ky * q.z, z: g.kz * q.y } : { y: g.ky * q.y, z: g.kz * q.z };
}

/**
 * La même pièce d'acier, au même endroit, décrite dans un repère DIRECT.
 *
 * Le modèle décrit la seconde cornière d'une paire en MIROIR de la première :
 * son repère est indirect, commode pour l'assembler, trompeur pour la fabriquer.
 * Un plan ou un fichier machine qui lit ses cotes telles quelles décrit la
 * première cornière, pas elle. Lue depuis l'autre about, elle retrouve un repère
 * direct sans qu'un trou ait bougé : c'est cette barre-là qu'on débite.
 */
export function aLEndroit(m: Member): Member {
  if (!m.mirrored) return m;
  let e = ENDROITS.get(m);
  if (!e) {
    const L = distance(m.start, m.end);
    e = {
      ...m,
      mirrored: false,
      start: m.end,
      end: m.start,
      cutStart: m.cutEnd,
      cutEnd: m.cutStart,
      holes: m.holes.map((h) => ({ ...h, s: L - h.s })).reverse(),
      notches: m.notches.map((n) => ({ ...n, s0: L - n.s1, s1: L - n.s0 })).reverse(),
      ...(m.fentes
        ? { fentes: m.fentes.map((f) => ({ ...f, about: f.about === 'origine' ? ('extremite' as const) : ('origine' as const) })).reverse() }
        : {}),
    };
    ENDROITS.set(m, e);
  }
  return e;
}

const ENDROITS = new WeakMap<Member, Member>();
