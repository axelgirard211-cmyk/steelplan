import { estAnnotation, type CoteDessin } from './annotations';
import { dansLePolygone, distanceA, emprise, transformer, type Affine } from './geometrie2d';
import type { EntiteDessin, RetouchesDePlanche } from './retouches';
import { estDeLaFeuille, pt, type Bbox, type Mesurage, type Pt } from './scene';
import type { Sheet } from './sheet';
import { plusPetite, SUR_PLACE, vueDuTrait, vuesDe, vuesDesTraits, type VueSituee } from './vues2d';

/**
 * LA RÈGLE — ce que vaut en vrai une longueur prise sur la planche, et le chemin inverse.
 *
 * ⚠ Une planche n'a pas qu'une échelle. Une platine s'y dessine au 1:10 à côté d'une
 * élévation au 1:20, et une barre de douze mètres y saute ce qui n'a rien à montrer.
 * Mesurée à l'échelle du cartouche, la platine faisait le double de sa taille, et la barre
 * la moitié de sa longueur. On mesure donc dans la vue où l'on est ; dans la marge, dans la
 * plus proche : le trait qui dépasse d'une platine se compte encore comme elle. Un tableau, lui,
 * n'a pas d'échelle, et n'en prive pas ce qui est autour.
 *
 * ⚠ Un trait sorti de sa vue retient comment il s'y mesurait (`poser.ts`) : son échelle, ou le
 * nom de celle qu'il a emportée. Il le dit alors mieux que l'endroit où il est.
 */

export type Trait = Exclude<EntiteDessin, { readonly kind: 'cote' | 'cote-rayon' | 'cote-angle' | 'repere' }>;
export type Ligne = Extract<Trait, { readonly kind: 'ligne' }>;

/** Un texte n'a pas de taille en vrai, ni l'aplat blanc qui le détache du dessin. */
export const aUneTaille = (e: EntiteDessin | undefined): e is Trait => e !== undefined && !estAnnotation(e) && e.kind !== 'texte' && !(e.kind === 'remplissage' && e.gris >= 1);

/** Sur le bord d'une vue, on est encore dedans (mm papier). */
export const BORD = 0.05;
/** Celle d'une feuille, ou d'un objet qui a gardé son échelle. */
export const PARTOUT: Bbox = { min: pt(-Infinity, -Infinity), max: pt(Infinity, Infinity) };
export const dansLa = ({ min, max }: Bbox, { x, y }: Pt): boolean => x >= min.x - BORD && x <= max.x + BORD && y >= min.y - BORD && y <= max.y + BORD;
/** Ce qui sépare ce point de la vue (mm papier) ; dedans, rien. */
function loinDe({ zone: { min, max }, retour }: VueSituee, p: Pt): number {
  const { x, y } = retour.point(p);
  return Math.hypot(Math.max(min.x - x, 0, x - max.x), Math.max(min.y - y, 0, y - max.y)) / retour.facteur;
}
export const contient = (v: VueSituee, p: Pt): boolean => loinDe(v, p) <= BORD;

/* ---------------- Le long d'une vue interrompue ---------------- */

/** Abscisse réelle d'une abscisse papier, à une constante près : ce que la vue saute est compté. */
const reelle = ({ echelle, sauts = [] }: Mesurage, x: number): number =>
  sauts.reduce((s, { x0, x1, reel }) => s + Math.max(0, Math.min(1, (x - x0) / (x1 - x0))) * (reel - (x1 - x0) * echelle), x * echelle);

/** Ce que l'on parcourt en vrai de l'abscisse `x`, quand on avance de `dx` sur le papier. */
const parcouru = (v: Mesurage, x: number, dx: number): number => (v.sauts ? reelle(v, x + dx) - reelle(v, x) : dx * v.echelle);

