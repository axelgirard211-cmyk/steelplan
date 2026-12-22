import { listerBoulons } from '../build/bolts';
import type { StructuralModel } from '../build/types';
import { getProfile } from '../catalog/index';
import type { Member } from '../geometry/member';
import type { Node2 } from './frame2d';
import type { FrameAnalysisModel, Segment } from './frameModel';

/**
 * LE PORTIQUE RETOUCHÉ, rendu au calcul.
 *
 * Le modèle de calcul réunit deux barres dont les abouts se touchent. C'est vrai
 * de tout ce que le générateur pose ; plus de ce que la main reprend. Une
 * traverse plus haute d'un versant que de l'autre, et les deux axes arrivent au
 * faîtage à quinze millimètres l'un de l'autre : pour le calcul elles ne se
 * touchent plus, alors que leurs platines sont boulonnées.
 *
 * On lit donc ce qui est ASSEMBLÉ dans le modèle — tôles, boulons, cordons — et
 * l'on ramène au même nœud ce qui l'est. L'inverse se dit aussi : deux barres qui
 * se touchent sans que rien ne les tienne.
 */

/** Barre → les barres auxquelles une tôle, un boulon ou un cordon l'assemble. */
export type Assemblees = ReadonlyMap<string, ReadonlySet<string>>;

export function barresAssemblees(model: StructuralModel): Assemblees {
  const barres = new Set(model.members.map((m) => m.id));
  // Tôles et jarrets tenus ensemble ne font qu'un : la platine de l'une, boulonnée à celle de l'autre.
  const parent = new Map<string, string>();
  const racine = (x: string): string => {
    let r = x;
    while (parent.has(r)) r = parent.get(r) as string;
    return r;
  };
  const liens: [string, string][] = [];
  const lier = (a: string, b: string): void => {
    if (barres.has(a) || barres.has(b)) liens.push([a, b]);
    else if (racine(a) !== racine(b)) parent.set(racine(a), racine(b));
  };
  for (const x of [...model.plates, ...model.haunches]) if (x.porteur) lier(x.porteur, x.id);
  for (const w of model.welds) lier(w.between[0], w.between[1]);
  for (const b of listerBoulons(model.members, model.plates)) for (const [i, x] of b.pieces.entries()) for (const y of b.pieces.slice(i + 1)) lier(x, y);

  const out = new Map<string, Set<string>>();
  const noter = (a: string, b: string): void => {
    if (a === b) return;
    for (const [x, y] of [[a, b], [b, a]] as const) out.set(x, (out.get(x) ?? new Set()).add(y));
  };
  const tenues = new Map<string, Set<string>>();
  for (const [a, b] of liens) {
    if (barres.has(a) && barres.has(b)) noter(a, b);
    else {
      const [barre, tole] = barres.has(a) ? [a, b] : [b, a];
      tenues.set(racine(tole), (tenues.get(racine(tole)) ?? new Set()).add(barre));
    }
  }
  for (const l of tenues.values()) for (const a of l) for (const b of l) noter(a, b);
  return out;
}

/* ------------------------------------------------------------------ */
/* Nœuds                                                               */
/* ------------------------------------------------------------------ */

type Bout = 'start' | 'end';
const cle = (id: string, bout: Bout): string => `${id}|${bout}`;

/** Où le calcul place un about : là où il est, ou ramené à son nœud. */
export type PlaceDAbout = (m: Member, bout: Bout) => Node2;

/** Deux abouts plus proches que cela sont le même nœud (mm). */
const CONTACT = 5;

/**
 * Ramène au même nœud les abouts de barres assemblées.
 *
 * Bout à bout, au milieu des deux ; contre le corps de l'autre, sur son axe. Pas
 * plus loin qu'une hauteur de profil : au-delà, ce n'est plus un excentrement.
 */
