import { getProfile } from '../catalog/index';
import type { Profile } from '../catalog/types';
import { memberFrame, squareCut, type Member } from '../geometry/member';
import { notch, type Notch } from '../geometry/notches';
import { add, dot, scale, sub, type Vec3 } from '../math/vec3';

/**
 * GRUGEAGES DES POUTRES DE REPRISE.
 *
 * Une barre libre — solive, poutre de reprise, chevêtre de plancher — qu'on fait
 * arriver sur une poutre en I, à fleur ou presque de son dessus, ne peut pas
 * être sciée d'équerre au point de travail : son about traverserait l'âme
 * porteuse, et ses semelles celles de la porteuse. Le détail d'atelier est
 * toujours le même :
 *  - l'about est ARRÊTÉ à la face de l'âme porteuse, moins un jeu de montage ;
 *  - la semelle (et le haut d'âme) qui entrerait dans la zone des semelles
 *    porteuses — semelle plus congé — est GRUGÉE, sur la longueur nécessaire
 *    pour dégager la semelle porteuse, jeu compris.
 *
 * Les barres générées par le modèle paramétrique ne sont pas concernées : leurs
 * assemblages (platines, échantignolles, plats soudés) sont conçus sans contact
 * de semelle à semelle, et l'emboîtement est vérifié par les tests. Seules les
 * barres libres, posées par l'utilisateur, arrivent n'importe où.
 *
 * ⚠ Les points de travail ne bougent pas : seul le plan de coupe recule, comme
 * pour tout ébout. Les abscisses de grugeage sont, comme celles des perçages,
 * mesurées depuis le point de travail d'origine.
 *
 * Domaine traité, refusé au-delà plutôt qu'approximé :
 *  - porteuse en I (IPE, HEA, HEB, HEM) ; une porteuse en U n'est pas grugée ;
 *  - barre libre en I ou en U ;
 *  - barre perpendiculaire à l'âme porteuse (à 2,5° près), âme à moins de 25°
 *    du plan de l'âme porteuse ;
 *  - grugeage moins profond que la demi-hauteur de la barre — au-delà, il
 *    trancherait la pièce : l'about est arrêté mais rien n'est grugé.
 */

/** Jeu de montage entre l'about et l'âme porteuse, et au-delà du bord de semelle (mm). */
export const JEU_GRUGEAGE = 10;
/** Pas d'arrondi des cotes de grugeage, vers le haut (mm) : le débiteur trace au 5 mm. */
const PAS = 5;
/** Barre perpendiculaire à l'âme porteuse : cosinus minimal (≈ 2,5°). */
const PERPENDICULAIRE = 0.999;
/** Âme de la barre dans le plan de l'âme porteuse : cosinus minimal (≈ 25°). */
const AMES_ALIGNEES = 0.9;

const arrondi = (v: number): number => Math.ceil(v / PAS - 1e-9) * PAS;

/** La pièce peut-elle recevoir un grugeage de semelle ? */
function grugeable(p: Profile): p is Profile & { tw: number; tf: number; r: number } {
  return p.shape === 'I' || p.shape === 'U';
}

/** Ce que l'about d'une barre libre rencontre, vu dans le repère de la porteuse. */
interface Appui {
  readonly porteuse: Member;
  readonly profil: Profile & { shape: 'I'; tw: number; tf: number; r: number };
  /** Côté de l'âme porteuse où se trouve le corps de la barre (±1, selon ay porteuse). */
  readonly cote: 1 | -1;
  /** Coordonnées du point d'about dans la section porteuse. */
  readonly y: number;
  readonly z: number;
}

/**
 * La porteuse sur laquelle arrive l'about, s'il y en a une.
 *
 * Le point d'about doit tomber DANS l'encombrement de la section porteuse,
 * entre ses points de travail. Si plusieurs barres conviennent (nœud), on
 * retient celle dont l'âme est la plus proche du point.
 */