/** De combien avancer sur le papier pour parcourir `l` en vrai. ⚠ Une longueur sautée se parcourt aussi : on peut s'arrêter dedans. */
function avancer(v: Mesurage, x: number, l: number): number {
  if (!v.sauts) return l / v.echelle;
  const vrai = reelle(v, x) + l;
  let but = vrai / v.echelle;
  for (const { x0, x1, reel } of [...v.sauts].sort((a, b) => a.x0 - b.x0)) {
    const avant = reelle(v, x0);
    if (vrai <= avant) break;
    but = vrai < avant + reel ? x0 + ((vrai - avant) / reel) * (x1 - x0) : x1 + (vrai - avant - reel) / v.echelle;
  }
  return but - x;
}

/* ---------------- Les directions d'une vue que l'on a tournée ---------------- */

/** Une direction de la feuille, telle qu'elle était dans la vue avant qu'on la tourne ; et l'inverse. */
function tournee({ rotation, miroir }: Affine, { x, y }: Pt): Pt {
  const [c, s, m] = [Math.cos(rotation), Math.sin(rotation), miroir ? -1 : 1];
  return pt(x * c - m * y * s, x * s + m * y * c);
}
function rendue({ rotation, miroir }: Affine, { x, y }: Pt): Pt {
  const [c, s, m] = [Math.cos(rotation), Math.sin(rotation), miroir ? -1 : 1];
  return pt(x * c + y * s, m * (y * c - x * s));
}

/* ---------------- Mesurer dans une vue ---------------- */

/** Ce que vaut en vrai 1 mm de papier, là où est cette vue. */
export const facteurDe = (v: VueSituee): number => v.echelle * v.retour.facteur;

/** De `a` à `b` en vrai (mm), mesuré dans cette vue. */
export function cheminDans(v: VueSituee, a: Pt, b: Pt): Pt {
  const [A, B] = [v.retour.point(a), v.retour.point(b)];
  return rendue(v.retour, pt(parcouru(v, A.x, B.x - A.x), (B.y - A.y) * v.echelle));
}

/** Le point à `l` mm réels de `a` dans cette direction de la feuille, mesurés dans cette vue. */
function allerDans(v: VueSituee, a: Pt, u: Pt, l: number): Pt {
  const [U, x, but, sens] = [tournee(v.retour, u), v.retour.point(a).x, Math.abs(l), Math.sign(l)];
  let haut = but / v.echelle;
  if (v.sauts) {
    // ⚠ Une vue interrompue n'avance pas partout du même pas : on cherche où le compte y est.
    const fait = (t: number): number => Math.hypot(parcouru(v, x, sens * t * U.x), t * U.y * v.echelle);
    let bas = 0;
    for (let k = 0; k < 60 && haut - bas > 1e-12; k++) {
      const t = (bas + haut) / 2;
      if (fait(t) < but) bas = t;
      else haut = t;
    }
  }
  const t = (sens * haut) / v.retour.facteur;
  return pt(a.x + t * u.x, a.y + t * u.y);
}

/* ---------------- Les objets, et ce qui est dessus ---------------- */

/** Un trait, et la vue où il se mesure. ⚠ Elle mesure aussi ce qui est sur lui : des vues que la main a menées se recouvrent, et l'endroit ne dit plus laquelle. */
interface Trace {
  readonly e: Trait;
  readonly zone: Bbox;
  readonly vue: VueSituee;
  /** Il a emporté la sienne : elle mesure ce qu'il entoure, s'il est fermé. ⚠ Sauf un cadre de feuille : il entoure toutes les vues. */
  readonly seul: boolean;
}

/** ⚠ Un geste ne change que quelques traits sur des milliers : la place des autres ne se recalcule pas. */
const zones = new WeakMap<Trait, Bbox>();
function zoneDe(e: Trait): Bbox {
  let z = zones.get(e);
  if (!z) zones.set(e, (z = emprise([e])));
  return z;
}

