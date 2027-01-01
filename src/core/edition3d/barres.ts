import { BOUTS, lireCoupe, type Bout, type CoupeDAbout } from '../geometry/coupeDAbout';
import { memberFrame, type Member, type MemberRole } from '../geometry/member';
import { add, cross, defaultUp, distance, dot, EX, EY, EZ, length, normalize, scale, sub, v3, type Vec3 } from '../math/vec3';
import type { FreeMember, ProjectParams } from '../model/project';
import { deportALaMain, redresser, tourner, transporter } from '../build/retouches/barres';
import { cleDAbout } from '../build/retouches/noeuds';
import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import { auNanometre, Carnet, nanometre, type Retouche } from './carnet';
import type { Mouvement } from './mouvement';

/**
 * ÉCRIRE UNE BARRE À SA NOUVELLE PLACE : dans sa ligne si la main l'a ajoutée,
 * en écarts à ce que pose le générateur sinon.
 */

/** Place d'une barre dans l'espace. */
export type Place = Pick<Member, 'start' | 'end' | 'up' | 'mirrored'>;

export const placeDe = (m: Member): Place => ({ start: m.start, end: m.end, up: memberFrame(m).az, mirrored: m.mirrored });

/** Où le mouvement mène la barre, ou un seul de ses abouts. */
export function mener(q: Place, t: Mouvement, bouts: ReadonlySet<Bout>): Place {
  const entiere = bouts.size === 2;
  const start = bouts.has('start') ? t.point(q.start) : q.start;
  const end = bouts.has('end') ? t.point(q.end) : q.end;
  return {
    start,
    end,
    up: entiere ? t.direction(q.up) : length(sub(end, start)) > 1 ? redresser(q.up, sub(end, start)) : q.up,
    mirrored: entiere && t.retourne ? !q.mirrored : q.mirrored,
  };
}

/** Écart qu'aucune main n'a voulu (mm). */
const POUSSIERE = 0.005;

/** Écrit la place d'une barre ; ce qui n'a pas bougé n'est pas réécrit. */
export function ecrireBarre(c: Carnet, p: ProjectParams, m: StructuralModel, id: string, vers: Place, bouts: ReadonlySet<Bout>): void {
  const libre = c.barres.lire(id);
  if (libre) {
    c.barres.poser(id, poserLibre(libre, vers));
    return;
  }
  const b = m.members.find((x) => x.id === id);
  if (!b) return;
  const r = c.lire('barres', id) ?? {};
  const o = m.origines.get(id) ?? b;
  /*
   * Un contreventement se tient par ses NŒUDS, un peu plus loin que ses abouts :
   * on déplace les premiers de ce dont se déplacent les seconds.
   */
  const noeud = b.role === 'contreventement';
  const deport = noeud ? v3(0, 0, 0) : deportALaMain(p, o.profileId, { ...o, ...vers, profileId: o.profileId }, r);
  // Emmenée puis ramenée, une barre n'a plus d'écart : ce que laissent deux arrondis n'en est pas un.
  const net = (d: Vec3): Vec3 => (length(d) < POUSSIERE ? v3(0, 0, 0) : auNanometre(d));
  const tendue = noeud ? noeudsDe(c, m, id) : null;
  const ecart = (bout: Bout, deja: Vec3 | undefined): Vec3 | undefined => {
    if (!bouts.has(bout)) return deja;
    if (!noeud) return net(sub(sub(vers[bout], deport), o[bout]));
    // ⚠ Tournée, une diagonale entraîne ses nœuds plus loin que ses abouts.
    const la = bouts.size === 2 ? tendue?.[bout === 'start' ? 0 : 1] : undefined;
    return net(add(deja ?? v3(0, 0, 0), la ? sub(transporter(b, { ...b, ...vers }, la), la) : sub(vers[bout], b[bout])));
  };
  /*
   * Redressée sur son nouvel axe comme le ferait le générateur, elle n'a pas de hauteur à elle : elle
   * suivra encore la pente. ⚠ Une même place s'écrit d'une seule façon, d'où qu'elle vienne : dans un
   * bâtiment tourné, puis ramené, l'échantignolle retournée ne suivait plus sa traverse.
   */
  const commeNee = dot(redresser(memberFrame(o).az, sub(vers.end, vers.start)), normalize(vers.up)) > 1 - 1e-9;
  c.completer('barres', id, {
    debut: ecart('start', r.debut),
    fin: ecart('end', r.fin),
    // Le tube d'une maille se tourne comme elle : il n'a pas d'autre sens à lui.
    ...(noeud ? {} : { haut: commeNee ? undefined : normalize(vers.up), miroir: vers.mirrored !== b.mirrored ? (r.miroir ? undefined : true) : r.miroir }),
  });
}

/** Les nœuds d'une diagonale du générateur : où ses pièces les ont menés, et l'écart que la main y ajoute. */
export function noeudsDe(c: Carnet, m: StructuralModel, id: string): readonly [Vec3, Vec3] | null {
  const n = m.noeuds.get(id);
  if (!n) return null;
  const r = c.lire('barres', id);
  return [r?.debut ? add(n[0], r.debut) : n[0], r?.fin ? add(n[1], r.fin) : n[1]];
}

