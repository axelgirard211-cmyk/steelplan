import { getProfile } from '../catalog/index';
import { coupeDroite, lireCoupe, type Bout, type CoupeDAbout } from '../geometry/coupeDAbout';
import type { Hole } from '../geometry/holes';
import { memberFrame, type Member } from '../geometry/member';
import { add, cross, distance, dot, length, normalize, scale, sub, type Vec3 } from '../math/vec3';
import type { FreeMember, ProjectParams } from '../model/project';
import { placeDuTrou, type RetoucheDeBarre, type RetoucheDeTole, type ToleLibre, type TrouDeBarre } from '../model/retouches3d';
import { buildProject } from '../build/buildProject';
import { distanceAuSegment, longueurAxe, plateFrame, proche } from '../build/connections/geom';
import type { Haunch, Plate, StructuralModel } from '../build/types';
import { placeDe, poserLibre } from './barres';
import { auNanometre, Carnet, nanometre, type Lacunaire, type Retouche } from './carnet';
import { lexique, type Lexique } from './lexique';
import type { Mouvement } from './mouvement';
import { ancrer } from './toles';

/** Ce qu'une commande a créé. */
export interface Creation extends Retouche {
  /** Pièces nouvelles, par identifiant de modèle. */
  readonly crees: readonly string[];
  /** Pièces qui étaient déjà là, à la même place, et que l'on n'a donc pas doublées. */
  readonly doubles: number;
}

/** De la pièce d'origine à sa recopie, pour un même mouvement. */
export type Noms = Map<string, string>;

/**
 * RECOPIER UNE PIÈCE FABRIQUÉE.
 *
 * Une pièce recopiée est LA MÊME pièce : mêmes tôles soudées, mêmes trous, donc
 * le même repère et le même plan d'atelier, fabriquée une fois de plus. Le
 * générateur assemble de lui-même ce qui a de quoi l'être à la nouvelle place —
 * un portique recopié y a ses genoux et ses pieds. Ce qu'il ne retrouve pas, faute
 * de voisine, est recopié tel quel.
 *
 * ⚠ On construit donc d'abord avec les barres seules, puis on compare, et l'on
 * n'ajoute que ce qui manque. Tout recopier doublerait chaque platine.
 */
export class Recopie {
  readonly lx: Lexique;
  readonly c: Carnet;
  private readonly crees = new Set<string>();
  private doubles = 0;
  private readonly toles: { readonly pl: Plate; readonly t: Mouvement; readonly noms: Noms; readonly porteur: string | null | undefined }[] = [];
  private readonly trous = new Map<string, { readonly trous: readonly Hole[]; readonly rebouches: readonly string[] }>();
  private readonly provisoires: { readonly id: string; readonly soudee: boolean; readonly noms: Noms; readonly de: string }[] = [];
  private readonly jarrets: { readonly id: string; readonly noms: Noms; readonly de: string }[] = [];
  private readonly tendus: { readonly id: string; readonly bout: Bout; readonly q: Vec3 }[] = [];
  private readonly tables: { readonly noms: Noms; readonly t: Mouvement; readonly remplace: boolean }[] = [];

  constructor(
    private readonly p: ProjectParams,
    private readonly m: StructuralModel,
  ) {
    this.lx = lexique(m);
    this.c = new Carnet(p);
  }

  /** Une série de recopies par un même mouvement ; `remplace` si l'original s'en va. */
  serie(t: Mouvement, remplace = false): Noms {
    const noms: Noms = new Map();
    this.tables.push({ noms, t, remplace });
    return noms;
  }

  /** La barre `b`, menée par `t`, avec tout ce qu'elle porte. */
  barre(b: Member, t: Mouvement, noms: Noms, champs: Partial<FreeMember> = {}): void {
    const vers = { start: t.point(b.start), end: t.point(b.end), up: t.direction(memberFrame(b).az), mirrored: t.retourne !== b.mirrored };
    const deja = this.jumelle(b, vers.start, vers.end);
    if (deja) {
      noms.set(b.id, deja);
      this.doubles += 1;
      return;
    }
    const [start, end] = this.tendue(b);
    const id = this.ajouter(b, poserLibre(enBarreLibre(b, champs), { ...vers, start: t.point(start), end: t.point(end) }));
    noms.set(b.id, id);
    for (const [bout, q, tendu] of [['start', b.start, start], ['end', b.end, end]] as const) if (tendu !== q) this.tendus.push({ id, bout, q: t.point(q) });
    this.trous.set(id, { trous: b.holes, rebouches: this.p.retouches3d.trousDeBarre[b.id]?.rebouches ?? [] });
  }