/** Une vue sans bords, à cette échelle. */
export const aSonEchelle = (echelle: number): VueSituee => ({ echelle, zone: PARTOUT, retour: SUR_PLACE });
/** Ce point est sur ce trait ; ou au centre d'un rond, par où l'on cote un trou. */
export const passePar = (e: Trait, p: Pt): boolean => distanceA(p, e) <= BORD || ((e.kind === 'arc' || e.kind === 'cercle') && Math.hypot(p.x - e.c.x, p.y - e.c.y) <= BORD);
function entoure(e: Trait, p: Pt): boolean {
  if (e.kind === 'cercle') return Math.hypot(p.x - e.c.x, p.y - e.c.y) <= e.r;
  if (e.kind === 'polyligne') return e.fermee && dansLePolygone(p, e.points);
  return (e.kind === 'hachure' || e.kind === 'remplissage') && dansLePolygone(p, e.contour);
}
const aireDe = ({ zone: { min, max } }: Trace): number => (max.x - min.x) * (max.y - min.y);
const parTaille = (l: Trace[]): Trace[] => (l.length < 2 ? l : l.sort((a, b) => plusPetite(aireDe(a), aireDe(b))));
/** Rien n'y est sauté, et elles sont à la même échelle : ce qui est dans l'une se mesure à ce qui est dans l'autre. */
const pareilles = (v: VueSituee, w: VueSituee): boolean => !v.sauts && !w.sauts && Math.abs(facteurDe(v) / facteurDe(w) - 1) < 1e-9;
/** La plus petite de ces vues où sont tous ces points. */
const ou = (l: readonly VueSituee[], ...points: readonly Pt[]): VueSituee | undefined => l.find((v) => points.every((p) => contient(v, p)));

export class Regle {
  private readonly feuille: VueSituee;
  private readonly traces: readonly Trace[];
  /** Celles de la planche elle-même, et celles d'entre elles qui ont une échelle. */
  private readonly tracees: readonly VueSituee[];
  private readonly mesurees: readonly VueSituee[];
  /** Une par échelle : deux objets qui ont gardé la même se mesurent l'un par rapport à l'autre. */
  private readonly echellesGardees = new Map<number, VueSituee>();

  constructor(
    /** Une planche qui n'annonce pas ses vues n'en a qu'une, à cette échelle. */
    { echelle, sansEchelle }: Mesurage,
    /** De la plus petite à la plus grande. */
    readonly vues: readonly VueSituee[] = [],
    /** Ce que l'on y voit : ce que la main y a dessiné, et ce que la planche a tracé dans une vue. */
    objets: readonly EntiteDessin[] = [],
    /** La vue où elle a tracé chacun de ses traits. */
    private readonly origines: ReadonlyMap<EntiteDessin, VueSituee> = new Map(),
  ) {
    this.feuille = { ...aSonEchelle(echelle), ...(sansEchelle ? { sansEchelle } : {}) };
    this.tracees = vues.filter((v) => v.id === undefined);
    this.mesurees = this.tracees.filter((v) => !v.sansEchelle);
    this.traces = objets.flatMap((e) => (aUneTaille(e) ? [{ e, zone: zoneDe(e), vue: this.vueDe(e), seul: this.sienne(e) !== undefined && !estDeLaFeuille(e) }] : []));
  }

  /** Celle que ce trait dit être la sienne, s'il en dit une. */
  private sienne(e: Trait): VueSituee | undefined {
    if (e.echelle) {
      const v = this.echellesGardees.get(e.echelle) ?? aSonEchelle(e.echelle);
      this.echellesGardees.set(e.echelle, v);
      return v;
    }
    const nom = vueDuTrait(e);
    return nom === undefined ? undefined : this.vues.find((v) => v.id === nom);
  }

  /** Les objets qui passent par ce point, et ceux-ci suivis de ceux qui l'entourent ; les plus petits d'abord. */
  private en(p: Pt): { readonly sur: readonly Trace[]; readonly tous: readonly Trace[] } {
    const la = this.traces.filter(({ e, zone }) => dansLa(zone, p) || e.kind === 'arc');
    const sur = parTaille(la.filter(({ e }) => passePar(e, p)));
    return { sur, tous: [...sur, ...parTaille(la.filter((x) => x.seul && !sur.includes(x) && entoure(x.e, p)))] };
  }

  private laPlusProche(a: Pt, b: Pt): VueSituee {
    let [mieux, dMin] = [this.feuille, Infinity];
    for (const v of this.mesurees) {
      const d = Math.min(loinDe(v, a), loinDe(v, b));
      if (d < dMin) [mieux, dMin] = [v, d];
    }
    return mieux;
  }