export function ramenerAuxNoeuds(barres: readonly Member[], assemblees: Assemblees): PlaceDAbout {
  const place = new Map<string, Node2>();
  for (const m of barres) for (const bout of ['start', 'end'] as const) place.set(cle(m.id, bout), { y: m[bout].y, z: m[bout].z });
  const ou = (id: string, bout: Bout): Node2 => place.get(cle(id, bout)) as Node2;
  const segment = (id: string): [Node2, Node2] => [ou(id, 'start'), ou(id, 'end')];
  const aCorps: { readonly k: string; readonly id: string }[] = [];

  for (const [i, a] of barres.entries()) {
    for (const b of barres.slice(i + 1)) {
      if (!assemblees.get(a.id)?.has(b.id)) continue;
      const portee = 1.25 * Math.max(getProfile(a.profileId).h, getProfile(b.profileId).h);
      const [ba, bb] = plusProches(segment(a.id), segment(b.id));
      const [pa, pb] = [ou(a.id, ba), ou(b.id, bb)];
      const [da, db] = [distance(pa, surSegment(pa, segment(b.id))), distance(pb, surSegment(pb, segment(a.id)))];
      if (da < CONTACT || db < CONTACT) continue;
      if (distance(pa, pb) < portee) reunir(place, cle(a.id, ba), cle(b.id, bb));
      else if (da < portee) aCorps.push({ k: cle(a.id, ba), id: b.id });
      else if (db < portee) aCorps.push({ k: cle(b.id, bb), id: a.id });
    }
  }
  for (const { k, id } of aCorps) {
    const p = place.get(k) as Node2;
    const vers = surSegment(p, segment(id));
    for (const [x, q] of place) if (x !== k && distance(q, p) < CONTACT) place.set(x, vers);
    place.set(k, vers);
  }
  return (m, bout) => ou(m.id, bout);
}

/** Les deux abouts, et tous ceux qui sont déjà avec eux, à un seul endroit. */
function reunir(place: Map<string, Node2>, a: string, b: string): void {
  const [pa, pb] = [place.get(a) as Node2, place.get(b) as Node2];
  const avec = (p: Node2): string[] => [...place].filter(([, q]) => distance(p, q) < CONTACT).map(([k]) => k);
  const [la, lb] = [avec(pa), avec(pb)];
  // Le nœud où l'on est déjà le plus nombreux ne bouge pas : la console rejoint le genou, et non l'inverse.
  const vers = la.length === lb.length ? { y: (pa.y + pb.y) / 2, z: (pa.z + pb.z) / 2 } : la.length > lb.length ? pa : pb;
  for (const k of [...la, ...lb]) place.set(k, vers);
}

const distance = (a: Node2, b: Node2): number => Math.hypot(a.y - b.y, a.z - b.z);

function plusProches(a: readonly [Node2, Node2], b: readonly [Node2, Node2]): [Bout, Bout] {
  let mieux: [Bout, Bout] = ['start', 'start'];
  let dMin = Infinity;
  for (const [i, x] of a.entries()) {
    for (const [j, y] of b.entries()) {
      const d = distance(x, y);
      if (d < dMin) [mieux, dMin] = [[i === 0 ? 'start' : 'end', j === 0 ? 'start' : 'end'], d];
    }
  }
  // Contre le corps de l'autre : l'about qui compte est celui qui la touche presque.
  const contre = (p: Node2, s: readonly [Node2, Node2]): number => distance(p, surSegment(p, s));
  const ba = contre(a[0], b) <= contre(a[1], b) ? 'start' : 'end';
  const bb = contre(b[0], a) <= contre(b[1], a) ? 'start' : 'end';
  return Math.min(contre(a[ba === 'start' ? 0 : 1], b), contre(b[bb === 'start' ? 0 : 1], a)) < dMin - CONTACT ? [ba, bb] : mieux;
}

function surSegment(p: Node2, [a, b]: readonly [Node2, Node2]): Node2 {
  const [dy, dz] = [b.y - a.y, b.z - a.z];
  const l2 = dy * dy + dz * dz;
  const t = l2 < 1e-9 ? 0 : Math.max(0, Math.min(1, ((p.y - a.y) * dy + (p.z - a.z) * dz) / l2));
  return { y: a.y + dy * t, z: a.z + dz * t };
}

/* ------------------------------------------------------------------ */
/* Ce qui tient ensemble                                               */
/* ------------------------------------------------------------------ */

