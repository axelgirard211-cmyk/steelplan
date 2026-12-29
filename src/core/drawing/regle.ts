import { estAnnotation, type CoteDessin } from './annotations';
import { attacher } from './attaches';
import { distanceA, emprise, transformer, type Affine } from './geometrie2d';
import type { EntiteDessin, RetouchesDePlanche } from './retouches';
import { pt, type Bbox, type Mesurage, type Pt } from './scene';
import type { Sheet } from './sheet';
import { SUR_PLACE, vuesDe, type VueSituee } from './vues2d';

/**
 * LA RÈGLE — ce que vaut en vrai une longueur prise sur la planche, et le chemin inverse.
 *
 * ⚠ Une planche n'a pas qu'une échelle. Une platine s'y dessine au 1:10 à côté d'une
 * élévation au 1:20, et une barre de douze mètres y saute ce qui n'a rien à montrer.
 * Mesurée à l'échelle du cartouche, la platine faisait le double de sa taille, et la barre
 * la moitié de sa longueur. On mesure donc dans la vue où l'on est ; dans la marge, dans la
 * plus proche : le trait qui dépasse d'une platine se compte encore comme elle. Un tableau, lui,
 * n'a pas d'échelle, et n'en prive pas ce qui est autour.
 */

type Trait = Exclude<EntiteDessin, { readonly kind: 'cote' | 'cote-rayon' | 'cote-angle' | 'repere' }>;
type Ligne = Extract<Trait, { readonly kind: 'ligne' }>;

/** Sur le bord d'une vue, on est encore dedans (mm papier). */
const BORD = 0.05;
const PARTOUT: Bbox = { min: pt(-Infinity, -Infinity), max: pt(Infinity, Infinity) };
const dansLa = ({ min, max }: Bbox, { x, y }: Pt): boolean => x >= min.x - BORD && x <= max.x + BORD && y >= min.y - BORD && y <= max.y + BORD;
/** Ce qui sépare ce point de la vue (mm papier) ; dedans, rien. */
function loinDe({ zone: { min, max }, retour }: VueSituee, p: Pt): number {
  const { x, y } = retour.point(p);
  return Math.hypot(Math.max(min.x - x, 0, x - max.x), Math.max(min.y - y, 0, y - max.y)) / retour.facteur;
}
const contient = (v: VueSituee, p: Pt): boolean => loinDe(v, p) <= BORD;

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
const facteurDe = (v: VueSituee): number => v.echelle * v.retour.facteur;

