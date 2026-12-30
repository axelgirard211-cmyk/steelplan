import { buildProject } from '../build/buildProject';
import { ECART, ESSAIS, PART, PORTEUSES } from '../build/retouches/deUnBloc';
import type { StructuralModel } from '../build/types';
import type { Member } from '../geometry/member';
import { distance, scale, sub, v3, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { estAjoutee } from '../model/retouches3d';
import { sansEffet, type Retouche } from './carnet';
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

const BLOCS = new WeakMap<StructuralModel, { readonly p: ProjectParams; readonly bloc: Bloc | null }>();

export function blocDeplace(p: ProjectParams, m: StructuralModel): Bloc | null {
  let su = BLOCS.get(m);
  // ⚠ Le même modèle se vérifie aussi sous d'autres charges, qui n'ont pas changé une seule pièce.
  if (su?.p !== p) BLOCS.set(m, (su = { p, bloc: chercher(p, m) }));
  return su.bloc;
}

/** La charpente sur ses files, et le projet qui l'y pose : ceux qu'on a reçus, sauf déplacée d'un bloc. */
export const surSesFiles = (p: ProjectParams, m: StructuralModel): Pick<Bloc, 'projet' | 'modele'> => blocDeplace(p, m) ?? { projet: p, modele: m };

/**
 * Ce projet, réglé sur ses files, là où est son bâtiment ; `null` si aucune pièce n'y a bougé, n'y est
 * venue ni n'en est partie : ses retouches le mènent déjà.
 *
 * ⚠ Une retouche dit de combien une pièce s'écarte de la place que lui donne le générateur. Tourné
 * d'un quart de tour, puis élargi de deux mètres, le bâtiment s'ouvrait : ses pièces s'écartaient
 * toujours d'autant, mais d'une autre place, et la travée ajoutée restait où elle aurait été sans lui.
 */
export function ramener({ mouvement, modele }: Bloc, q: ProjectParams): Retouche | null {
  const n = buildProject(q);
  return memesPlaces(modele, n) ? null : deplacer(q, n, piecesDe(n), mouvement);
}

/** Les retouches de ce bâtiment quand ses paramètres deviennent ceux de `apres` ; `null` si elles n'ont pas à changer. */
export function suivreLeBloc(p: ProjectParams, m: StructuralModel, apres: ProjectParams): Retouche | null {
  const bloc = blocDeplace(p, m);
  if (!bloc) return null;
  const { freeMembers, retouches3d } = bloc.projet;
  return ramener(bloc, { ...apres, freeMembers, retouches3d });
}

/** Une commande menée sur la charpente remise sur ses files, puis ramenée là où est le bâtiment. */
export function dansLeBloc(p: ProjectParams, m: StructuralModel, commande: (q: ProjectParams, n: StructuralModel) => Retouche): Retouche {
  const bloc = blocDeplace(p, m);
  if (!bloc) return commande(p, m);
  const r = commande(bloc.projet, bloc.modele);
  if (sansEffet(bloc.projet, r)) return { freeMembers: p.freeMembers, retouches3d: p.retouches3d };
  const q = { ...bloc.projet, ...r };
  const n = buildProject(q);
  return { ...r, ...deplacer(q, n, piecesDe(n), bloc.mouvement) };
}

/** Prendre ces pièces, est-ce prendre le bâtiment ? Oui dès que s'y trouvent presque toutes celles qui portent les autres. */
export function estLeBatiment(m: StructuralModel, pieces: Iterable<string>): boolean {
  const porteuses = porteusesDe(m);
  const prises = new Set(pieces);
  return porteuses.length > 0 && porteuses.filter((b) => prises.has(b.id)).length >= PART * porteuses.length;
}

/** Un calcul qui change les paramètres, mené sur la charpente remise sur ses files ; et le projet qu'il rend, là où elle était. */
export function commeSurSesFiles<R extends { readonly projet: ProjectParams }>(p: ProjectParams, calcul: (q: ProjectParams) => R): R {
  const bloc = blocDeplace(p, buildProject(p));
  if (!bloc) return calcul(p);
  const r = calcul(bloc.projet);
  const { freeMembers, retouches3d } = ramener(bloc, r.projet) ?? p;
  return { ...r, projet: { ...r.projet, freeMembers, retouches3d } };
}

const memesPlaces = (a: StructuralModel, b: StructuralModel): boolean => JSON.stringify(placesDe(a)) === JSON.stringify(placesDe(b));
const placesDe = ({ members, haunches, plates }: StructuralModel): unknown[] => [
  members.map((x) => [x.id, x.start, x.end, x.up, x.mirrored]),
  haunches.map((h) => [h.id, h.root, h.tip, h.down]),
  plates.map((x) => [x.id, x.origin, x.u, x.v]),
];

function chercher(p: ProjectParams, m: StructuralModel): Bloc | null {
  const porteuses = porteusesDe(m);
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

const porteusesDe = (m: StructuralModel): Member[] => m.members.filter((b) => PORTEUSES.has(b.role) && !estAjoutee(b.id));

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
