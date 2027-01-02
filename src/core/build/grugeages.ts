import { getProfile } from '../catalog/index';
import type { IProfile, UProfile } from '../catalog/types';
import { BOUTS, coupeDroite, lireCoupe, poserCoupe, sortant, type Bout } from '../geometry/coupeDAbout';
import { memberFrame, type Member, type MemberFrame } from '../geometry/member';
import { notch, type Notch } from '../geometry/notches';
import { add, distance, dot, scale, sub, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { grugeage, PREFIXE, type RetoucheDeBarre } from '../model/retouches3d';

/**
 * GRUGEAGES DES BARRES AJOUTÉES.
 *
 * Une solive, une poutre de reprise, un chevêtre de plancher qu'on fait arriver sur
 * une poutre en I ne se scie pas d'équerre au point de travail : son about traverserait
 * l'âme de la porteuse, et ses semelles celles de la porteuse. À l'atelier :
 *  - l'about s'ARRÊTE à la face de l'âme, moins un jeu de montage ;
 *  - la semelle, et le haut d'âme, qui entreraient dans la semelle porteuse ou son
 *    congé sont GRUGÉS sur la longueur qui les dégage, jeu compris.
 *
 * Les barres du générateur n'en ont pas besoin : leurs assemblages évitent tout contact
 * de semelle à semelle. Une barre ajoutée à qui la main a donné un rôle — panne,
 * traverse — reçoit ces assemblages-là, et n'est pas grugée non plus.
 *
 * ⚠ Les points de travail ne bougent pas : seul le plan de coupe recule. Ce recul se
 * recalcule à chaque construction, et ne s'écrit nulle part (`Member.arretes`).
 *
 * LA MAIN PASSE AVANT : sa coupe d'équerre garde sa longueur, et seule la semelle est
 * grugée ; un about coupé de biais est laissé ; une semelle déjà grugée à la main ne
 * l'est pas deux fois ; et `sansGrugeage` laisse la barre comme elle est tracée.
 *
 * Domaine traité, laissé tel quel au-delà plutôt qu'approché :
 *  - porteuse en I, barre ajoutée en I ou en U ;
 *  - barre perpendiculaire à l'âme porteuse à 2,5° près, les deux âmes à 25° près ;
 *  - grugeage moins profond que la demi-hauteur de la barre : plus profond, il la
 *    trancherait. L'about est alors arrêté, et rien n'est grugé.
 */

/** Jeu entre l'about et l'âme porteuse, et au-delà du bord de semelle (mm). */
export const JEU_GRUGEAGE = 10;
/** Pas d'arrondi des cotes, vers le haut (mm) : le débiteur trace au 5 mm. */
const PAS = 5;
/** Ce que laissent deux arrondis, dans un bâtiment tourné (mm). */
const POUSSIERE = 0.01;
/** Cosinus minimal entre la barre et la normale à l'âme porteuse (≈ 2,5°). */
const PERPENDICULAIRE = 0.999;
/** Cosinus minimal entre les hauteurs des deux profils (≈ 25°). */
const AMES_ALIGNEES = 0.9;

const arrondi = (v: number): number => Math.ceil((v - POUSSIERE) / PAS) * PAS;

interface Porteuse {
  readonly m: Member;
  readonly f: MemberFrame;
  readonly pr: IProfile;
  readonly l: number;
}

/** Ce que l'about rencontre, dans la section de sa porteuse. */
interface Appui {
  readonly sur: Porteuse;
  /** Côté de l'âme où se trouve le corps de la barre, selon la largeur de la porteuse. */
  readonly cote: 1 | -1;
  readonly y: number;
  readonly z: number;
}

const enPorteuse = (m: Member): Porteuse | null => {
  const pr = getProfile(m.profileId);
  return pr.shape === 'I' ? { m, f: memberFrame(m), pr, l: distance(m.start, m.end) } : null;
};

const seGrugeSeule = (m: Member, r: RetoucheDeBarre | undefined): boolean =>
  m.role === 'libre' && !r?.sansGrugeage && ['I', 'U'].includes(getProfile(m.profileId).shape);

/** Où l'about tranche l'axe de la barre : au point de travail, ou à la coupe de la main. */
const aboutDe = (m: Member, f: MemberFrame, bout: Bout): Vec3 => add(m[bout], scale(f.ax, -sortant(bout) * lireCoupe(m, bout).retrait));

/** L'about arrive-t-il DANS la section de cette poutre, d'équerre sur son âme ? */
function arriveSur(f: MemberFrame, q: Vec3, bout: Bout, s: Porteuse): Appui | null {
  const d = sub(q, s.m.start);
  const x = dot(d, s.f.ax);
  if (x < -POUSSIERE || x > s.l + POUSSIERE) return null;
  const [y, z] = [dot(d, s.f.ay), dot(d, s.f.az)];
  if (Math.abs(y) > s.pr.b / 2 + 1 || Math.abs(z) > s.pr.h / 2) return null;
  const travers = dot(f.ax, s.f.ay);
  if (Math.abs(travers) < PERPENDICULAIRE || Math.abs(dot(f.az, s.f.az)) < AMES_ALIGNEES) return null;
  return { sur: s, cote: -sortant(bout) * travers > 0 ? 1 : -1, y, z };
}

/** Les barres ajoutées, chacune arrêtée et grugée contre la poutre en I où elle arrive. */
export function grugerLesAjoutees(p: ProjectParams, ajoutees: readonly Member[], ossature: readonly Member[]): readonly Member[] {
  const fiche = (m: Member): RetoucheDeBarre | undefined => p.retouches3d.barres[m.id];
  const rang = new Map(ajoutees.map((m, i) => [m.id, i]));
  const aGruger = new Set(ajoutees.filter((m) => seGrugeSeule(m, fiche(m))).map((m) => m.id));
  if (aGruger.size === 0) return ajoutees;
  const porteuses = [...ossature, ...ajoutees].flatMap((m) => enPorteuse(m) ?? []);

  /*
   * ⚠ Au coin de deux poutres, chacune arrive sur l'autre. La première tracée passe, et
   * l'autre se gruge contre elle : les gruger toutes deux laisserait un vide entre elles.
   */
  const cede = (m: Member, f: MemberFrame, s: Member): boolean => {
    if (!aGruger.has(s.id) || (rang.get(s.id) as number) < (rang.get(m.id) as number)) return false;
    const moi = enPorteuse(m);
    const fs = memberFrame(s);
    return moi !== null && BOUTS.some((b) => arriveSur(fs, aboutDe(s, fs, b), b, { ...moi, f }) !== null);
  };

  return ajoutees.map((m) => {
    if (!aGruger.has(m.id)) return m;
    const f = memberFrame(m);
    let out = m;
    for (const bout of BOUTS) {
      const q = aboutDe(m, f, bout);
      let appui: Appui | null = null;
      for (const s of porteuses) {
        if (s.m.id === m.id) continue;
        const a = arriveSur(f, q, bout, s);
        // À un nœud, celle dont l'âme est la plus proche ; à égalité, la première.
        if (a && (!appui || Math.abs(a.y) < Math.abs(appui.y) - POUSSIERE) && !cede(m, f, s.m)) appui = a;
      }
      if (appui) out = finir(out, f, bout, q, appui, fiche(m));
    }
    return out;
  });
}

function finir(m: Member, f: MemberFrame, bout: Bout, q: Vec3, a: Appui, r: RetoucheDeBarre | undefined): Member {
  const pr = getProfile(m.profileId) as IProfile | UProfile;
  const { pr: ps, f: fs, m: porteuse } = a.sur;
  const coupe = lireCoupe(m, bout);
  const droite = Math.abs(coupe.normale.x) > 1 - 1e-6;
  if (!droite) return m;
  const deLaMain = Math.abs(coupe.retrait) > POUSSIERE || (bout === 'start' ? r?.coupeDebut : r?.coupeFin) !== undefined;

  // Jamais rallongée : tracée jusqu'au bord de la semelle seulement, elle s'y arrête.
  const ici = a.cote * a.y;
  const face = ps.tw / 2;
  if (deLaMain && ici < face - 0.5) return m; // la main la fait entrer dans l'âme
  const depuisLAxe = deLaMain ? ici : Math.max(face + JEU_GRUGEAGE, ici);
  const recul = (depuisLAxe - ici) / Math.abs(dot(f.ax, fs.ay));
  const arretee: Member = deLaMain
    ? m
    : {
        ...m,
        [bout === 'start' ? 'cutStart' : 'cutEnd']: poserCoupe(f, m[bout], bout, { ...coupeDroite(bout), retrait: recul }),
        arretes: [...(m.arretes ?? []), bout],
      };

  const long = arrondi(ps.b / 2 + JEU_GRUGEAGE - depuisLAxe);
  if (long <= 0) return arretee;
  const l = distance(m.start, m.end);
  const s = dot(sub(q, m.start), f.ax) - sortant(bout) * recul;
  const [s0, s1] = bout === 'start' ? [s, s + long] : [s - long, s];
  if (bout === 'start' ? s1 > l : s0 < 0) return arretee; // plus long que la barre

  /*
   * Tout ce qui, dans la section de la barre, dépasse le dessous de la semelle porteuse
   * moins son congé. Une âme un peu inclinée fait monter un bord de semelle plus haut.
   */
  const c = dot(f.az, fs.az);
  const demi = (Math.abs(dot(f.ay, fs.az)) * pr.b + Math.abs(c) * pr.h) / 2;
  const libre = ps.h / 2 - ps.tf - ps.r;
  const faites = (r?.entailles ?? []).map((e) => grugeage(e, l));
  const grugeages: Notch[] = [];
  for (const sens of [1, -1] as const) {
    const depasse = sens * a.z + demi - libre;
    if (depasse <= POUSSIERE) continue;
    const profondeur = arrondi(depasse / Math.abs(c));
    if (profondeur >= pr.h / 2) continue;
    const cote = sens * c > 0 ? 'sup' : 'inf';
    if (faites.some((n) => n.side === cote && n.s0 < s1 && n.s1 > s0)) continue;
    grugeages.push(notch(s0, s1, profondeur, cote, `grugeage sur ${porteuse.position || porteuse.id.replace(PREFIXE.barre, '')}`));
  }
  return grugeages.length === 0 ? arretee : { ...arretee, notches: [...arretee.notches, ...grugeages] };
}
