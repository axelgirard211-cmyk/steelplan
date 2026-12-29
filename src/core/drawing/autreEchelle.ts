import { emprise, intersectionSegments, segmentsDe, suivreLeTexte, transformer, type Affine } from './geometrie2d';
import { poigneesDe } from './operations2d';
import { traitsDe, type EntiteDessin } from './retouches';
import { bboxDe, pt, type Bbox, type Pt } from './scene';

/**
 * REFAIRE UN DESSIN À UNE AUTRE ÉCHELLE — d'une vue au 1:10 à une planche au 1:20, une platine
 * de 200 mm reste une platine de 200 mm : c'est sur le papier qu'elle rapetisse.
 *
 * ⚠ Ses écritures, non : on doit encore les lire. Un texte garde sa hauteur, et les lignes d'un
 * paragraphe leur écart, sans quoi elles se chevaucheraient. Un tableau, un détail d'une autre
 * échelle gardent leur taille.
 */

type Texte = Extract<EntiteDessin, { readonly kind: 'texte' }>;

/** Un objet copié, et le fond qui le détache du dessin. */
export interface Copie {
  readonly entite: EntiteDessin;
  readonly fond: EntiteDessin | null;
  /** Le point dont il ne s'éloigne ni ne se rapproche, sans changer de taille : pour une ligne de texte, là où son paragraphe commence. */
  readonly pivot?: Pt;
}

/* ---------------- Les paragraphes ---------------- */

/** D'une ligne à la suivante, au plus, en hauteurs de la plus grande des deux. Les rangs d'un tableau sont plus espacés. */
const INTERLIGNE = 1.95;

/** `e` s'écrit juste sous `haut`, dans le même sens et au même bord. */
function dessous(haut: Texte, e: Texte): boolean {
  if (haut.ancrage !== e.ancrage || haut.ligneDeBase !== e.ligneDeBase || Math.abs(haut.rotation - e.rotation) > 0.01) return false;
  const a = (e.rotation * Math.PI) / 180;
  const [dx, dy] = [e.at.x - haut.at.x, e.at.y - haut.at.y];
  const plusBas = dx * Math.sin(a) - dy * Math.cos(a);
  return Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < 0.1 && plusBas > 0 && plusBas < INTERLIGNE * Math.max(haut.hauteur, e.hauteur);
}

const cotesDe = (e: EntiteDessin): readonly (readonly [Pt, Pt])[] => (e.kind === 'ligne' ? [[e.a, e.b]] : e.kind === 'polyligne' ? segmentsDe(e.points, e.fermee) : []);
/** Un trait les sépare : ce sont deux rangs d'un tableau, et chacun reste dans le sien. */
const separes = (haut: Texte, e: Texte, l: readonly Copie[]): boolean => l.some((c) => cotesDe(c.entite).some(([a, b]) => intersectionSegments(haut.at, e.at, a, b) !== null));

/** Les mêmes, dans l'ordre où ils se dessinent ; chaque ligne d'un paragraphe se tient à la première. ⚠ Le chiffre d'une cote reste sur la sienne. */
export function enParagraphes<T extends Copie>(l: readonly T[]): T[] {
  let haut: { readonly e: Texte; readonly debut: Pt } | null = null;
  return l.map((c) => {
    const { entite: e } = c;
    if (e.kind !== 'texte' || e.layer === 'cotation') return c;
    const pivot: Pt | null = haut && dessous(haut.e, e) && !separes(haut.e, e, l) ? haut.debut : null;
    haut = { e, debut: pivot ?? e.at };
    return pivot ? { ...c, pivot } : c;
  });
}

/* ---------------- Poser ---------------- */

/** Mène ce point comme `t`, et ce qui l'entoure sans en changer la taille. */
function tenu({ point, facteur: k, rotation, miroir }: Affine, pivot: Pt): Affine {
  const o = point(pivot);
  const mener = (p: Pt): Pt => {
    const q = point(p);
    return pt(o.x + (q.x - o.x) / k, o.y + (q.y - o.y) / k);
  };
  return { point: mener, rotation, facteur: 1, miroir };
}

/** Ce que l'échelle ne change pas : la hauteur d'une écriture, l'écart d'une ligne de cote. */
function lisible(mene: EntiteDessin, entite: EntiteDessin): EntiteDessin {
  if ('hauteur' in mene && 'hauteur' in entite) return { ...mene, hauteur: entite.hauteur };
  if (mene.kind === 'cote' && entite.kind === 'cote') return { ...mene, decalage: entite.decalage, ...(entite.saut ? { saut: entite.saut } : {}) };
  return mene;
}

/**
 * Pose un objet copié. ⚠ Il garde ses dimensions réelles : d'une vue au 1:10 à une autre au
 * 1:20, une platine de 200 mm rapetisse sur le papier. Posée à la même taille, elle garde
 * l'échelle d'où elle vient.
 */
export function posee({ entite, fond, pivot }: Copie, vers: Affine): EntiteDessin[] {
  const t = pivot && Math.abs(vers.facteur - 1) > 1e-9 ? tenu(vers, pivot) : vers;
  const menee = lisible(transformer(entite, t), entite);
  const neuve: EntiteDessin = 'echelle' in menee && menee.echelle ? { ...menee, echelle: menee.echelle / t.facteur } : menee;
  if (!fond) return [neuve];
  return [neuve.kind === 'texte' && entite.kind === 'texte' ? suivreLeTexte(fond, emprise([entite]), emprise([neuve])) : transformer(fond, t), neuve];
}