function appuiDe(m: Member, bout: 'start' | 'end', candidates: readonly Member[]): Appui | null {
  const fm = memberFrame(m);
  const point = bout === 'start' ? m.start : m.end;
  // Direction qui part de l'about et entre dans la barre.
  const versLaBarre = bout === 'start' ? fm.ax : scale(fm.ax, -1);
  let meilleur: Appui | null = null;

  for (const s of candidates) {
    if (s.id === m.id) continue;
    const ps = getProfile(s.profileId);
    if (ps.shape !== 'I') continue;
    const fs = memberFrame(s);
    if (Math.abs(dot(fm.ax, fs.ay)) < PERPENDICULAIRE) continue;
    if (Math.abs(dot(fm.az, fs.az)) < AMES_ALIGNEES) continue;
    const d = sub(point, s.start);
    const sAxe = dot(d, fs.ax);
    if (sAxe < 0 || sAxe > Math.hypot(s.end.x - s.start.x, s.end.y - s.start.y, s.end.z - s.start.z)) continue;
    const y = dot(d, fs.ay);
    const z = dot(d, fs.az);
    if (Math.abs(y) > ps.b / 2 + 1 || Math.abs(z) > ps.h / 2) continue;
    if (meilleur && Math.abs(meilleur.y) <= Math.abs(y)) continue;
    meilleur = {
      porteuse: s,
      profil: ps as Appui['profil'],
      cote: dot(versLaBarre, fs.ay) > 0 ? 1 : -1,
      y,
      z,
    };
  }
  return meilleur;
}

/** Une barre libre, éboutée et grugée là où elle arrive sur une poutre en I. */
export function grugerSurPorteuses(m: Member, candidates: readonly Member[]): Member {
  const pm = getProfile(m.profileId);
  if (!grugeable(pm)) return m;
  const fm = memberFrame(m);
  const longueur = Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z);

  let resultat: Member = m;
  const grugeages: Notch[] = [...m.notches];

  for (const bout of ['start', 'end'] as const) {
    const a = appuiDe(m, bout, candidates);
    if (!a) continue;
    const ps = a.profil;
    const fs = memberFrame(a.porteuse);
    const point = bout === 'start' ? m.start : m.end;

    /*
     * About : à la face de l'âme porteuse plus le jeu, du côté de la barre. Un
     * point d'about déjà plus loin (posé contre le bord de semelle) est gardé :
     * on ne rallonge jamais une barre au-delà de ce que l'utilisateur a tracé.
     */
    const face = ps.tw / 2 + JEU_GRUGEAGE;
    const distance = Math.max(face, a.cote * a.y);
    const coupe: Vec3 = add(point, scale(fs.ay, a.cote * distance - a.y));
    const sCoupe = dot(sub(coupe, m.start), fm.ax);
    resultat = {
      ...resultat,
      ...(bout === 'start'
        ? { cutStart: squareCut(coupe, fm.ax, -1) }
        : { cutEnd: squareCut(coupe, fm.ax, 1) }),
    };

    // Longueur à dégager : jusqu'au bord de semelle porteuse, plus le jeu.
    const long = arrondi(ps.b / 2 + JEU_GRUGEAGE - distance);
    if (long <= 0) continue;

    /*
     * Profondeur : tout ce qui, dans la section de la barre, monte au-dessus du
     * dessous de semelle porteuse moins son congé. On prend le rectangle
     * englobant de la barre, incliné s'il le faut — une âme non alignée fait
     * monter un bord de semelle plus haut que l'autre.
     */
    const c = dot(fm.az, fs.az);
    const devers = Math.abs(dot(fm.ay, fs.az)) * (pm.b / 2);
    const limite = ps.h / 2 - ps.tf - ps.r;
    for (const fibre of [1, -1] as const) {
      // Dépassement de la barre au-delà de la zone libre, côté semelle `fibre` de la porteuse.
      const depasse = fibre * a.z + devers + (Math.abs(c) * pm.h) / 2 - limite;
      if (depasse <= 0) continue;
      const profondeur = arrondi(depasse / Math.abs(c));
      if (profondeur >= pm.h / 2) continue; // trancherait la barre
      // La semelle porteuse « haute » correspond à la fibre sup de la barre si leurs hauteurs sont de même sens.
      const side = fibre * c > 0 ? 'sup' : 'inf';
      const [s0, s1] = bout === 'start' ? [sCoupe, sCoupe + long] : [sCoupe - long, sCoupe];
      if (s0 < 0 || s1 > longueur) continue;
      grugeages.push(notch(s0, s1, profondeur, side, `grugeage sur ${a.porteuse.position || a.porteuse.id}`));
    }
  }

  return grugeages.length === m.notches.length && resultat === m ? m : { ...resultat, notches: grugeages };
}

/** Toutes les barres libres, grugées sur les poutres en I qu'elles rejoignent. */
export function grugerLesBarresLibres(libres: readonly Member[], toutes: readonly Member[]): Member[] {
  return libres.map((m) => grugerSurPorteuses(m, toutes));
}