/**
 * La place d'une barre, moins ce qu'y reprennent les nœuds qui partent avec elle : `partie` dit
 * quelles pièces s'en vont.
 *
 * ⚠ Ils le reprendront là-bas. Écrit dans la retouche, leur rattrapage y restait : la traverse
 * avancée de trente-sept millimètres pour joindre sa voisine les gardait une fois celle-ci rendue.
 */
export function sansSesNoeuds(p: ProjectParams, c: Carnet, m: StructuralModel, b: Member, partie: (id: string) => boolean): Place {
  const ici = placeDe(b);
  const o = m.origines.get(b.id);
  if (!o) return ici;
  const r = c.lire('barres', b.id) ?? {};
  const deport = deportALaMain(p, o.profileId, { ...o, ...ici, profileId: o.profileId }, r);
  const nu = (bout: Bout, ecart: Vec3 | undefined): Vec3 => {
    const avec = m.clos.get(cleDAbout(b.id, bout));
    return avec !== undefined && partie(avec) ? add(add(o[bout], ecart ?? NUL), deport) : b[bout];
  };
  return { ...ici, start: nu('start', r.debut), end: nu('end', r.fin) };
}

/** Une barre ajoutée, menée à cette place. */
export function poserLibre(m: FreeMember, vers: Place): FreeMember {
  const { miroir: _, ...nue } = m;
  const [start, end] = [auNanometre(vers.start), auNanometre(vers.end)];
  return { ...nue, start, end, rotation: rotationPour(sub(end, start), vers.up), ...(vers.mirrored ? { miroir: true as const } : {}) };
}

/** Rotation (degrés) d'un profil autour de son axe, pour que sa hauteur regarde vers `up`. */
export const rotationPour = (axe: Vec3, up: Vec3): number => angleEntre(defaultUp(normalize(axe)), up, axe);

function angleEntre(de: Vec3, vers: Vec3, axe: Vec3): number {
  const x = normalize(axe);
  const u = redresser(vers, x);
  const deg = (Math.atan2(dot(cross(de, u), x), dot(de, u)) * 180) / Math.PI;
  const rond = Math.round(deg * 1e7) / 1e7;
  return rond === -180 ? 180 : rond + 0;
}

/**
 * Où regarde la hauteur d'une barre posée comme il se doit : le ciel ; la portée du
 * bâtiment, si elle est verticale ; le vent, pour ce qui tient une façade.
 *
 * ⚠ `defaultUp` ne le dit pas : il prend l'axe du bâtiment le moins aligné avec la
 * barre, et couche donc sur le flanc tout ce qui monte dans le plan d'un portique.
 *
 * ⚠ La portée du bâtiment tourne avec lui : `mene` est le mouvement qui l'a emmené d'un bloc.
 */
export function hautNaturel(axe: Vec3, role: MemberRole = 'libre', mene: Mouvement | null = null): Vec3 {
  const x = normalize(axe);
  const debout = role === 'potelet' ? EX : EY;
  const vers = Math.abs(x.z) > 0.999 ? (mene ? mene.direction(debout) : debout) : role === 'lisse' || role === 'chevetre' ? cross(EZ, x) : EZ;
  return normalize(sub(vers, scale(x, dot(vers, x))));
}

/** Angle d'un profil autour de son axe (degrés), compté depuis sa pose naturelle dans un bâtiment `mene` d'un bloc, ou resté chez lui. */
export function angleDuProfil(b: Member, mene: Mouvement | null = null): number {
  const { ax, az } = memberFrame(b);
  return angleEntre(hautNaturel(ax, b.role, mene), az, ax);
}

/**
 * Mouvement de ce qui est SOUDÉ sur une barre, près de `pres`, quand la barre va
 * d'une place à une autre : d'un bloc, avec l'about le plus proche.
 */
export function emmenee(avant: Member, apres: Place, pres: Vec3): Mouvement {
  const b: Member = { ...avant, ...apres };
  const direction = (d: Vec3): Vec3 => tourner(avant, b, d);
  const arrivee = transporter(avant, b, pres);
  return { point: (q) => add(arrivee, direction(sub(q, pres))), direction, retourne: avant.mirrored !== apres.mirrored, pas: null };
}

/* ------------------------------------------------------------------ */
/* Abouts                                                              */
/* ------------------------------------------------------------------ */

/** Bout VISIBLE d'une barre : où sa coupe tranche son axe. C'est lui que l'on attrape. */
export function boutVisible(m: Member, bout: Bout): Vec3 {
  const { ax } = memberFrame(m);
  return add(m[bout], scale(ax, (bout === 'start' ? 1 : -1) * lireCoupe(m, bout).retrait));
}

/** Une pièce que le générateur mène, et ce que la main en veut : la place de la barre, ou les nœuds de la diagonale. */
export interface Tenue {
  readonly place: Place;
  readonly noeuds: readonly [Vec3, Vec3] | null;
}

const la = (a: Vec3, b: Vec3): boolean => distance(a, b) < POUSSIERE;

