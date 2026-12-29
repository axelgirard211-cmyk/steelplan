import { barresAssemblees, type Assemblees } from '../analysis/retouches';
import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import { getProfile } from '../catalog/index';
import type { Member, MemberRole } from '../geometry/member';
import { add, distance, dot, scale, sub, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { SANS_RETOUCHE_3D } from '../model/retouches3d';

/**
 * CE QUI NE TIENT PLUS À RIEN.
 *
 * Panne, lisse, potelet, chevêtre, diagonale : chacun se calcule tenu à ses deux bouts. ⚠ Le
 * portique qui les portait effacé, ses pannes gardaient leur taux, un bout dans le vide, et la
 * liste des pièces à reprendre n'en disait rien.
 */
export interface BoutsLibres {
  readonly barre: Member;
  readonly bouts: 1 | 2;
}

/** Ce qui peut tenir le bout d'une barre, selon ce qu'elle est. Une barre libre porte ce qu'on y attache. */
const PORTEURS: Partial<Record<MemberRole, readonly MemberRole[]>> = {
  panne: ['traverse', 'membrure-sup', 'membrure-inf', 'console', 'poteau', 'libre'],
  lisse: ['poteau', 'potelet', 'chevetre', 'traverse', 'libre'],
  potelet: ['traverse', 'membrure-sup', 'membrure-inf', 'console', 'poteau', 'libre'],
  chevetre: ['lisse', 'chevetre', 'poteau', 'potelet', 'traverse', 'panne', 'libre'],
  contreventement: ['poteau', 'potelet', 'traverse', 'membrure-sup', 'membrure-inf', 'console', 'libre'],
};
/** Petites pièces par lesquelles une barre s'attache à une autre. */
const ATTACHES: readonly MemberRole[] = ['attache', 'equerre'];

/** Une barre est tenue d'un bout si ce qui la porte la croise dans ce quart de sa longueur : une panne déborde du pignon. */
const PRES_DU_BOUT = 0.25;
/** Un montant reçoit des lisses sur toute sa hauteur : celle qui le tient est à sa tête (mm). */
const A_LA_TETE = 300;
/** Un pied plus bas que cela pose au sol (mm). */
const AU_SOL = 500;
/** Au-delà des deux profils, ce qui sépare encore deux barres que l'on destine l'une à l'autre (mm). */
const JEU = 200;

export interface AppuisDefaits {
  /** Un bout, ou les deux, ne tient plus à rien. */
  readonly laches: BoutsLibres[];
  /** Ce bout n'est tenu que par une barre qui n'est pas un appui : une panne coupée, puis éclissée. */
  readonly aboutees: Member[];
  /** Une barre qui la porterait passe là, sans que rien ne les assemble. */
  readonly aAssembler: Member[];
}

/** Les barres secondaires dont un bout n'a pas d'appui : perdu, ou jamais dessiné. */
export function boutsLibres(model: StructuralModel, assemblees: Assemblees): AppuisDefaits {
  const barres = new Map(model.members.map((m) => [m.id, m]));
  const laches: BoutsLibres[] = [];
  const aboutees: Member[] = [];
  const aAssembler: Member[] = [];
  for (const m of model.members) {
    const porteurs = PORTEURS[m.role];
    if (!porteurs) continue;
    const l = distance(m.start, m.end);
    const debout = Math.abs(m.end.z - m.start.z) > 0.7 * l;
    const portee = m.role === 'chevetre' && debout ? A_LA_TETE : PRES_DU_BOUT * l;
    const auBout = (s: number, bout: 'start' | 'end'): boolean => (bout === 'start' ? s <= portee : s >= l - portee);
    const porte = (x: Member): boolean => porteurs.includes(x.role);

    /** Ce qui la tient, à travers son attache quand elle en a une ; et ce qui la prolonge, qui n'est pas un appui. */
    const tenue = [...(assemblees.get(m.id) ?? [])].flatMap((id) => {
      const x = barres.get(id);
      if (!x) return [];
      const attache = ATTACHES.includes(x.role);
      const appui = attache ? [...(assemblees.get(id) ?? [])].some((y) => y !== m.id && porte(barres.get(y) ?? m)) : porte(x);
      return appui || (!attache && paralleles(m, x)) ? [{ appui, s: approche(m, x).s }] : [];
    });
    const appuye = (bout: 'start' | 'end'): boolean => tenue.some((x) => x.appui && auBout(x.s, bout));
    const aboutee = (bout: 'start' | 'end'): boolean => tenue.some((x) => !x.appui && auBout(x.s, bout));
    const libres = (['start', 'end'] as const).filter((bout) => !appuye(bout) && !(debout && m[bout].z < AU_SOL));
    if (libres.length === 0) continue;

    const toutPres = (bout: 'start' | 'end'): boolean =>
      model.members.some((x) => {
        // ⚠ Le linteau et le bout de lisse resté à côté se longent : aucun des deux ne porte l'autre.
        if (x === m || !porte(x) || paralleles(m, x)) return false;
        const { s, ecart } = approche(m, x);
        return auBout(s, bout) && ecart < demi(m) + demi(x) + JEU;
      });
    const enLAir = libres.filter((bout) => !aboutee(bout) && !toutPres(bout));
    if (enLAir.length > 0) laches.push({ barre: m, bouts: enLAir.length as 1 | 2 });
    else (libres.some(aboutee) ? aboutees : aAssembler).push(m);
  }
  return { laches, aboutees, aAssembler };
}

/** Le modèle sans ces barres : ce qui ne tient à rien ne porte rien, et ne maintient personne. */
export function sansLesLachees(model: StructuralModel, laches: readonly BoutsLibres[]): StructuralModel {
  if (laches.length === 0) return model;
  const parties = new Map(laches.map(({ barre }) => [barre.id, barre]));
  return {
    ...model,
    members: model.members.filter((m) => !parties.has(m.id)),
    // ⚠ Le calcul compare à ce que posait le générateur : elles y restent, et leurs voisines prennent leur part.
    origines: new Map([...parties, ...model.origines]),
  };
}

/**
 * Celles que la main a laissées à assembler.
 *
 * ⚠ Le générateur en laisse lui-même quelques-unes — un potelet sous une ferme n'a pas
 * d'attache de tête. Les annoncer au premier geste, ce serait en accuser ce geste.
 */
export function aAssemblerDepuisLaMain(p: ProjectParams, barres: readonly Member[]): Member[] {
  if (barres.length === 0) return [];
  const genere = buildProject({ ...p, freeMembers: [], retouches3d: SANS_RETOUCHE_3D });
  const deja = new Set(boutsLibres(genere, barresAssemblees(genere)).aAssembler.map((m) => m.id));
  return barres.filter((m) => !deja.has(m.id));
}

const demi = (m: Member): number => {
  const p = getProfile(m.profileId);
  return Math.max(p.h, p.b) / 2;
};

/** À moins de vingt degrés l'une de l'autre. */
const paralleles = (a: Member, b: Member): boolean => {
  const [u, v] = [sub(a.end, a.start), sub(b.end, b.start)];
  return Math.abs(dot(u, v)) > 0.94 * Math.sqrt(dot(u, u) * dot(v, v));
};

/** Où deux barres passent au plus près : l'abscisse sur la première, et ce qui les sépare (mm). */
function approche(a: Member, b: Member): { readonly s: number; readonly ecart: number } {
  const [u, v, w] = [sub(a.end, a.start), sub(b.end, b.start), sub(a.start, b.start)];
  const [uu, uv, vv, uw, vw] = [dot(u, u), dot(u, v), dot(v, v), dot(u, w), dot(v, w)];
  const borne = (t: number): number => Math.max(0, Math.min(1, t));
  const d = uu * vv - uv * uv;
  // Parallèles : partout au même écart, le bout de l'une décide.
  let s = d > 1e-9 * uu * vv ? borne((uv * vw - vv * uw) / d) : 0;
  const t = borne((uv * s + vw) / vv);
  s = borne((uv * t - uw) / uu);
  const [p, q]: [Vec3, Vec3] = [add(a.start, scale(u, s)), add(b.start, scale(v, t))];
  return { s: s * Math.sqrt(uu), ecart: distance(p, q) };
}
