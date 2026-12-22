import { BOUTS, lireCoupe, type Bout, type CoupeDAbout } from '../geometry/coupe';
import { memberFrame, type Member } from '../geometry/member';
import { add, cross, defaultUp, dot, length, normalize, scale, sub, v3, type Vec3 } from '../math/vec3';
import type { FreeMember, ProjectParams } from '../model/project';
import { deportALaMain, redresser, tourner, transporter } from '../build/retouches/barres';
import { cleDAbout } from '../build/retouches/noeuds';
import { buildProject } from '../build/buildProject';
import type { StructuralModel } from '../build/types';
import { auMicron, Carnet, micron, type Retouche } from './carnet';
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
  const tourne = bouts.size === 2 && dot(vers.up, memberFrame(b).az) < 1 - 1e-12;
  const deport = noeud ? v3(0, 0, 0) : deportALaMain(p, o.profileId, { ...o, ...vers, profileId: o.profileId }, r);
  const ecart = (bout: Bout, deja: Vec3 | undefined): Vec3 | undefined => {
    if (!bouts.has(bout)) return deja;
    if (noeud) return auMicron(add(deja ?? v3(0, 0, 0), sub(vers[bout], b[bout])));
    return auMicron(sub(sub(vers[bout], deport), o[bout]));
  };
  c.completer('barres', id, {
    debut: ecart('start', r.debut),
    fin: ecart('end', r.fin),
    haut: tourne || r.haut ? normalize(vers.up) : undefined,
    miroir: vers.mirrored !== b.mirrored ? (r.miroir ? undefined : true) : r.miroir,
  });
}

/** Une barre ajoutée, menée à cette place. */
export function poserLibre(m: FreeMember, vers: Place): FreeMember {
  const { miroir: _, ...nue } = m;
  const [start, end] = [auMicron(vers.start), auMicron(vers.end)];
  return { ...nue, start, end, rotation: rotationPour(sub(end, start), vers.up), ...(vers.mirrored ? { miroir: true as const } : {}) };
}

/** Rotation (degrés) d'un profil autour de son axe, pour que sa hauteur regarde vers `up`. */
export function rotationPour(axe: Vec3, up: Vec3): number {
  const x = normalize(axe);
  const zero = defaultUp(x);
  const u = redresser(up, x);
  const deg = (Math.atan2(dot(cross(zero, u), x), dot(zero, u)) * 180) / Math.PI;
  const rond = Math.round(deg * 1e7) / 1e7;
  return rond === -180 ? 180 : rond + 0;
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
 */
export function corriger(p: ProjectParams, c: Carnet, attendus: readonly Attendu[]): Retouche {
  let r = c.rendre();
  for (let tour = 0; tour < 2 && attendus.length > 0; tour++) {
    const m = buildProject({ ...p, ...r });
    const barres = new Map(m.members.map((x) => [x.id, x]));
    let change = false;
    for (const a of attendus) {
      const b = barres.get(a.id);
      if (!b || (!a.dansLAxe && m.clos.has(cleDAbout(a.id, a.bout)))) continue;
      const { ax } = memberFrame(b);
      const d = sub(a.q, boutVisible(b, a.bout));
      const lelong = dot(d, ax);
      const la = lireCoupe(b, a.bout);
      const tournee = length(sub(la.normale, a.coupe.normale)) > 1e-4;
      if ((Math.abs(lelong) < 0.05 && !tournee) || length(sub(d, scale(ax, lelong))) > 0.5) continue;
      const retrait = micron(la.retrait + (a.bout === 'start' ? 1 : -1) * lelong);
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