/**
 * Sépare un modèle en morceaux d'un seul tenant.
 *
 * ⚠ Une barre posée dans le plan d'un portique sans rien qui l'y tienne — un
 * poteau dessiné sous une traverse, pas encore attaché — rendait le système
 * entier insoluble, et c'est tout le portique qui sortait du rapport.
 */
export function enMorceaux(fm: FrameAnalysisModel): FrameAnalysisModel[] {
  const groupe = fm.nodes.map((_, i) => i);
  const racine = (i: number): number => {
    let r = i;
    while (groupe[r] !== r) r = groupe[r] as number;
    return r;
  };
  for (const s of fm.segments) groupe[racine(s.a)] = racine(s.b);
  const racines = [...new Set(fm.segments.map((s) => racine(s.a)))];
  if (racines.length <= 1) return [fm];

  const ys = fm.nodes.map((n) => n.y);
  const emprise: readonly [number, number] = [Math.min(...ys), Math.max(...ys)];
  return racines.map((r) => {
    const rang = new Map<number, number>();
    const nodes: Node2[] = [];
    for (const [i, n] of fm.nodes.entries()) if (racine(i) === r) rang.set(i, nodes.push(n) - 1);
    const la = (i: number): number => rang.get(i) as number;
    const segments = fm.segments.filter((s) => rang.has(s.a)).map((s) => ({ ...s, a: la(s.a), b: la(s.b) }));
    const ids = new Set(segments.map((s) => s.memberId));
    return {
      ...fm,
      nodes,
      segments,
      emprise,
      supports: new Map([...fm.supports].filter(([i]) => rang.has(i)).map(([i, x]) => [la(i), x])),
      memberEnds: new Map([...fm.memberEnds].filter(([id]) => ids.has(id)).map(([id, [a, b]]) => [id, [la(a), la(b)] as const])),
      ...(fm.sommets ? { sommets: new Map([...fm.sommets].filter(([i]) => rang.has(i)).map(([i, j]) => [la(i), la(j)])) } : {}),
    };
  });
}

/**
 * Tête de chaque poteau appuyé, en remontant de proche en proche : un poteau
 * penché, ou coupé en deux, n'a pas la sienne à l'aplomb de son pied.
 */
export function sommetsDesPoteaux(nodes: readonly Node2[], segments: readonly Segment[], appuis: Iterable<number>): Map<number, number> {
  const voisins = new Map<number, number[]>();
  for (const s of segments) {
    if (s.role !== 'poteau') continue;
    voisins.set(s.a, [...(voisins.get(s.a) ?? []), s.b]);
    voisins.set(s.b, [...(voisins.get(s.b) ?? []), s.a]);
  }
  const out = new Map<number, number>();
  for (const pied of appuis) {
    let i = pied;
    for (;;) {
      const z = (nodes[i] as Node2).z;
      const plusHaut = (voisins.get(i) ?? []).filter((j) => (nodes[j] as Node2).z > z + 1e-6).sort((a, b) => (nodes[b] as Node2).z - (nodes[a] as Node2).z)[0];
      if (plusHaut === undefined) break;
      i = plusHaut;
    }
    if (i !== pied) out.set(pied, i);
  }
  return out;
}

/** Barres que le calcul tient pour solidaires à un nœud, alors que rien ne les y assemble. */
export function supposeesSolidaires(fm: FrameAnalysisModel, assemblees: Assemblees): Set<string> {
  const parNoeud = new Map<number, Set<string>>();
  for (const s of fm.segments) for (const n of [s.a, s.b]) parNoeud.set(n, (parNoeud.get(n) ?? new Set()).add(s.memberId));
  const out = new Set<string>();
  for (const barres of parNoeud.values()) {
    if (barres.size < 2) continue;
    const [premiere, ...autres] = barres;
    const tenues = new Set([premiere as string]);
    for (let change = true; change; ) {
      change = false;
      for (const x of autres) {
        if (tenues.has(x) || ![...tenues].some((y) => assemblees.get(x)?.has(y))) continue;
        tenues.add(x);
        change = true;
      }
    }
    if (tenues.size < barres.size) for (const x of barres) out.add(x);
  }
  return out;
}
