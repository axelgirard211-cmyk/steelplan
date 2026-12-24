import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import type { Member, MemberRole } from '../geometry/member';
import { distance, scale, sub, v3, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { estAjoutee } from '../model/retouches3d';
import { piecesDe } from './lexique';
import { composer, enQuarts, rotation, translation, type Mouvement } from './mouvement';
import { deplacer } from './mouvoir';

/**
 * LA CHARPENTE DÉPLACÉE D'UN BLOC — tout prendre, puis déplacer ou tourner.
 *
 * Ses files, son sol, sa couverture et son bardage restent où les paramètres les placent.
 * ⚠ Le calcul lisait alors la panne de rive à vingt-trois mètres de son égout, et lui faisait
 * porter toute la toiture qui l'en séparait : un bâtiment vérifié passait à « 9 éléments à
 * reprendre » sans qu'une seule pièce ait changé.
 *
 * Ce qui se lit sur la toiture, les façades ou le sol — charges, appuis des tôles — se lit
 * donc sur la charpente remise sur ses files.
 */
export interface Bloc {
  /** Ce qui a écarté la charpente de ses files : une translation, une rotation à plat. */
  readonly mouvement: Mouvement;
  /** Ce qui l'y ramène. */
  readonly retour: Mouvement;
  /** La charpente remise sur ses files, ses autres retouches avec elle. */
  readonly projet: ProjectParams;
  readonly modele: StructuralModel;
}

/** Ce qui porte les autres : le reste du bâtiment les suit de lui-même. */
const PORTEUSES: ReadonlySet<MemberRole> = new Set<MemberRole>(['poteau', 'traverse', 'membrure-sup', 'membrure-inf', 'panne', 'lisse', 'potelet']);
/** Part des porteuses qui doit suivre le même mouvement : une pièce retouchée ensuite n'y change rien. */
const PART = 0.8;
/** Écart toléré entre une pièce et le mouvement du bloc (mm). */
const ECART = 1;
/** Pièces sur lesquelles on cherche le mouvement : l'une d'elles a pu être retouchée seule. */
const ESSAIS = 7;

const BLOCS = new WeakMap<StructuralModel, { readonly p: ProjectParams; readonly bloc: Bloc | null }>();

export function blocDeplace(p: ProjectParams, m: StructuralModel): Bloc | null {
  let su = BLOCS.get(m);
  // ⚠ Le même modèle se vérifie aussi sous d'autres charges, qui n'ont pas changé une seule pièce.
  if (su?.p !== p) BLOCS.set(m, (su = { p, bloc: chercher(p, m) }));
  return su.bloc;
}

/** La charpente sur ses files, et le projet qui l'y pose : ceux qu'on a reçus, sauf déplacée d'un bloc. */
export const surSesFiles = (p: ProjectParams, m: StructuralModel): Pick<Bloc, 'projet' | 'modele'> => blocDeplace(p, m) ?? { projet: p, modele: m };

function chercher(p: ProjectParams, m: StructuralModel): Bloc | null {
  const porteuses = m.members.filter((b) => PORTEUSES.has(b.role) && !estAjoutee(b.id));
  const parties = porteuses.flatMap((b): [Member, Member][] => {
    const o = m.origines.get(b.id);
    return o && !tient([o, b], SUR_PLACE) ? [[o, b]] : [];
  });
  if (parties.length === 0 || parties.length < PART * porteuses.length) return null;

  for (let i = 0; i < ESSAIS; i++) {
    const t = mouvementDe(parties[Math.floor((i * parties.length) / ESSAIS)] as [Member, Member]);
    if (!t || parties.filter((x) => tient(x, t.aller)).length < PART * porteuses.length) continue;
    const projet = { ...p, ...deplacer(p, m, piecesDe(m), t.retour) };
    const modele = buildProject(projet);
    // ⚠ Les taux se lisent par pièce et par repère : ceux d'une autre charpente ne diraient rien de celle-ci.
    return memesPieces(m, modele) ? { mouvement: t.aller, retour: t.retour, projet, modele } : null;
  }
  return null;
}

const SUR_PLACE = translation(v3(0, 0, 0));

const tient = ([o, b]: readonly [Member, Member], t: Mouvement): boolean =>
  distance(t.point(o.start), b.start) < ECART && distance(t.point(o.end), b.end) < ECART;

/** Le mouvement à plat qui mène une barre de sa place d'origine à la sienne, et celui qui l'en ramène. */
function mouvementDe([o, b]: readonly [Member, Member]): { readonly aller: Mouvement; readonly retour: Mouvement } | null {
  const [u, v] = [sub(o.end, o.start), sub(b.end, b.start)];
  if (Math.abs(u.z - v.z) > ECART) return null; // couchée ou redressée : son poids ne la charge plus pareil
  const debout = Math.hypot(u.x, u.y) < 100;
  const degres = debout ? 0 : enQuarts((Math.atan2(u.x * v.y - u.y * v.x, u.x * v.x + u.y * v.y) * 180) / Math.PI);
  const tour = (d: number): Mouvement => (d === 0 ? SUR_PLACE : rotation(v3(0, 0, 0), v3(0, 0, 1), d));
  const pas: Vec3 = sub(b.start, tour(degres).point(o.start));
  return { aller: composer(tour(degres), translation(pas)), retour: composer(translation(scale(pas, -1)), tour(-degres)) };
}

const memesPieces = (a: StructuralModel, b: StructuralModel): boolean =>
  a.members.length === b.members.length &&
  a.plates.length === b.plates.length &&
  a.members.every((m, i) => m.id === b.members[i]?.id && m.mark === b.members[i]?.mark);