  /**
   * Ce qui mesure de `a` à `b` : ce qui mesure les objets où ils sont, celle de ces vues qui les
   * contient tous les deux, ou la plus petite ; sinon, ce qui mesure l'un, puis l'autre.
   */
  entre(a: Pt, b: Pt): VueSituee {
    const [A, B] = [this.en(a), this.en(b)];
    const commune = (la: readonly Trace[], lb: readonly Trace[]): VueSituee | undefined => {
      const aussi = (l: readonly Trace[], p: Pt): Trace | undefined => l.find(({ vue }) => vue.zone !== PARTOUT && contient(vue, p));
      return (la.find((x) => lb.some((y) => x.vue === y.vue)) ?? la.find((x) => lb.some((y) => pareilles(x.vue, y.vue))) ?? aussi(la, b) ?? aussi(lb, a))?.vue;
    };
    // ⚠ Une platine collée au 1:10 entoure ce qui passe dessous : ce qui passe par là le dit mieux qu'elle.
    const surDeuxTraits = A.sur.length > 0 && B.sur.length > 0 ? commune(A.sur, B.sur) : undefined;
    return surDeuxTraits ?? commune(A.tous, B.tous) ?? ou(this.vues, a, b) ?? A.tous[0]?.vue ?? ou(this.vues, a) ?? B.tous[0]?.vue ?? ou(this.vues, b) ?? this.laPlusProche(a, b);
  }

  /** Ce qui mesure un objet de la planche : ce qu'il en dit lui-même, la vue où elle l'a tracé, ou celle où il est. */
  vueDe(e: EntiteDessin): VueSituee {
    const [a, b] = boutsDe(e);
    if (estAnnotation(e)) return this.entre(a, b);
    return this.sienne(e) ?? this.origines.get(e) ?? ou(this.tracees, a, b) ?? ou(this.tracees, a) ?? ou(this.tracees, b) ?? this.laPlusProche(a, b);
  }

  /** Toutes les échelles que montre cette planche ; aucune, sur un tableau. */
  get echelles(): readonly number[] {
    const vues = [...(this.mesurees.length > 0 || this.feuille.sansEchelle ? this.mesurees : [this.feuille]), ...this.traces.map((x) => x.vue)];
    return [...new Set(vues)].flatMap((v) => (v.sansEchelle ? [] : [facteurDe(v)]));
  }

  /** L'échelle à cet endroit, telle qu'on l'annonce. */
  annonce(p: Pt): Mesurage {
    const v = this.entre(p, p);
    return { echelle: facteurDe(v), ...(v.sansEchelle ? { sansEchelle: true } : {}) };
  }

  /** Ce que vaut en vrai 1 mm de papier, à cet endroit. */
  echelle(p: Pt): number {
    return facteurDe(this.entre(p, p));
  }

  /** Ce point est dans une vue, ou sur un objet qui a la sienne ; et non dans les marges. */
  situe(p: Pt): boolean {
    return ou(this.vues, p) !== undefined || this.en(p).tous.some((x) => x.seul);
  }

  /*
   * `lieu` : là où se mesure le chemin, si ce n'est pas là où il va. Un trou que l'on mène se
   * déplace dans sa vue, même si on l'a pris par un point de la marge.
   */

  /** De `a` à `b`, en vrai (mm). */
  chemin(a: Pt, b: Pt, lieu?: Pt): Pt {
    return cheminDans(lieu ? this.entre(lieu, lieu) : this.entre(a, b), a, b);
  }

  longueur(a: Pt, b: Pt, lieu?: Pt): number {
    const d = this.chemin(a, b, lieu);
    return Math.hypot(d.x, d.y);
  }

  /** Où mène, depuis `a`, ce déplacement réel (mm). */
  mener(a: Pt, d: Pt, lieu: Pt = a): Pt {
    const v = this.entre(lieu, lieu);
    const D = tournee(v.retour, d);
    const pas = rendue(v.retour, pt(avancer(v, v.retour.point(a).x, D.x), D.y / v.echelle));
    return pt(a.x + pas.x / v.retour.facteur, a.y + pas.y / v.retour.facteur);
  }