  /** Une barre nouvelle, écrite comme on la veut, et les trous qu'elle doit porter. */
  neuve(b: Omit<FreeMember, 'id'>, trous: readonly Hole[], rebouches: readonly string[], fiche: Lacunaire<RetoucheDeBarre>): string {
    const id = this.c.barres.ajouter(b);
    this.crees.add(id);
    this.trous.set(id, { trous, rebouches });
    this.c.poser('barres', id, fiche);
    return id;
  }

  /** Une barre du générateur, effacée, qui revient à sa place avec les trous de la main. */
  rendue(id: string, trous: readonly Hole[], rebouches: readonly string[]): void {
    this.trous.set(id, { trous, rebouches });
    this.crees.add(id);
  }

  /**
   * Une pièce qui n'a de raison d'être que si le reste du modèle ne la donne pas
   * déjà : l'échantignolle d'une panne recopiée. En double, ou — `soudee` — sans rien
   * qui la porte, elle est retirée une fois le modèle construit.
   */
  provisoire(b: Member, t: Mouvement, noms: Noms, soudee: boolean): void {
    if (noms.has(b.id)) return;
    const id = this.ajouter(b, poserLibre(enBarreLibre(b, {}), { ...placeDe(b), start: t.point(b.start), end: t.point(b.end), up: t.direction(memberFrame(b).az), mirrored: t.retourne !== b.mirrored }));
    noms.set(b.id, id);
    this.trous.set(id, { trous: b.holes, rebouches: [] });
    this.provisoires.push({ id, soudee, noms, de: b.id });
  }

  jarret(h: Haunch, t: Mouvement, noms: Noms): void {
    const [racine, pointe] = [auNanometre(t.point(h.root)), auNanometre(t.point(h.tip))];
    const deja = this.m.haunches.find((x) => x.profileId === h.profileId && proche(x.root, racine) && proche(x.tip, pointe) && !this.efface('jarrets', x.id));
    if (deja) {
      noms.set(h.id, deja.id);
      this.doubles += 1;
      return;
    }
    const id = this.c.jarrets.ajouter({ profil: h.profileId, nuance: h.grade, racine, pointe, bas: t.direction(h.down), hauteur: h.rootDepth, libelle: copie(h.position) });
    noms.set(h.id, id);
    this.crees.add(id);
    this.jarrets.push({ id, noms, de: h.id });
  }

  /** Cette pièce vient-elle d'être recopiée, ou était-elle déjà là ? */
  neuf(id: string | undefined): boolean {
    return id !== undefined && this.crees.has(id);
  }

  /** `porteur` : la pièce qui la porte à sa nouvelle place, `undefined` pour la retrouver. */
  tole(pl: Plate, t: Mouvement, noms: Noms, porteur?: string | null): void {
    this.toles.push({ pl, t, noms, porteur });
  }

  /** Construire, comparer, compléter. */
  rendre(): Creation {
    let n = this.construire();
    if (this.trier(n)) n = this.construire();
    if (this.poserLesToles(n)) n = this.construire();
    this.percerCeQuiManque(n);
    return { ...this.c.rendre(), crees: [...this.crees], doubles: this.doubles };
  }

  private construire(): StructuralModel {
    return buildProject({ ...this.p, ...this.c.rendre() });
  }

  private ajouter(b: Member, x: FreeMember): string {
    const { id: _, ...reste } = x;
    const { coupeDebut, coupeFin, entailles, sansGrugeage } = this.p.retouches3d.barres[b.id] ?? {};
    const id = this.c.barres.ajouter(reste);
    this.crees.add(id);
    // Une coupe donnée à la main reste une coupe donnée à la main : un nœud ne la reprend pas.
    if (coupeDebut || coupeFin || entailles || sansGrugeage) this.c.poser('barres', id, { coupeDebut, coupeFin, entailles, sansGrugeage });
    return id;
  }

  private efface(famille: 'barres' | 'jarrets', id: string): boolean {
    return this.c.lire(famille, id)?.efface === true;
  }

  /** La même barre, déjà là à un millimètre près : la recopier la compterait deux fois. */
  private jumelle(b: Member, start: Vec3, end: Vec3): string | null {
    for (const x of this.m.members) {
      if (x.role !== b.role || x.profileId !== b.profileId || !memeSegment(x.start, x.end, start, end)) continue;
      if (!this.efface('barres', x.id) && !(x.id.startsWith('LIBRE-') && !this.c.barres.lire(x.id))) return x.id;
    }
    for (const id of this.crees) {
      const x = this.c.barres.lire(id);
      if (x && x.role === b.role && x.profile === b.profileId && memeSegment(x.start, x.end, start, end)) return id;
    }
    return null;
  }