/** De `a` à `b` en vrai (mm), mesuré dans cette vue. */
function cheminDans(v: VueSituee, a: Pt, b: Pt): Pt {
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

/* ---------------- Les objets sortis de leur vue ---------------- */

/** Un objet qui a gardé l'échelle de la vue d'où il vient : il mesure ce qui est sur lui et, s'il est fermé, ce qu'il entoure. */
interface Sorti extends VueSituee {
  readonly e: Trait;
}

const aSonEchelle = (echelle: number): VueSituee => ({ echelle, zone: PARTOUT, retour: SUR_PLACE });
const entoure = (e: Trait): boolean => (e.kind === 'polyligne' ? e.fermee : e.kind === 'cercle' || e.kind === 'hachure' || e.kind === 'remplissage');
const passePar = (e: Trait, p: Pt): boolean => distanceA(p, e) <= BORD || (e.kind === 'arc' && Math.hypot(p.x - e.c.x, p.y - e.c.y) <= BORD);

const aire = ({ zone: { min, max } }: VueSituee): number => (max.x - min.x) * (max.y - min.y);

export class Regle {
  private readonly feuille: VueSituee;
  private readonly sortis: readonly Sorti[];
  /** Les vues qui ont une échelle. */
  private readonly mesurees: readonly VueSituee[];

  constructor(
    /** Une planche qui n'annonce pas ses vues n'en a qu'une, à cette échelle. */
    { echelle, sansEchelle }: Mesurage,
    /** De la plus petite à la plus grande. */
    private readonly vues: readonly VueSituee[] = [],
    /** Ceux de ces objets qui ont une échelle à eux la gardent. */
    objets: readonly EntiteDessin[] = [],
  ) {
    this.feuille = { ...aSonEchelle(echelle), ...(sansEchelle ? { sansEchelle } : {}) };
    this.mesurees = vues.filter((v) => !v.sansEchelle);
    this.sortis = objets.flatMap((e): Sorti[] => (estAnnotation(e) || !e.echelle ? [] : [{ ...aSonEchelle(e.echelle), zone: emprise([e]), e }])).sort((a, b) => aire(a) - aire(b));
  }

  private sorti(p: Pt): VueSituee | undefined {
    return this.sortis.find(({ e, zone }) => passePar(e, p) || (entoure(e) && dansLa(zone, p)));
  }

  private autour(p: Pt): VueSituee | undefined {
    return this.vues.find((v) => contient(v, p));
  }

  /** La vue où sont ces deux points. */
  private commune(a: Pt, b: Pt): VueSituee | undefined {
    return this.vues.find((v) => contient(v, a) && contient(v, b));
  }

  private laPlusProche(a: Pt, b: Pt): VueSituee {
    let [mieux, dMin] = [this.feuille, Infinity];
    for (const v of this.mesurees) {
      const d = Math.min(loinDe(v, a), loinDe(v, b));
      if (d < dMin) [mieux, dMin] = [v, d];
    }
    return mieux;
  }

  /** Ce qui mesure de `a` à `b` : l'objet qui les porte, ou la vue où ils sont tous les deux ; sinon, ce qui mesure l'un, puis l'autre. */
  private entre(a: Pt, b: Pt): VueSituee {
    const [sa, sb] = [this.sorti(a), this.sorti(b)];
    if (sa && sa.echelle === sb?.echelle) return sa;
    return this.commune(a, b) ?? sa ?? this.autour(a) ?? sb ?? this.autour(b) ?? this.laPlusProche(a, b);
  }

  /** Ce qui mesure un objet de la planche : l'échelle qu'il a gardée, ou la vue où il est. */
  private celle(e: EntiteDessin): VueSituee {
    if ('echelle' in e && e.echelle) return aSonEchelle(e.echelle);
    const [a, b] = boutsDe(e);
    return this.commune(a, b) ?? this.autour(a) ?? this.autour(b) ?? this.laPlusProche(a, b);
  }

  /** Toutes les échelles que montre cette planche ; aucune, sur un tableau. */
  get echelles(): readonly number[] {
    return [...(this.mesurees.length > 0 || this.feuille.sansEchelle ? this.mesurees : [this.feuille]), ...this.sortis].map(facteurDe);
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

  /** Ce point est dans une vue, ou sur un objet qui a son échelle ; et non dans les marges. */
  situe(p: Pt): boolean {
    return (this.sorti(p) ?? this.autour(p)) !== undefined;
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
    return facteurDe(this.celle(e));
  }

  /** Le même objet en millimètres réels, comptés depuis l'un de ses points. */
  enVrai<E extends Trait>(e: E): E {
    const [v, [o]] = [this.celle(e), boutsDe(e)];
    return transformer(e, { point: (p) => cheminDans(v, o, p), rotation: 0, facteur: facteurDe(v), miroir: false }) as E;
  }

  /** Cette ligne, de `l` mm réels : son départ reste où il est, et sa direction aussi. */
  deLongueur(e: Ligne, l: number): Ligne {
    const d = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
    return { ...e, b: allerDans(this.celle(e), e.a, d < 1e-9 ? pt(1, 0) : pt((e.b.x - e.a.x) / d, (e.b.y - e.a.y) / d), l) };
  }

  /** Une copie vaut en vrai ce que vaut son modèle, où qu'on la pose. */
  copie(modele: EntiteDessin, copie: EntiteDessin): EntiteDessin {
    return estAnnotation(copie) ? copie : { ...copie, echelle: this.de(modele) };
  }

  /** Une cote relit ce qu'elle mesure, là où elle est. ⚠ Poussée dans la marge, elle n'y mesure plus rien : elle garde ce qu'elle disait. */
  mesurer<E extends EntiteDessin>(e: E): E {
    if (e.kind !== 'cote' && e.kind !== 'cote-rayon') return e;
    const [a, b] = boutsDe(e);
    if (e.echelle !== 0 && !this.situe(a) && !this.situe(b)) return e;
    const v = this.entre(a, b);
    const echelle = facteurDe(v);
    // ⚠ Sorti d'une vue interrompue, un objet ne sait plus ce qu'elle sautait : la cote, si.
    if (e.kind === 'cote-rayon' || (this.sorti(a) && this.sorti(b))) return { ...e, echelle };
    const { saut: _, ...cote } = e as CoteDessin;
    const d = cheminDans(v, a, b);
    const saut = pt(d.x - (b.x - a.x) * echelle, d.y - (b.y - a.y) * echelle);
    return { ...cote, echelle, ...(Math.hypot(saut.x, saut.y) > 1e-6 ? { saut } : {}) } as unknown as E;
  }

  /**
   * Un trait que la main vient d'écrire, à l'échelle qu'il lui faut. ⚠ Un trou de 22 sorti d'une
   * vue au 1:10 reste un trou de 22 : il en emporte l'échelle. Resté dans sa vue, parti avec elle
   * ou rentré dans une autre à la même, il n'en a pas besoin. `modele` : ce qu'il était avant ce
   * geste ; `avant` : la règle d'alors.
   */
  pose(e: Trait, modele: EntiteDessin | null, avant: Regle): Trait {
    const { echelle, ...nu } = e as Ligne;
    // Un texte n'a pas de taille en vrai, ni l'aplat blanc qui le détache du dessin.
    if (e.kind === 'texte' || (e.kind === 'remplissage' && e.gris >= 1)) return nu;
    const gardee = echelle ?? (modele && 'echelle' in modele ? modele.echelle : undefined);
    const [ici, la] = [this.celle(nu), modele && avant.celle(modele)];
    if (gardee === undefined && la?.zone === ici.zone) return nu;
    const k = gardee ?? facteurDe(la ?? avant.entre(...boutsDe(e)));
    return Math.abs(facteurDe(ici) - k) < 1e-9 * k ? nu : { ...nu, echelle: k };
  }
}

/** Les deux points qui situent un objet. ⚠ Un arc se situe par son milieu, et la cote d'un rayon par son bord : leur centre peut être loin de la vue. */
function boutsDe(e: EntiteDessin): readonly [Pt, Pt] {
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
  return new Regle(sheet, vuesDe(sheet, r, cles), (r?.ajouts ?? []).map((a) => a.entite));
}

/**
 * Ces ajouts, que la main vient d'écrire, là où ils sont désormais : chacun garde sa taille en
 * vrai, et les cotes se relisent, celles qui les mesurent aussi ; celles que l'on vient d'écrire
 * retiennent sur quoi elles sont prises. `ecrits` : ce qu'était chacun
 * avant ce geste ; `avant` : la règle d'alors.
 */
export function poser(avant: Regle, sheet: Sheet, r: RetouchesDePlanche, ecrits: ReadonlyMap<string, EntiteDessin | null>, cles: readonly string[]): RetouchesDePlanche {
  const vues = regleDe(sheet, r, cles);
  const poses = r.ajouts.map((a) => (ecrits.has(a.id) && !estAnnotation(a.entite) ? { ...a, entite: vues.pose(a.entite, ecrits.get(a.id) ?? null, avant) } : a));
  const regle = regleDe(sheet, { ...r, ajouts: poses }, cles);
  const traits = poses.flatMap(({ id, entite: e }) => (ecrits.has(id) && !estAnnotation(e) ? [e] : []));
  const sur = (p: Pt): boolean => traits.some((e) => passePar(e, p));
  const relus = poses.map((a) => (ecrits.has(a.id) || (a.entite.kind === 'cote' && sur(a.entite.a) && sur(a.entite.b)) ? { ...a, entite: regle.mesurer(a.entite) } : a));
  return { ...r, ajouts: relus.map((a) => (ecrits.has(a.id) ? attacher(a, ecrits.get(a.id) ?? null, sheet) : a)) };
}