  /** Le point à `l` mm réels de `a`, dans cette direction de la feuille. */
  aller(a: Pt, u: Pt, l: number, lieu: Pt = a): Pt {
    return allerDans(this.entre(lieu, lieu), a, u, l);
  }

  /* ---------------- Les objets ---------------- */

  /** Échelle d'un objet : celle qu'il a gardée de sa vue, ou celle de la vue où il est. */
  de(e: EntiteDessin): number {
    return facteurDe(this.vueDe(e));
  }

  /** Le même objet en millimètres réels, comptés depuis l'un de ses points. */
  enVrai<E extends Trait>(e: E): E {
    const [v, [o]] = [this.vueDe(e), boutsDe(e)];
    return transformer(e, { point: (p) => cheminDans(v, o, p), rotation: 0, facteur: facteurDe(v), miroir: false }) as E;
  }

  /** Cette ligne, de `l` mm réels : son départ reste où il est, et sa direction aussi. */
  deLongueur(e: Ligne, l: number): Ligne {
    const d = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
    return { ...e, b: allerDans(this.vueDe(e), e.a, d < 1e-9 ? pt(1, 0) : pt((e.b.x - e.a.x) / d, (e.b.y - e.a.y) / d), l) };
  }

  /** Une cote relit ce qu'elle mesure, là où elle est. ⚠ Poussée dans la marge, elle n'y mesure plus rien : elle garde ce qu'elle disait. */
  mesurer<E extends EntiteDessin>(e: E): E {
    if (e.kind !== 'cote' && e.kind !== 'cote-rayon') return e;
    const [a, b] = boutsDe(e);
    if (e.echelle !== 0 && !this.situe(a) && !this.situe(b)) return e;
    const v = this.entre(a, b);
    const echelle = facteurDe(v);
    if (e.kind === 'cote-rayon') return { ...e, echelle };
    const { saut: _, ...cote } = e as CoteDessin;
    const d = cheminDans(v, a, b);
    const saut = pt(d.x - (b.x - a.x) * echelle, d.y - (b.y - a.y) * echelle);
    return { ...cote, echelle, ...(Math.hypot(saut.x, saut.y) > 1e-6 ? { saut } : {}) } as unknown as E;
  }
}

/** Les deux points qui situent un objet. ⚠ Un arc se situe par son milieu, et la cote d'un rayon par son bord : leur centre peut être loin de la vue. */
export function boutsDe(e: EntiteDessin): readonly [Pt, Pt] {
  switch (e.kind) {
    case 'ligne':
    case 'cote':
      return [e.a, e.b];
    case 'polyligne':
    case 'repere':
      return deux(e.points);
    case 'hachure':
    case 'remplissage':
      return deux(e.contour);
    case 'cercle':
      return [e.c, e.c];
    case 'cote-rayon': {
      const l = Math.hypot(e.vers.x - e.c.x, e.vers.y - e.c.y) || 1;
      return [pt(e.c.x + ((e.vers.x - e.c.x) * e.r) / l, e.c.y + ((e.vers.y - e.c.y) * e.r) / l), e.c];
    }
    case 'arc': {
      const m = (e.a0 + e.a1) / 2;
      return deux([pt(e.c.x + e.r * Math.cos(m), e.c.y + e.r * Math.sin(m))]);
    }
    case 'texte':
      return [e.at, e.at];
    case 'cote-angle':
      return [e.sommet, e.a];
  }
}
const deux = ([a = pt(0, 0), b = a]: readonly Pt[]): readonly [Pt, Pt] => [a, b];

/** Comment se mesure cette planche. `cles` : les empreintes de ses entités. */
export function regleDe(sheet: Sheet, r: RetouchesDePlanche | undefined, cles: readonly string[]): Regle {
  const [origines, masques] = [vuesDesTraits(sheet.scene), new Set(r?.masques)];
  const restes = sheet.scene.entities.filter((e, i) => origines.has(e) && !masques.has(cles[i] as string));
  return new Regle(sheet, vuesDe(sheet, r, cles), [...(r?.ajouts ?? []).map((a) => a.entite), ...restes], origines);
}
