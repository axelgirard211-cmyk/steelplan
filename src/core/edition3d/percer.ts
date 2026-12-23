import { getProfile } from '../catalog/index';
import type { Hole } from '../geometry/holes';
import { memberFrame, sectionPointAt, type Member } from '../geometry/member';
import { contient } from '../geometry/polygone';
import { sectionOutline, type Pt2 } from '../geometry/section';
import { add, dot, length, normalize, scale, sub, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { A_LA_MAIN, estAjoutee, placeDansLaTole, placeDuTrou, type TrouDeBarre, type TrouDeTole } from '../model/retouches3d';
import type { BoltPlacement } from '../build/bolts';
import { longueurAxe, plateFrame } from '../build/connections/geom';
import type { Plate, StructuralModel } from '../build/types';
import { Carnet, micron, type Retouche } from './carnet';
import { trouDeLaMain } from './recopie';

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
/** Plus épais, le foret ne traverse pas une paroi : il part dans la longueur de l'âme (mm). */
const PAROI_MAXI = 80;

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
  return { retouche: c.rendre(), trous, serrage: micron((prises.at(-1) as Paroi).a - (prises[0] as Paroi).de) };
}

function paroisDeBarre(c: Carnet, b: Member, point: Vec3, n: Vec3, d: number): Paroi[] {
  const f = memberFrame(b);
  const through = Math.abs(dot(n, f.az)) > 0.9998 ? 'z' : Math.abs(dot(n, f.ay)) > 0.9998 ? 'y' : null;
  if (!through) return [];
  const q = sub(point, b.start);
  const l = longueurAxe(b);
  const s = dot(q, f.ax);
  if (s < 0 || s > l) return [];
  const [y, z] = [dot(q, f.ay), dot(q, f.az)];
  const sens = dot(n, through === 'z' ? f.az : f.ay) > 0 ? 1 : -1;
  const [fixe, ici] = through === 'z' ? [y, z] : [z, y];
  return coupes(getProfile(b.profileId), through, fixe).flatMap(([lo, hi]): Paroi[] => {
    if (hi - lo > PAROI_MAXI) return [];
    const bornes = [(lo - ici) * sens, (hi - ici) * sens];
    const milieu = (lo + hi) / 2;
    const h = { s, at: through === 'z' ? { y, z: milieu } : { y: milieu, z }, d, through } as const;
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
  const at = { y: micron(dot(q, u)), z: micron(dot(q, v)) };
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

/** Matière que rencontre une droite de la section : à `fixe` en largeur si l'on perce selon la hauteur, et l'inverse. */
export function coupes(profil: ReturnType<typeof getProfile>, through: 'y' | 'z', fixe: number): [number, number][] {
  const sec = sectionOutline(profil, 4);
  const x: number[] = [];
  for (const poly of [sec.outer, ...sec.holes]) {
    for (let i = 0; i < poly.length; i++) {
      const [a, b] = [poly[i] as Pt2, poly[(i + 1) % poly.length] as Pt2];
      const [fa, fb, la, lb] = through === 'z' ? [a.y, b.y, a.z, b.z] : [a.z, b.z, a.y, b.y];
      if (fa > fixe !== fb > fixe) x.push(la + ((lb - la) * (fixe - fa)) / (fb - fa));
    }
  }
  x.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < x.length; i += 2) out.push([x[i] as number, x[i + 1] as number]);
  return out;
}

/* ------------------------------------------------------------------ */
/* Reprendre des trous                                                 */
/* ------------------------------------------------------------------ */

/** Ce que l'on fait d'un trou : le déplacer, changer son diamètre, ou le reboucher. */
export type Reprise = { readonly pas?: Vec3; readonly d?: number } | 'reboucher';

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
  const ajoutes = deLaMain ? r.ajoutes.filter((t) => placeDuTrou({ ...t, s: t.depuis === 'fin' ? l - t.s : t.s }, l) !== place) : r.ajoutes;
  const rebouches = deLaMain ? r.rebouches : [...new Set([...r.rebouches, place])];
  const nouveau: TrouDeBarre[] = quoi === 'reboucher' ? [] : [trouDeLaMain({ ...glisse(b, h, quoi.pas), d: quoi.d ?? h.d }, l)];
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
  const { u, v } = plateFrame(pl);
  const pas = quoi === 'reboucher' ? undefined : quoi.pas;
  const nouveau: TrouDeTole[] =
    quoi === 'reboucher'
      ? []
      : [{ ...h, at: pas ? { y: micron(h.at.y + dot(pas, u)), z: micron(h.at.z + dot(pas, v)) } : h.at, d: quoi.d ?? h.d, ...(h.oblong && quoi.d ? { oblong: { ...h.oblong, longueur: h.oblong.longueur + quoi.d - h.d } } : {}) }];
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