/* ---------------- Une planche qui change d'échelle ---------------- */

/** Un objet de la planche, et la place qu'il y prend. */
export interface Place extends Copie {
  readonly boite: Bbox;
}

/** Plus loin de tout que cela (mm papier), un texte ne nomme rien : ce sont des notes, qui restent où elles sont. */
const LOIN = 25;

/** Il n'a pas de taille en vrai : il nomme, ou mesure, ce qu'il a près de lui. */
const nomme = ({ kind }: EntiteDessin): boolean => kind === 'texte' || kind === 'repere' || kind === 'cote-angle';
/** Là où il le désigne. */
function designe({ entite: e, boite }: Place): Bbox {
  const p = e.kind === 'repere' ? e.points[0] : e.kind === 'cote-angle' ? e.sommet : undefined;
  return p ? { min: p, max: p } : boite;
}

/** Il se mesure à une autre échelle que celle-ci. */
const aLaSienne = (e: EntiteDessin, echelle: number): boolean => 'echelle' in e && !!e.echelle && Math.abs(e.echelle - echelle) > 1e-9 * echelle;

const ecart = (a: Bbox, b: Bbox): number => Math.hypot(Math.max(a.min.x - b.max.x, 0, b.min.x - a.max.x), Math.max(a.min.y - b.max.y, 0, b.min.y - a.max.y));
const aire = ({ min, max }: Bbox): number => (max.x - min.x) * (max.y - min.y);

/**
 * Ce qui se redessine quand la planche quitte cette échelle : ce qui la suivait, et ce qui le
 * nomme. ⚠ Un tableau, un détail collé tel quel ont la leur : ils ne bougent pas, ni ce qui est
 * écrit dessus.
 */
export function aRefaire<T extends Place>(l: readonly T[], echelle: number): T[] {
  const traits = l.flatMap(({ entite, boite }) => (nomme(entite) ? [] : [{ boite, suit: !aLaSienne(entite, echelle) }]));
  // Dans un tableau, ce qui est écrit est dans plusieurs cadres à la fois : c'est le plus petit qui compte.
  const plusPres = (x: T): boolean => {
    const la = designe(x);
    let [mieux, dMin, aMin]: [boolean, number, number] = [false, LOIN, Infinity];
    for (const { boite, suit } of traits) {
      const d = ecart(la, boite);
      if (d < dMin - 1e-6 || (d < dMin + 1e-6 && aire(boite) < aMin)) [mieux, dMin, aMin] = [suit, d, aire(boite)];
    }
    return mieux;
  };
  // Un paragraphe suit tout entier.
  const lui = (x: T): unknown => x.pivot ?? (x.entite.kind === 'texte' ? x.entite.at : x);
  const menes = new Set(l.filter((x) => nomme(x.entite) && plusPres(x)).map(lui));
  return l.filter((x) => (nomme(x.entite) ? menes.has(lui(x)) : !aLaSienne(x.entite, echelle)));
}

/** De combien le glisser pour qu'il ne sorte pas de la feuille ; s'il n'y tient plus, il se met au milieu. */
function rentrer(avant: readonly [number, number], apres: readonly [number, number], f: readonly [number, number]): number {
  if (avant[0] < f[0] || avant[1] > f[1]) return 0;
  if (apres[1] - apres[0] > f[1] - f[0]) return (f[0] + f[1] - apres[0] - apres[1]) / 2;
  return Math.max(f[0] - apres[0], 0) + Math.min(f[1] - apres[1], 0);
}

/** Ces objets, `k` fois plus grands et sur place, dans la fenêtre `f` d'où ils ne sortaient pas. */
export function agrandir(l: readonly Copie[], k: number, f: Bbox): EntiteDessin[][] {
  // ⚠ Autour du milieu de ce qui grandit : les écritures, l'écart des cotes n'en changent pas, et le feraient glisser à chaque aller et retour.
  const { min, max } = bboxDe(l.flatMap(({ entite: e }) => (nomme(e) ? [] : poigneesDe(e).slice(0, e.kind === 'cote' ? 2 : undefined).map((q) => q.p))));
  const c = pt((min.x + max.x) / 2, (min.y + max.y) / 2);
  const poses = (s: Pt): EntiteDessin[][] => l.map((x) => posee(x, { point: (p) => pt(c.x + s.x + (p.x - c.x) * k, c.y + s.y + (p.y - c.y) * k), rotation: 0, facteur: k, miroir: false }));
  const boite = (e: readonly EntiteDessin[]): Bbox => emprise(e.flatMap(traitsDe));
  const faits = poses(pt(0, 0));
  const [a, b] = [boite(l.map((x) => x.entite)), boite(faits.flat())];
  const s = pt(rentrer([a.min.x, a.max.x], [b.min.x, b.max.x], [f.min.x, f.max.x]), rentrer([a.min.y, a.max.y], [b.min.y, b.max.y], [f.min.y, f.max.y]));
  return s.x === 0 && s.y === 0 ? faits : poses(s);
}