  /**
   * Une diagonale, prolongée jusqu'aux AXES des pièces qui la portent : c'est là
   * que le générateur l'attache, et de là qu'il la raccourcit.
   *
   * ⚠ Suivant ses PLATS, qui vont de nœud à nœud. Sous une ferme, le tube est tenu
   * d'un côté de l'arbalétrier : il s'en écarte de quelques dixièmes de degré, et
   * sa copie, menée suivant lui, arrivait six centimètres à côté.
   */
  tendue(b: Member): [Vec3, Vec3] {
    if (b.role !== 'contreventement') return [b.start, b.end];
    const appuis = this.lx.appuis(b.id);
    return (['start', 'end'] as const).map((bout) => {
      const s = appuis[bout] ? this.lx.barres.get(appuis[bout] as string) : undefined;
      const plat = this.lx.soudees(b.id).map((x) => this.lx.toles.get(x)).find((x) => x?.kind === 'plat-tube' && distance(x.origin, b[bout]) < distance(x.origin, b[bout === 'start' ? 'end' : 'start']));
      if (!s || !plat) return b[bout];
      const [f, a] = [memberFrame(s), normalize(plat.u)];
      const q = add(plat.origin, scale(a, auPlusPres(plat.origin, a, s.start, f.ax) ?? 0));
      // De l'axe de la cornière au plan de la ferme, où se croisent les barres.
      const pr = getProfile(s.profileId);
      return s.role === 'membrure-sup' && pr.shape === 'L' ? sub(q, scale(f.ay, pr.cy + this.p.connections.gusset.thickness / 2)) : q;
    }) as [Vec3, Vec3];
  }

  /** Cornières et jarrets en trop, et diagonales restées en l'air. */
  private trier(n: StructuralModel): boolean {
    let change = false;
    for (const { id, noms, de } of this.jarrets) {
      const x = n.haunches.find((h) => h.id === id);
      const double = x ? n.haunches.find((h) => h.id !== id && h.profileId === x.profileId && proche(h.root, x.root) && proche(h.tip, x.tip)) : undefined;
      if (!double) continue;
      this.c.jarrets.retirer(id);
      this.crees.delete(id);
      noms.set(de, double.id);
      change = true;
    }
    const parId = new Map(n.members.map((x) => [x.id, x]));
    for (const { id, soudee, noms, de } of this.provisoires) {
      const x = parId.get(id);
      const double = x ? n.members.find((y) => y.id !== id && y.role === x.role && y.profileId === x.profileId && memeSegment(y.start, y.end, x.start, x.end)) : undefined;
      if (x && !double && (!soudee || x.porteur !== null)) continue;
      this.c.barres.retirer(id);
      this.crees.delete(id);
      this.trous.delete(id);
      if (double) noms.set(de, double.id);
      else noms.delete(de);
      change = true;
    }
    if (this.tendus.length > 0) {
      const lx = lexique(n);
      for (const { id, bout, q } of this.tendus) {
        const x = this.c.barres.lire(id);
        if (!x || lx.appuis(id)[bout] !== null) continue;
        this.c.barres.poser(id, { ...x, [bout]: auNanometre(q) });
        change = true;
      }
    }
    return change;
  }