/** Cette barre est à cette place, à la poussière près. */
function yEst(b: Member, vers: Place): boolean {
  const ici = placeDe(b);
  return dot(ici.up, vers.up) > 1 - 1e-9 && ici.mirrored === vers.mirrored && la(ici.start, vers.start) && la(ici.end, vers.end);
}

/** Remet une pièce tenue là où on la veut ; `false` si elle y est déjà. */
function retenir(p: ProjectParams, c: Carnet, m: StructuralModel, b: Member, { place, noeuds }: Tenue): boolean {
  const n = m.noeuds.get(b.id);
  if (!noeuds || !n) {
    if (yEst(b, place)) return false;
    ecrireBarre(c, p, m, b.id, place, LES_DEUX);
    return true;
  }
  const r = c.lire('barres', b.id);
  if (la(add(n[0], r?.debut ?? NUL), noeuds[0]) && la(add(n[1], r?.fin ?? NUL), noeuds[1])) return false;
  const [debut, fin] = n.map((q, i) => auNanometre(sub(noeuds[i] as Vec3, q))) as [Vec3, Vec3];
  c.completer('barres', b.id, { debut: length(debut) < POUSSIERE ? NUL : debut, fin: length(fin) < POUSSIERE ? NUL : fin });
  return true;
}

const NUL: Vec3 = v3(0, 0, 0);

/** Où un about est attendu une fois la commande passée, et comment il est coupé. */
export interface Attendu {
  readonly id: string;
  readonly bout: Bout;
  readonly q: Vec3;
  readonly coupe: CoupeDAbout;
  /** La main a-t-elle tiré l'about dans l'axe de sa barre ? */
  readonly dansLAxe: boolean;
}

/** Ce qu'on attend d'un about que la main mène quelque part, coupe comprise. */
export function attendre(m: Member, bout: Bout, vers: Place, t: Mouvement): Attendu {
  const coupe = lireCoupe(m, bout);
  const avant = boutVisible(m, bout);
  const { ax } = memberFrame({ ...m, ...vers });
  const q = add(vers[bout], scale(ax, (bout === 'start' ? 1 : -1) * coupe.retrait));
  const d = sub(q, avant);
  return { id: m.id, bout, q, coupe, dansLAxe: t.pas !== null && length(sub(d, scale(ax, dot(d, ax)))) < 0.5 };
}

/**
 * VÉRIFIER, PUIS CORRIGER : le nœud a-t-il laissé l'about où la main l'a mis ?
 *
 * Tirer une traverse de vingt millimètres dans son axe déplace son point de
 * travail… que le nœud ramène aussitôt au poteau : rien ne bouge à l'écran, et la
 * commande paraît n'avoir rien fait. C'est donc la COUPE que l'on déplace, et le
 * nœud reste. Un about sorti de son nœud garde de même la coupe qu'il avait.
 *
 * `tenues` : des pièces que le générateur mène, et où elles doivent être auprès de ce
 * qui les mène. ⚠ Leur écart se compte depuis là où elles sont menées, et l'on ne sait où qu'après
 * coup : une lierne sortie de ses pannes, puis tournée avec tout le bâtiment, partait deux fois.
 */
export function corriger(p: ProjectParams, c: Carnet, attendus: readonly Attendu[], tenues: ReadonlyMap<string, Tenue> = new Map()): Retouche {
  let r = c.rendre();
  for (let tour = 0; tour < 2 && attendus.length + tenues.size > 0; tour++) {
    const m = buildProject({ ...p, ...r });
    const barres = new Map(m.members.map((x) => [x.id, x]));
    let change = false;
    for (const [id, vers] of tenues) {
      const b = barres.get(id);
      if (b && retenir(p, c, m, b, vers)) change = true;
    }
    for (const a of attendus) {
      const b = barres.get(a.id);
      if (!b || (!a.dansLAxe && m.clos.has(cleDAbout(a.id, a.bout)))) continue;
      const { ax } = memberFrame(b);
      const d = sub(a.q, boutVisible(b, a.bout));
      const lelong = dot(d, ax);
      const la = lireCoupe(b, a.bout);
      const tournee = length(sub(la.normale, a.coupe.normale)) > 1e-4;
      if ((Math.abs(lelong) < 0.05 && !tournee) || length(sub(d, scale(ax, lelong))) > 0.5) continue;
      const retrait = nanometre(la.retrait + (a.bout === 'start' ? 1 : -1) * lelong);
      c.completer('barres', a.id, a.bout === 'start' ? { coupeDebut: { retrait, normale: a.coupe.normale } } : { coupeFin: { retrait, normale: a.coupe.normale } });
      change = true;
    }
    if (!change) break;
    r = c.rendre();
  }
  return r;
}

/** Rôles dont un about est recoupé par un nœud : les seuls qu'il faille vérifier. */
const AUX_NOEUDS: ReadonlySet<Member['role']> = new Set(['poteau', 'traverse', 'console', 'potelet']);
export const reprisParUnNoeud = (m: Member): boolean => AUX_NOEUDS.has(m.role);

export const LES_DEUX: ReadonlySet<Bout> = new Set(BOUTS);
