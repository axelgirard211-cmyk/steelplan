import type { SteelGradeId } from '../catalog/types';
import type { MemberRole } from '../geometry/member';
import { contient, longueur2 } from '../geometry/polygone';
import { polygonArea, type Pt2 } from '../geometry/section';
import type { WeldType } from '../geometry/weld';
import { add, cross, distance, dot, normalize, scale, sub, type Vec3 } from '../math/vec3';
import type { ProjectParams } from '../model/project';
import { placeDansLaTole } from '../model/retouches3d';
import { couperDemiPlan, plateFrame } from '../build/connections/geom';
import type { Plate, StructuralModel } from '../build/types';
import type { Face } from './ajuster';
import { auNanometre, Carnet, nanometre, type Retouche } from './carnet';
import { TRONCON_MINI } from './couper';
import type { Creation } from './recopie';
import { ancrer } from './toles';

/**
 * TRACER : barre, tôle, cordon — ce que la main dessine et que le générateur ne
 * pose pas. Et reprendre le contour d'une tôle, qu'elle vienne de l'un ou de l'autre.
 */

const creation = (c: Carnet, id: string): Creation => ({ ...c.rendre(), crees: [id], doubles: 0 });

export interface BarreTracee {
  readonly profil: string;
  readonly nuance: SteelGradeId;
  readonly start: Vec3;
  readonly end: Vec3;
  /** Ce qu'elle est pour le générateur, qui l'assemble en conséquence. */
  readonly role?: MemberRole;
  /** Rotation du profil autour de son axe (degrés). */
  readonly rotation?: number;
  readonly libelle?: string;
}

export function tracerBarre(p: ProjectParams, b: BarreTracee): Creation | null {
  if (distance(b.start, b.end) < TRONCON_MINI) return null;
  const c = new Carnet(p);
  const id = c.barres.ajouter({
    profile: b.profil,
    grade: b.nuance,
    start: auNanometre(b.start),
    end: auNanometre(b.end),
    rotation: b.rotation ?? 0,
    label: b.libelle ?? '',
    ...(b.role === undefined || b.role === 'libre' ? {} : { role: b.role }),
  });
  return creation(c, id);
}

/* ------------------------------------------------------------------ */
/* Tôles                                                               */
/* ------------------------------------------------------------------ */

export type RefusDeContour = 'sommets' | 'aplati' | 'croise';

/** Largeur en deçà de laquelle un contour ne laisse plus de tôle (mm). */
const LARGEUR_MINI = 1;

/** Un contour qui se découpe : trois sommets, une aire, et des bords qui ne se croisent pas. */
export function contourImpossible(pts: readonly Pt2[]): RefusDeContour | null {
  if (pts.length < 3 || pts.length > 500) return 'sommets';
  const cote = (a: Pt2, b: Pt2, q: Pt2): number => Math.sign((b.y - a.y) * (q.z - a.z) - (b.z - a.z) * (q.y - a.y));
  for (let i = 0; i < pts.length; i++) {
    const [a, b] = [pts[i] as Pt2, pts[(i + 1) % pts.length] as Pt2];
    for (let j = i + 2; j < pts.length; j++) {
      if (i === 0 && j === pts.length - 1) continue; // bords voisins
      const [e, f] = [pts[j] as Pt2, pts[(j + 1) % pts.length] as Pt2];
      if (cote(a, b, e) * cote(a, b, f) < 0 && cote(e, f, a) * cote(e, f, b) < 0) return 'croise';
    }
  }
  // En dernier : deux boucles croisées et égales ont, elles aussi, une aire nulle.
  // ⚠ Rapportée au demi-tour, l'aire dit la largeur. L'aire seule laissait passer un trait de trente
  // mètres large d'un demi-millimètre : ni l'atelier ne le découpe, ni rien ne s'y soude.
  const demiTour = pts.reduce((s, a, i) => s + longueur2(a, pts[(i + 1) % pts.length] as Pt2), 0) / 2;
  return Math.abs(polygonArea(pts)) < demiTour * LARGEUR_MINI ? 'aplati' : null;
}

export interface ToleTracee {
  /** Sommets, dans l'espace et dans un même plan : la face contre laquelle elle est posée. */
  readonly sommets: readonly Vec3[];
  /** Vers où elle prend son épaisseur, depuis ce plan. */
  readonly vers: Vec3;
  readonly epaisseur: number;
  readonly nuance: SteelGradeId;
  /** Barre sur laquelle elle est soudée, ou `null` si elle part en vrac. */
  readonly porteur: string | null;
  readonly libelle?: string;
}