  /** Les tôles que le générateur n'a pas reposées, et ce que la main avait changé des autres. */
  private poserLesToles(n: StructuralModel): boolean {
    let change = false;
    const r = this.p.retouches3d;
    const parNom = new Map(n.plates.map((pl) => [pl.id, pl]));
    const parNature = new Map<string, Plate[]>();
    for (const pl of n.plates) parNature.set(pl.kind, [...(parNature.get(pl.kind) ?? []), pl]);
    for (const { pl, t, noms, porteur } of this.toles) {
      if (noms.has(pl.id)) continue;
      const f = plateFrame(pl);
      const [o, u, v] = [t.point(pl.origin), t.direction(f.u), t.direction(f.v)];
      const normale = cross(u, v);
      const reposee =
        parNom.get(traduire(pl.id, noms) ?? '') ??
        parNature.get(pl.kind)?.find((x) => distance(x.origin, o) < 2 && Math.abs(dot(plateFrame(x).n, normale)) > 0.9999);
      if (reposee) {
        noms.set(pl.id, reposee.id);
        continue;
      }
      const b = porteur !== undefined ? (porteur === null ? undefined : barreDe(n, porteur)) : barreDe(n, noms.get(pl.porteur ?? '') ?? '') ?? this.quiLaPorte(n, pl, t);
      const libre: Omit<ToleLibre, 'id'> = {
        nature: pl.kind,
        nuance: pl.grade,
        epaisseur: pl.thickness,
        contour: pl.outline,
        trous: pl.holes,
        porteur: b?.id ?? null,
        ...ancrer(b, o, u, v),
        libelle: copie(pl.position),
      };
      const id = this.c.toles.ajouter(libre);
      noms.set(pl.id, id);
      this.crees.add(id);
      change = true;
    }
    for (const { noms, t, remplace } of this.tables) {
      for (const [id, x] of Object.entries(r.toles)) change = this.reporter('toles', id, noms, parNom, tournee(x, t), remplace) || change;
      for (const [id, x] of Object.entries(r.trousDeTole)) change = this.reporter('trousDeTole', id, noms, parNom, x, remplace) || change;
    }
    if (Object.keys(r.soudures).length > 0 || r.souduresLibres.length > 0) change = this.souder(change ? this.construire() : n) || change;
    return change;
  }

  /** Ce que la main avait changé d'une pièce du générateur, changé de même sur sa recopie. */
  private reporter<K extends 'toles' | 'trousDeTole' | 'soudures'>(
    famille: K,
    id: string,
    noms: Noms,
    connues: ReadonlyMap<string, unknown>,
    fiche: ProjectParams['retouches3d'][K][string],
    remplace: boolean,
  ): boolean {
    const nom = traduire(id, noms);
    if (nom === null || nom === id || !connues.has(nom) || (this.c.lire(famille, nom) && !remplace)) return false;
    this.c.poser(famille, nom, fiche as Lacunaire<ProjectParams['retouches3d'][K][string]>);
    if (remplace) this.c.poser(famille, id, null);
    return true;
  }

  private souder(n: StructuralModel): boolean {
    let change = false;
    const r = this.p.retouches3d;
    const cordons = new Map(n.welds.map((w) => [w.id, w]));
    for (const { noms, t, remplace } of this.tables) {
      for (const [id, x] of Object.entries(r.soudures)) change = this.reporter('soudures', id, noms, cordons, x, remplace) || change;
      for (const s of remplace ? [] : r.souduresLibres) {
        const [a, b] = s.entre.map((x) => noms.get(x));
        if (!a || !b || (a === s.entre[0] && b === s.entre[1])) continue;
        const { id: _, ...reste } = s;
        this.crees.add(this.c.soudures.ajouter({ ...reste, entre: [a, b], at: auNanometre(t.point(s.at)) }));
        change = true;
      }
    }
    return change;
  }

  /** La barre qui tient, à l'arrivée, la place qu'avait celle où la tôle est soudée. */
  private quiLaPorte(n: StructuralModel, pl: Plate, t: Mouvement): Member | undefined {
    const avant = this.lx.barres.get(pl.porteur ?? '');
    if (!avant) return undefined;
    const { ax } = memberFrame(avant);
    const q = t.point(add(avant.start, scale(ax, Math.max(0, Math.min(longueurAxe(avant), dot(sub(pl.origin, avant.start), ax))))));
    const vers = t.direction(ax);
    return n.members.find((x) => Math.abs(dot(memberFrame(x).ax, vers)) > 0.999 && distanceAuSegment(q, x) < 5);
  }

