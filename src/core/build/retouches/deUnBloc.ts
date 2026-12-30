import { memberFrame, type CutPlane, type Member, type MemberRole } from '../../geometry/member';
import { distance, dot, sub, type Vec3 } from '../../math/vec3';
import { tourner, transporter } from './barres';

/**
 * LE BÂTIMENT DÉPLACÉ D'UN BLOC, reconnu à ses pièces : presque toutes celles qui portent les
 * autres ont suivi le même mouvement.
 */

/** Ce qui porte les autres : le reste du bâtiment les suit de lui-même. */
export const PORTEUSES: ReadonlySet<MemberRole> = new Set<MemberRole>(['poteau', 'traverse', 'membrure-sup', 'membrure-inf', 'panne', 'lisse', 'potelet']);
/** Part des porteuses qui doit suivre le même mouvement : une pièce retouchée ensuite n'y change rien. */
export const PART = 0.8;
/** Écart toléré entre une pièce et le mouvement du bloc (mm). */
export const ECART = 1;
/** Pièces sur lesquelles on cherche le mouvement : l'une d'elles a pu être retouchée seule. */
export const ESSAIS = 7;

/** Une pièce, avant et après, dont presque toutes les autres ont suivi le mouvement. */
export type Temoin = readonly [avant: Member, apres: Member];

/** Celle du bâtiment déplacé d'un bloc ; `null` s'il est resté chez lui. */
export function temoinDuBloc(avant: readonly Member[], apres: ReadonlyMap<string, Member>): Temoin | null {
  const paires = avant.flatMap((m): [Member, Member][] => {
    const x = PORTEUSES.has(m.role) ? apres.get(m.id) : undefined;
    return x ? [[m, x]] : [];
  });
  const parties = paires.filter(([m, x]) => distance(m.start, x.start) >= ECART || distance(m.end, x.end) >= ECART);
  const assez = PART * paires.length;
  if (parties.length === 0 || parties.length < assez) return null;
  for (let i = 0; i < ESSAIS; i++) {
    const [o, b] = parties[Math.floor((i * parties.length) / ESSAIS)] as [Member, Member];
    const suivie = ([m, x]: readonly [Member, Member]): boolean => distance(transporter(o, b, m.start), x.start) < ECART && distance(transporter(o, b, m.end), x.end) < ECART;
    if (parties.filter(suivie).length >= assez) return [o, b];
  }
  return null;
}

/** Une direction du bâtiment déplacé, telle qu'elle était quand il se tenait sur ses files. */
export const surSesFiles = (bloc: Temoin | null, d: Vec3): Vec3 => (bloc ? tourner(bloc[1], bloc[0], d) : d);

/** Plus loin que cela de sa place dans le bâtiment, une pièce n'y est plus (mm). */
const CHEZ_ELLE = 0.01;

/**
 * Les barres que la main a changées DANS leur bâtiment, elle-même ou par une autre : déplacées
 * autrement que lui, coupées ailleurs, ou d'un autre profil. Mené d'un bloc, il garde ses pièces.
 */
export function changeesDansLeBloc(avant: readonly Member[], apres: ReadonlyMap<string, Member>, bloc: Temoin | null): Set<string> {
  const point = (q: Vec3): Vec3 => (bloc ? transporter(bloc[0], bloc[1], q) : q);
  const sens = (d: Vec3): Vec3 => (bloc ? tourner(bloc[0], bloc[1], d) : d);
  const memeCoupe = (a: CutPlane, b: CutPlane): boolean => Math.abs(dot(sub(point(a.point), b.point), b.normal)) < CHEZ_ELLE && distance(sens(a.normal), b.normal) < 1e-6;
  const pareille = (m: Member, x: Member): boolean =>
    x.profileId === m.profileId &&
    x.mirrored === m.mirrored &&
    distance(point(m.start), x.start) < CHEZ_ELLE &&
    distance(point(m.end), x.end) < CHEZ_ELLE &&
    distance(sens(memberFrame(m).az), memberFrame(x).az) < 1e-6 &&
    memeCoupe(m.cutStart, x.cutStart) &&
    memeCoupe(m.cutEnd, x.cutEnd);
  return new Set(
    avant.flatMap((m) => {
      const x = apres.get(m.id);
      return !x || (x === m && !bloc) || pareille(m, x) ? [] : [m.id];
    }),
  );
}