export function tracerTole(p: ProjectParams, m: StructuralModel, t: ToleTracee): Creation | RefusDeContour {
  const [q0] = t.sommets;
  if (!q0 || t.sommets.length < 3) return 'sommets';
  const n = normalize(t.vers);
  // Le long de son plus grand bord : c'est ainsi qu'elle se débite et qu'elle se lit sur son plan.
  const bords = t.sommets.map((a, i) => sub(t.sommets[(i + 1) % t.sommets.length] as Vec3, a)).map((d) => sub(d, scale(n, dot(d, n))));
  const u = normalize(bords.reduce((x, y) => (dot(y, y) > dot(x, x) + 1e-6 ? y : x)));
  const v = cross(n, u);
  const brut = t.sommets.map((q) => ({ y: dot(sub(q, q0), u), z: dot(sub(q, q0), v) }));
  const refus = contourImpossible(brut);
  if (refus) return refus;
  const milieu = (k: 'y' | 'z'): number => (Math.min(...brut.map((x) => x[k])) + Math.max(...brut.map((x) => x[k]))) / 2;
  const [cy, cz] = [milieu('y'), milieu('z')];
  const contour = brut.map((x) => ({ y: nanometre(x.y - cy), z: nanometre(x.z - cz) }));
  const origine = add(add(q0, add(scale(u, cy), scale(v, cz))), scale(n, t.epaisseur / 2));
  const c = new Carnet(p);
  const porteur = t.porteur === null ? undefined : m.members.find((x) => x.id === t.porteur);
  const id = c.toles.ajouter({
    nature: 'libre',
    nuance: t.nuance,
    epaisseur: t.epaisseur,
    // Dans le sens direct : c'est celui que la découpe et la 3D attendent.
    contour: polygonArea(contour) > 0 ? contour : [...contour].reverse(),
    trous: [],
    porteur: porteur?.id ?? null,
    ...ancrer(porteur, origine, u, v),
    libelle: t.libelle ?? '',
  });
  return creation(c, id);
}

/** Sommets d'une tôle, dans l'espace, à mi-épaisseur ; ou ceux d'un autre contour dans son plan. */
export function sommetsDe(pl: Plate, contour: readonly Pt2[] = pl.outline): Vec3[] {
  const { u, v } = plateFrame(pl);
  return contour.map((q) => add(pl.origin, add(scale(u, q.y), scale(v, q.z))));
}

/** Donne à une tôle un autre contour ; les trous qui n'y sont plus s'en vont avec la chute. */
export function redessiner(p: ProjectParams, m: StructuralModel, id: string, contour: readonly Pt2[]): Retouche | RefusDeContour {
  const pl = m.plates.find((x) => x.id === id);
  if (!pl) return 'sommets';
  const refus = contourImpossible(contour);
  if (refus) return refus;
  const net = contour.map((q) => ({ y: nanometre(q.y), z: nanometre(q.z) }));
  const c = new Carnet(p);
  const libre = c.toles.lire(id);
  if (libre) {
    c.toles.poser(id, { ...libre, contour: net, trous: libre.trous.filter((h) => contient(net, h.at)) });
    return c.rendre();
  }
  c.completer('toles', id, { contour: net });
  const perdus = pl.holes.filter((h) => !contient(net, h.at)).map(placeDansLaTole);
  if (perdus.length > 0) {
    const r = c.lire('trousDeTole', id) ?? { rebouches: [], ajoutes: [] };
    const deLaMain = new Set(r.ajoutes.map(placeDansLaTole));
    c.poser('trousDeTole', id, {
      rebouches: [...new Set([...r.rebouches, ...perdus.filter((x) => !deLaMain.has(x))])],
      ajoutes: r.ajoutes.filter((h) => !perdus.includes(placeDansLaTole(h))),
    });
  }
  return c.rendre();
}

/** Coupe une tôle suivant une face, et garde le côté où se trouve `garder`. */
export function rogner(p: ProjectParams, m: StructuralModel, id: string, face: Face, garder: Vec3): Retouche | RefusDeContour {
  const pl = m.plates.find((x) => x.id === id);
  if (!pl) return 'sommets';
  const contour = contourRogne(pl, face, garder);
  return contour ? redessiner(p, m, id, contour) : 'aplati';
}

/** Ce qui resterait d'une tôle coupée suivant une face ; `null` si la face est dans son plan. */
export function contourRogne(pl: Plate, face: Face, garder: Vec3): Pt2[] | null {
  const { u, v } = plateFrame(pl);
  const n = { y: dot(face.normale, u), z: dot(face.normale, v) };
  const l = Math.hypot(n.y, n.z);
  if (l < 0.02) return null;
  const c = dot(sub(face.point, pl.origin), face.normale) / l;
  const [ny, nz] = [n.y / l, n.z / l];
  const g = sub(garder, pl.origin);
  const cote = dot(g, u) * ny + dot(g, v) * nz <= c ? 1 : -1;
  return couperDemiPlan(pl.outline, { y: ny * cote, z: nz * cote }, c * cote);
}

/* ------------------------------------------------------------------ */
/* Cordons                                                             */
/* ------------------------------------------------------------------ */

export interface CordonTrace {
  readonly type: WeldType;
  readonly gorge: number;
  readonly longueur: number;
  readonly continu: boolean;
  /** Pièce porteuse, puis pièce soudée sur elle. */
  readonly entre: readonly [string, string];
  readonly at: Vec3;
}

export function tracerCordon(p: ProjectParams, m: StructuralModel, s: CordonTrace): Creation | null {
  const [a, b] = s.entre;
  const existe = (id: string): boolean => [m.members, m.haunches, m.plates].some((l) => l.some((x) => x.id === id));
  if (a === b || !existe(a) || !existe(b)) return null;
  const c = new Carnet(p);
  return creation(c, c.soudures.ajouter({ ...s, at: auNanometre(s.at) }));
}