  /** Les trous d'origine que rien n'a repercés : la pièce est la même, percée de même. */
  private percerCeQuiManque(n: StructuralModel): void {
    const parId = new Map(n.members.map((x) => [x.id, x]));
    for (const [id, { trous, rebouches }] of this.trous) {
      const b = parId.get(id);
      if (!b || !this.crees.has(id)) continue;
      const l = longueurAxe(b);
      const places = new Set(b.holes.map((h) => placeDuTrou(h, l)));
      const manquants = trous.filter((h) => !b.holes.some((k) => remplace(k, h)));
      const fermes = rebouches.filter((x) => places.has(x));
      if (manquants.length + fermes.length > 0) this.c.poser('trousDeBarre', id, { rebouches: fermes, ajoutes: manquants.map((h) => trouDeLaMain(h, l)) });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Écritures                                                           */
/* ------------------------------------------------------------------ */

/** Une barre du modèle, écrite comme une barre ajoutée : à elle de porter ses coupes et son rôle. */
export function enBarreLibre(b: Member, champs: Partial<FreeMember>): FreeMember {
  const coupe = (bout: Bout): CoupeDAbout | undefined => {
    if (b.arretes?.includes(bout)) return undefined; // là où elle va, une autre poutre l'arrêtera, ou aucune
    const c = lireCoupe(b, bout);
    const d = coupeDroite(bout);
    return Math.abs(c.retrait) < 1e-3 && length(sub(c.normale, d.normale)) < 1e-6 ? undefined : { retrait: nanometre(c.retrait), normale: c.normale };
  };
  const [coupeDebut, coupeFin] = [coupe('start'), coupe('end')];
  return {
    id: '',
    profile: b.profileId,
    grade: b.grade,
    start: b.start,
    end: b.end,
    rotation: 0,
    label: copie(b.position),
    ...(b.role === 'libre' ? {} : { role: b.role }),
    ...(coupeDebut ? { coupeDebut } : {}),
    ...(coupeFin ? { coupeFin } : {}),
    ...champs,
  };
}

export const copie = (position: string): string => (position === '' || position.endsWith('(copie)') ? position : `${position} (copie)`);

/** Un trou du modèle, écrit comme un trou percé à la main, depuis l'about le plus proche. */
export function trouDeLaMain(h: Pick<Hole, 's' | 'at' | 'd' | 'through'>, l: number): TrouDeBarre {
  const fin = h.s > l / 2;
  return { s: nanometre(fin ? l - h.s : h.s), at: { y: nanometre(h.at.y), z: nanometre(h.at.z) }, d: h.d, through: h.through, ...(fin ? { depuis: 'fin' as const } : {}) };
}

/** Le trou `k` tient-il lieu de `h` ? Le même, ou celui d'un assemblage reposé à quelques centimètres. */
function remplace(k: Hole, h: Hole): boolean {
  if (k.through !== h.through) return false;
  const [y, z] = [Math.abs(k.at.y - h.at.y), Math.abs(k.at.z - h.at.z)];
  if (Math.abs(k.s - h.s) < 1 && y < 1 && z < 1) return true;
  // Sur la même paroi seulement : la semelle haute ne remplace pas la basse.
  return (h.through === 'z' ? z : y) < 20 && Math.hypot(k.s - h.s, y, z) < 40;
}

/** La même fiche, écrite pour une tôle que ce mouvement emmène : la place que la main lui a donnée se dit dans les axes du chantier. */
export const tournee = (x: RetoucheDeTole, t: Mouvement): RetoucheDeTole => ({
  ...x,
  ...(x.deplacement ? { deplacement: auNanometre(t.direction(x.deplacement)) } : {}),
  ...(x.u ? { u: t.direction(x.u) } : {}),
  ...(x.v ? { v: t.direction(x.v) } : {}),
});

/** Le nom d'une tôle ou d'un cordon, quand les pièces dont il tire son nom ont été recopiées. */
export function traduire(id: string, noms: ReadonlyMap<string, string>): string | null {
  const exact = noms.get(id);
  if (exact !== undefined) return exact;
  const gc = id.indexOf('-GC-');
  if (gc > 0) {
    // Gousset de contreventement : « <appui>-GC-<tube>-<bout> », et ses cordons.
    const appui = noms.get(id.slice(0, gc));
    const tube = traduire(id.slice(gc + 4), noms);
    return appui !== undefined && tube !== null ? `${appui}-GC-${tube}` : null;
  }
  for (let i = id.lastIndexOf('-'); i > 0; i = id.lastIndexOf('-', i - 1)) {
    const x = noms.get(id.slice(0, i));
    if (x !== undefined) return x + id.slice(i);
  }
  return null;
}

const barreDe = (n: StructuralModel, id: string): Member | undefined => (id ? n.members.find((x) => x.id === id) : undefined);

const memeSegment = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): boolean => (proche(a, c) && proche(b, d)) || (proche(a, d) && proche(b, c));

/** Abscisse, depuis `q` selon `u`, du point le plus proche de la droite (o, v) ; `null` si elles sont parallèles. */
function auPlusPres(q: Vec3, u: Vec3, o: Vec3, v: Vec3): number | null {
  const n = cross(u, v);
  const l2 = dot(n, n);
  return l2 < 0.01 ? null : dot(cross(sub(o, q), v), n) / l2;
}

/** Une diagonale qui n'est pas un tube reste telle que tracée. */
export const estUnTube = (b: Member): boolean => b.role === 'contreventement' && getProfile(b.profileId).shape === 'CHS';
