import { getProfile } from '../catalog/index';
import type { Hole } from '../geometry/holes';
import { memberFrame, sectionPointAt, type Member } from '../geometry/member';
import { paroisTraversees } from '../geometry/parois';
import { contient } from '../geometry/polygone';
import { add, dot, length, normalize, scale, sub, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { A_LA_MAIN, estAjoutee, placeDansLaTole, placeDuTrou, type TrouDeBarre, type TrouDeTole } from '../model/retouches3d';
import type { BoltPlacement } from '../build/bolts';
import { longueurAxe, plateFrame } from '../build/connections/geom';
import { perceLaBarre, perceLaTole } from '../build/connections/matiere';
import { trouAjoute } from '../build/retouches/assemblages';
import type { Plate, StructuralModel } from '../build/types';
import { Carnet, nanometre, type Retouche } from './carnet';
import { trouDeLaMain } from './recopie';
import { Refus } from './refus';

/**
 * PERCER, et reprendre les trous : les déplacer, changer leur diamètre, les
 * reboucher.
 *
 * On perce comme à la perceuse, d'un trait, tout ce qui est serré ensemble. Le
 * boulon vient de lui-même : c'est un trou qui a un vis-à-vis.
 */

/** Un trou, désigné par la pièce et la place qu'il y tient. */
export interface TrouDesigne {
  readonly piece: string;
  readonly place: string;
}

export interface Percage {
  readonly retouche: Retouche;
  /** Pièces percées, dans l'ordre où le foret les rencontre. */
  readonly trous: readonly TrouDesigne[];
  /** Épaisseur traversée (mm). */
  readonly serrage: number;
}

/** Une paroi que rencontre le foret : son intervalle le long de l'axe de perçage, depuis le point visé. */
interface Paroi {
  readonly de: number;
  readonly a: number;
  readonly percer: () => TrouDesigne;
}

/** Deux pièces à moins de cela sont serrées l'une contre l'autre (mm). */
const CONTACT = 2;

export function percer(p: ProjectParams, m: StructuralModel, point: Vec3, axe: Vec3, d: number, dans?: ReadonlySet<string>): Percage | null {
  const n = normalize(axe);
  const c = new Carnet(p);
  const parois: Paroi[] = [];
  for (const b of m.members) if (!dans || dans.has(b.id)) parois.push(...paroisDeBarre(c, b, point, n, d));
  for (const pl of m.plates) if (!dans || dans.has(pl.id)) parois.push(...paroiDeTole(c, pl, point, n, d));
  parois.sort((x, y) => x.de - y.de);

  // De la paroi visée, de proche en proche, tout ce qui se touche.
  const visee = parois.findIndex((x) => x.de < CONTACT && x.a > -CONTACT);
  if (visee < 0) return null;
  let [i, j] = [visee, visee];
  while (i > 0 && (parois[i] as Paroi).de - (parois[i - 1] as Paroi).a < CONTACT) i--;
  while (j + 1 < parois.length && (parois[j + 1] as Paroi).de - (parois[j] as Paroi).a < CONTACT) j++;
  const prises = parois.slice(i, j + 1);
  const trous = prises.map((x) => x.percer());
  return { retouche: c.rendre(), trous, serrage: nanometre((prises.at(-1) as Paroi).a - (prises[0] as Paroi).de) };
}

function paroisDeBarre(c: Carnet, b: Member, point: Vec3, n: Vec3, d: number): Paroi[] {
  const f = memberFrame(b);
  const through = Math.abs(dot(n, f.az)) > 0.9998 ? 'z' : Math.abs(dot(n, f.ay)) > 0.9998 ? 'y' : null;
  if (!through) return [];
  const q = sub(point, b.start);
  const l = longueurAxe(b);
  const s = dot(q, f.ax);
  const [y, z] = [dot(q, f.ay), dot(q, f.az)];
  const sens = dot(n, through === 'z' ? f.az : f.ay) > 0 ? 1 : -1;
  const [fixe, ici] = through === 'z' ? [y, z] : [z, y];
  return paroisTraversees(getProfile(b.profileId), through, fixe).flatMap(([lo, hi]): Paroi[] => {
    const bornes = [(lo - ici) * sens, (hi - ici) * sens];
    const milieu = (lo + hi) / 2;
    const h = { s, at: through === 'z' ? { y, z: milieu } : { y: milieu, z }, d, through } as const;
    if (!perceLaBarre(b, h)) return [];
    return [
      {
        de: Math.min(...bornes),
        a: Math.max(...bornes),
        percer: () => {
          const r = c.lire('trousDeBarre', b.id) ?? { rebouches: [], ajoutes: [] };
          c.poser('trousDeBarre', b.id, { rebouches: r.rebouches, ajoutes: [...r.ajoutes, trouDeLaMain(h, l)] });
          return { piece: b.id, place: placeDuTrou(h, l) };
        },
      },
    ];
  });
}

function paroiDeTole(c: Carnet, pl: Plate, point: Vec3, n: Vec3, d: number): Paroi[] {
  const { u, v, n: normale } = plateFrame(pl);
  if (Math.abs(dot(n, normale)) < 0.9998) return [];
  const q = sub(point, pl.origin);
  const at = { y: nanometre(dot(q, u)), z: nanometre(dot(q, v)) };
  if (!contient(pl.outline, at)) return [];
  const t = -dot(q, normale) * Math.sign(dot(n, normale));
  return [
    {
      de: t - pl.thickness / 2,
      a: t + pl.thickness / 2,
      percer: () => {
        ajouterDansLaTole(c, pl.id, { at, d });
        return { piece: pl.id, place: placeDansLaTole({ at }) };
      },
    },
  ];
}

function ajouterDansLaTole(c: Carnet, id: string, t: TrouDeTole): void {
  const libre = c.toles.lire(id);
  if (libre) {
    c.toles.poser(id, { ...libre, trous: [...libre.trous, t] });
    return;
  }
  const r = c.lire('trousDeTole', id) ?? { rebouches: [], ajoutes: [] };
  c.poser('trousDeTole', id, { rebouches: r.rebouches, ajoutes: [...r.ajoutes, t] });
}

/* ------------------------------------------------------------------ */
/* Reprendre des trous                                                 */
/* ------------------------------------------------------------------ */

/** Ce que l'on fait d'un trou : le déplacer, changer son diamètre, ou le reboucher. Hors de sa pièce, le déplacement est refusé. */
export type Reprise = { readonly pas?: Vec3; readonly d?: number } | 'reboucher';

/** Le trou n'aurait plus rien à percer : la commande n'écrit rien, et dit de quelle pièce il sortirait. */
export class RefusDePercage extends Refus {}

export function reprendreTrous(p: ProjectParams, m: StructuralModel, trous: Iterable<TrouDesigne>, quoi: Reprise): Retouche {
  const c = new Carnet(p);
  const barres = new Map(m.members.map((x) => [x.id, x]));
  const toles = new Map(m.plates.map((x) => [x.id, x]));
  for (const { piece, place } of trous) {
    const b = barres.get(piece);
    if (b) reprendreEnBarre(c, b, place, quoi);
    const pl = toles.get(piece);
    if (pl) reprendreEnTole(c, pl, place, quoi);
  }
  return c.rendre();
}

function reprendreEnBarre(c: Carnet, b: Member, place: string, quoi: Reprise): void {
  const l = longueurAxe(b);
  const h = b.holes.find((x) => placeDuTrou(x, l) === place);
  if (!h) return;
  const r = c.lire('trousDeBarre', b.id) ?? { rebouches: [], ajoutes: [] };
  const deLaMain = h.from === A_LA_MAIN;
  // Un trou de la main se reprend dans sa ligne ; un trou du générateur se rebouche, et se reperce ailleurs.
  const ajoutes = deLaMain ? r.ajoutes.filter((t) => placeDuTrou(trouAjoute(b, t), l) !== place) : r.ajoutes;
  const rebouches = deLaMain ? r.rebouches : [...new Set([...r.rebouches, place])];
  const nouveau: TrouDeBarre[] = [];
  if (quoi !== 'reboucher') {
    const la = { ...glisse(b, h, quoi.pas), d: quoi.d ?? h.d };
    if (!perceLaBarre(b, la)) throw new RefusDePercage(`Le trou sortirait du métal de ${b.mark}.`);
    nouveau.push(trouDeLaMain(la, l));
  }
  c.poser('trousDeBarre', b.id, { rebouches, ajoutes: [...ajoutes, ...nouveau] });
}

/** Le trou, déplacé dans le plan de sa paroi. */
function glisse(b: Member, h: Hole, pas: Vec3 | undefined): Hole {
  if (!pas) return h;
  const f = memberFrame(b);
  return { ...h, s: h.s + dot(pas, f.ax), at: h.through === 'z' ? { y: h.at.y + dot(pas, f.ay), z: h.at.z } : { y: h.at.y, z: h.at.z + dot(pas, f.az) } };
}

function reprendreEnTole(c: Carnet, pl: Plate, place: string, quoi: Reprise): void {
  const h = pl.holes.find((x) => placeDansLaTole(x) === place);
  if (!h) return;
  const nouveau: TrouDeTole[] = [];
  if (quoi !== 'reboucher') {
    const { u, v } = plateFrame(pl);
    const { pas, d = h.d } = quoi;
    const at = pas ? { y: nanometre(h.at.y + dot(pas, u)), z: nanometre(h.at.z + dot(pas, v)) } : h.at;
    if (!perceLaTole(pl.outline, { at })) throw new RefusDePercage(`Le trou sortirait du métal de ${pl.mark}.`);
    nouveau.push({ ...h, at, d, ...(h.oblong ? { oblong: { ...h.oblong, longueur: h.oblong.longueur + d - h.d } } : {}) });
  }
  const libre = c.toles.lire(pl.id);
  if (libre) {
    c.toles.poser(pl.id, { ...libre, trous: [...libre.trous.filter((t) => placeDansLaTole(t) !== place), ...nouveau] });
    return;
  }
  const r = c.lire('trousDeTole', pl.id) ?? { rebouches: [], ajoutes: [] };
  const deLaMain = r.ajoutes.some((t) => placeDansLaTole(t) === place);
  c.poser('trousDeTole', pl.id, {
    rebouches: deLaMain ? r.rebouches : [...new Set([...r.rebouches, place])],
    ajoutes: [...r.ajoutes.filter((t) => placeDansLaTole(t) !== place), ...nouveau],
  });
}

/* ------------------------------------------------------------------ */
/* Du boulon à ses trous                                               */
/* ------------------------------------------------------------------ */

/** Un trou du modèle, situé dans l'espace. */
export interface TrouSitue extends TrouDesigne {
  readonly centre: Vec3;
  readonly axe: Vec3;
  readonly d: number;
  readonly deLaMain: boolean;
}

/** Tous les trous d'une pièce. */
export function trousDe(p: ProjectParams, m: StructuralModel, piece: string): TrouSitue[] {
  const b = m.members.find((x) => x.id === piece);
  if (b) {
    const f = memberFrame(b);
    const l = longueurAxe(b);
    return b.holes.map((h) => ({ piece, place: placeDuTrou(h, l), centre: sectionPointAt(f, b.start, h.s, h.at), axe: h.through === 'z' ? f.az : f.ay, d: h.d, deLaMain: h.from === A_LA_MAIN }));
  }
  const pl = m.plates.find((x) => x.id === piece);
  if (!pl) return [];
  const { u, v, n } = plateFrame(pl);
  const ajoutes = new Set((p.retouches3d.trousDeTole[piece]?.ajoutes ?? []).map(placeDansLaTole));
  return pl.holes.map((h) => {
    const place = placeDansLaTole(h);
    return { piece, place, centre: add(pl.origin, add(scale(u, h.at.y), scale(v, h.at.z))), axe: n, d: h.d, deLaMain: estAjoutee(piece) || ajoutes.has(place) };
  });
}

/** Les trous que traverse un boulon, dans chaque pièce qu'il serre. */
export function trousDuBoulon(p: ProjectParams, m: StructuralModel, b: Pick<BoltPlacement, 'at' | 'axis' | 'pieces' | 'grip'>): TrouSitue[] {
  const axe = normalize(b.axis);
  return [...new Set(b.pieces)].flatMap((piece) =>
    trousDe(p, m, piece).filter((h) => {
      const d = sub(h.centre, b.at);
      const s = dot(d, axe);
      return Math.abs(dot(h.axe, axe)) > 0.999 && s > -5 && s < b.grip + 5 && length(sub(d, scale(axe, s))) < 2;
    }),
  );
}
