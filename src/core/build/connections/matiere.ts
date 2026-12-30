import { getProfile } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import { contourDeTrou, type Hole } from '../../geometry/holes';
import { fibreAbscissa, memberFrame, type Member } from '../../geometry/member';
import type { Notch, NotchSide } from '../../geometry/notches';
import { paroiDuTrou, paroisTraversees, type Paroi } from '../../geometry/parois';
import { contient } from '../../geometry/polygone';
import { sectionOutline, type Pt2 } from '../../geometry/section';
import type { PlateHole } from '../types';

/**
 * UN TROU TROUVE-T-IL DU MÉTAL, là où il est percé ? Et son tour n'entame-t-il pas un bord ?
 *
 * Le générateur perce où il a posé de la matière. La main, elle, tire un trou, amincit une
 * semelle ou recoupe une tôle, et le trou n'a plus rien à percer.
 */
type TrouEnBarre = Pick<Hole, 's' | 'at' | 'd' | 'through'>;

/** Plus épais, le foret ne traverse pas une paroi : il part dans la longueur de l'âme (mm). */
const PAROI_MAXI = 80;
/** Points essayés sur le tour d'un trou. */
const TOUR = 16;
/**
 * Au bord à cela près, un trou est dehors, et ne mord pas (mm). ⚠ Percé à cent vingt millimètres pile
 * dans une cornière qui en fait autant, il y était ou non selon l'angle dont on avait tourné le bâtiment.
 */
const POUSSIERE = 1e-3;

const epaisseur = ([de, a]: Paroi): number => a - de;
const fixeDe = (h: TrouEnBarre): number => (h.through === 'z' ? h.at.y : h.at.z);

/** Le centre du trou est dans une paroi de la barre, entre ses deux coupes et hors de ses grugeages. */
export function perceLaBarre(m: Member, h: TrouEnBarre): boolean {
  const paroi = paroiDuTrou(getProfile(m.profileId), h);
  return paroi !== null && epaisseur(paroi) <= PAROI_MAXI && resteDuMetal(m, h, paroi, h.s, fixeDe(h));
}

/** Percé dans la barre, il en entame un bord : la rive d'une semelle, un about, un grugeage, ou le congé de l'âme. */
export function mordSurLaBarre(m: Member, h: TrouEnBarre): boolean {
  const profil = getProfile(m.profileId);
  const paroi = paroiDuTrou(profil, h);
  if (!paroi) return false;
  const r = h.d / 2 - 2 * POUSSIERE;
  for (let k = 0; k < TOUR; k++) {
    const a = (2 * Math.PI * k) / TOUR;
    const fixe = fixeDe(h) + r * Math.sin(a);
    const suite = paroisTraversees(profil, h.through, fixe).find((q) => q[0] - paroi[1] < r && paroi[0] - q[1] < r);
    // Plus épaisse tout à coup, la paroi tourne : le foret entre dans le congé, ou dans la paroi voisine.
    if (!suite || epaisseur(suite) > 1.5 * epaisseur(paroi) + 1 || !resteDuMetal(m, h, paroi, h.s + r * Math.cos(a), fixe)) return true;
  }
  return false;
}

/** À cette abscisse, la fibre du milieu de la paroi n'est ni sciée ni grugée. */
function resteDuMetal(m: Member, { through }: TrouEnBarre, [de, a]: Paroi, s: number, fixe: number): boolean {
  const milieu = (de + a) / 2;
  const q = through === 'z' ? { y: fixe, z: milieu } : { y: milieu, z: fixe };
  const f = memberFrame(m);
  if (s < fibreAbscissa(f, m.start, m.cutStart, q) + POUSSIERE || s > fibreAbscissa(f, m.start, m.cutEnd, q) - POUSSIERE) return false;
  return !m.notches.some((n) => s > n.s0 - POUSSIERE && s < n.s1 + POUSSIERE && emportee(getProfile(m.profileId), n, q));
}

/** Vers le dehors, depuis la fibre qu'entame un grugeage. */
const DEHORS: Readonly<Record<NotchSide, Pt2>> = { sup: { y: 0, z: 1 }, inf: { y: 0, z: -1 }, droite: { y: 1, z: 0 }, gauche: { y: -1, z: 0 } };

function emportee(profil: Profile, n: Notch, q: Pt2): boolean {
  const u = DEHORS[n.side];
  const vers = (x: Pt2): number => u.y * x.y + u.z * x.z;
  return vers(q) > Math.max(...sectionOutline(profil, 1).outer.map(vers)) - n.depth;
}

/** Le centre du trou est dans le contour de la tôle. */
export const perceLaTole = (contour: readonly Pt2[], { at }: Pick<PlateHole, 'at'>): boolean => contourDeTrou({ at, d: 2 * POUSSIERE }, 8).every((q) => contient(contour, q));

/** Percé dans la tôle, il en entame le bord. */
export function mordSurLaTole(contour: readonly Pt2[], h: PlateHole): boolean {
  const moins = (v: number): number => v - 4 * POUSSIERE;
  const serre = { ...h, d: moins(h.d), ...(h.oblong ? { oblong: { ...h.oblong, longueur: moins(h.oblong.longueur) } } : {}) };
  return !contourDeTrou(serre, TOUR).every((q) => contient(contour, q));
}
