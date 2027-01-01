import { estAnnotation } from './annotations';
import { attacher } from './attaches';
import { inverse } from './geometrie2d';
import { aSonEchelle, aUneTaille, BORD, boutsDe, cheminDans, contient, dansLa, facteurDe, PARTOUT, passePar, regleDe, type Ligne, type Regle, type Trait } from './regle';
import { nouvelId, type Ajout, type EntiteDessin, type RetouchesDePlanche } from './retouches';
import { bboxDe, type Bbox, type Pt, type Saut } from './scene';
import type { Sheet } from './sheet';
import { redireLesEchelles } from './titresDeVue';
import { elaguer, menerLaVue, ramene, reperes, retourCommun, vueDuTrait, type Trajet, type VueEmportee, type VueSituee } from './vues2d';

/**
 * CE QU'UN GESTE NE CHANGE PAS — un trait mené, copié, collé ailleurs garde ses dimensions en
 * vrai ; et ceux que l'on a menés ensemble, leurs écarts.
 *
 * ⚠ Le papier ne le dit pas. Un trou de 22 sorti d'une vue au 1:10 se lirait 44 au 1:20 ; une
 * barre dessinée interrompue, sortie de la sienne, perdrait les trois mètres que celle-ci saute.
 * Le trait qui sort de sa vue en retient donc l'échelle. Si elle est interrompue, ceux qui en
 * sortent l'emportent, et chacun en garde le nom.
 */

/** Des traits que l'on a écrits d'après d'autres, d'un seul tenant. */
export interface Lot {
  /** Celle de la planche où étaient les modèles. */
  readonly regle: Regle;
  /** Ce qu'était chacun de ces ajouts, par son nom. */
  readonly modeles: ReadonlyMap<string, EntiteDessin>;
  /** De combien ils ont grandi sur le papier : celui qui n'a pas grandi d'autant a changé de forme. `null` : chacun à sa façon. */
  readonly papier: number | null;
  /** De combien ils ont grandi en vrai. `null` : autant que le dit la vue où ils sont. */
  readonly vrai: number | null;
}

/** Ce que l'on sait d'un geste, en plus de ce qu'il écrit : de combien il agrandit ce qu'il change, et ce qu'il recopie. */
export interface Geste extends Partial<Pick<Lot, 'papier' | 'vrai'>> {
  readonly copies?: readonly Lot[];
}

/** Ce qu'il a recopié, ce qu'il a changé, ou ce qu'il a laissé où c'était. */
interface Sorte extends Lot {
  readonly sorte: 'copie' | 'change' | 'laisse';
}

/* ---------------- Ce que mesure un trait ---------------- */

const PAPIER = aSonEchelle(1);
const egaux = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-9 * Math.abs(b);
/** Au millionième. */
const memes = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && a.every((x, i) => Math.abs(x - (b[i] as number)) <= 1e-6 * Math.max(1, x));
const somme = (l: readonly number[]): number => l.reduce((s, x) => s + x, 0);

function ecart(v: VueSituee, a: Pt, b: Pt): number {
  const { x, y } = cheminDans(v, a, b);
  return Math.hypot(x, y);
}

/** Ce que cette vue compte du premier de ces points à chacun. */
const ecarts = (v: VueSituee, l: readonly Pt[], fois = 1): number[] => l.map((p) => ecart(v, l[0] as Pt, p) * fois);

/** La longueur qu'elle donne à chaque côté de ce trait ; d'un rond, son rayon. */
function taille(v: VueSituee, e: Trait, fois = 1): number[] {
  if (e.kind === 'cercle' || e.kind === 'arc') return [e.r * facteurDe(v) * fois];
  const l = reperes(e);
  const tour = e.kind === 'ligne' || (e.kind === 'polyligne' && !e.fermee) ? l : [...l, ...l.slice(0, 1)];
  return tour.slice(1).map((p, i) => ecart(v, tour[i] as Pt, p) * fois);
}

/** On a mené ce trait, ou on l'a agrandi, sans le déformer. */
const pareils = (de: Trait, a: Trait, papier: number | null): boolean => papier === null || (de.kind === a.kind && memes(taille(PAPIER, a), taille(PAPIER, de, papier)));

/** Ce que saute cette vue entre ces points. ⚠ Au plus juste : dans un saut, un dixième de millimètre de papier en fait cinquante en vrai. */
function sautes({ sauts = [], retour }: VueSituee, l: readonly Pt[]): readonly Saut[] {
  if (sauts.length === 0) return sauts;
  const { min, max } = bboxDe(l.map(retour.point));
  return sauts.filter(({ x0, x1 }) => x1 > min.x + 1e-6 && x0 < max.x - 1e-6);
}

/* ---------------- Ce qu'un trait en retient ---------------- */

/** Ce trait, qui se mesure désormais ainsi ; et le même objet, s'il le disait déjà. */
function dire(e: Trait, echelle?: number, vue?: string): Trait {
  if (e.echelle === echelle && e.vue === vue) return e;
  const { echelle: _, vue: __, ...reste } = e as Ligne;
  return { ...reste, ...(echelle === undefined ? {} : { echelle }), ...(vue === undefined ? {} : { vue }) };
}

/** Celle de son lot d'où il vient, et l'échelle qu'il y avait. */
interface Provenance {
  readonly la: VueSituee;
  readonly k: number;
  /** Ce que doit mesurer chacun de ses côtés ; `null` s'il a changé de forme. */
  readonly attendu: readonly number[] | null;
}

/** Ce trait, avec ce qu'il lui faut pour qu'on le mesure bien où il est : rien, si la vue où il est le fait déjà. */
function retenir(e: Trait, regle: Regle, { la, k, attendu }: Provenance): Trait {
  const seul = dire(e);
  const juste = (v: VueSituee): boolean =>
    attendu ? memes(taille(v, seul), attendu) : (v.zone === la.zone && v.zone !== PARTOUT) || (egaux(facteurDe(v), k) && sautes(v, reperes(seul)).length === 0);
  // Copié tel quel, il est là où on l'a mis ; déformé, il est encore de la vue de son modèle.
  const nom = vueDuTrait(e) ?? (attendu ? undefined : la.id);
  const sienne = nom === undefined ? undefined : regle.vues.find((v) => v.id === nom);
  if (sienne && juste(sienne)) return dire(e, undefined, nom);
  if (juste(regle.vueDe(seul))) return seul;
  // Un trait qui traversait ce que saute sa vue, et n'a pas pu l'emporter, garde au moins sa longueur.
  const papier = attendu ? somme(taille(PAPIER, seul)) : 0;
  const echelle = papier > 0 ? somme(attendu as readonly number[]) / papier : k;
  return dire(e, egaux(echelle, k) ? k : echelle);
}

/* ---------------- Les vues que l'on emporte ---------------- */

/** Chaque vue emportée va où sont allés la plupart de ses traits. */
function suivre(r: RetouchesDePlanche, copies: readonly Lot[], { modeles, papier }: Lot): RetouchesDePlanche {
  const ajouts = r.ajouts.map((a): Ajout => {
    const e = a.entite;
    if (estAnnotation(e)) return a;
    // Une copie n'est pas à la vue de son modèle. Refait à neuf, comme par une décomposition, un trait est encore à la sienne.
    const vue = copies.some((l) => l.modeles.has(a.id)) ? undefined : (e.vue ?? vueDuTrait(modeles.get(a.id)));
    return vue === e.vue ? a : { ...a, entite: dire(e, e.echelle, vue) };
  });
  if (!r.vues) return { ...r, ajouts };
  const vues = r.vues.map((v) => {
    const siens = ajouts.filter((a) => vueDuTrait(a.entite) === v.id);
    const trajets = siens.flatMap((a): Trajet[] => (modeles.has(a.id) ? [[reperes(modeles.get(a.id) as EntiteDessin), reperes(a.entite)]] : []));
    const retour = retourCommun(trajets, siens.length / 2, 1e-6);
    // ⚠ Une ligne que l'on étire est toujours semblable à elle-même : la vue, elle, n'a pas grandi.
    return retour && Math.abs(retour.facteur * (papier ?? 1) - 1) < 1e-6 ? menerLaVue(v, inverse(retour)) : v;
  });
  return { ...r, ajouts, vues };
}

/** Un trait que l'on a mené sans le déformer : ce qu'il était, et ce qu'il est. */
interface Mene {
  readonly id: string;
  readonly de: Trait;
  readonly a: Trait;
}

const etendue = ({ min, max }: Bbox): number => Math.hypot(max.x - min.x, max.y - min.y);

/**
 * Ce que ces traits emportent de cette vue, là où ils sont allés, et ceux qu'elle y mesure ; `null`
 * s'ils n'y sont pas allés ensemble. ⚠ Partis, ils n'emportent que ce qui est sauté entre eux ;
 * laissés sur place, ils ont encore près d'eux tout ce qu'elle sautait.
 */
function emporter(la: VueSituee, l: readonly Mene[], vrai: number, surPlace: boolean): { readonly vue: VueEmportee; readonly siens: readonly Mene[] } | null {
  const trajets = l.map((x): Trajet => [reperes(x.de).map(la.retour.point), reperes(x.a)]);
  const retour = retourCommun(trajets, l.length / 2, 1e-6);
  if (!retour) return null;
  const sauts = (surPlace ? (la.sauts ?? []) : sautes(la, l.flatMap((x) => reperes(x.de)))).map((s) => ({ ...s, reel: s.reel * vrai }));
  // Ses cotes sont autour d'elle : la place qu'elle tient, elle, est celle de la barre.
  const points = trajets.flatMap(([avant]) => avant);
  const dedans = points.filter((p) => dansLa(la.zone, p));
  const barre = dedans.length > 0 ? bboxDe(dedans) : null;
  const zone = barre && etendue(barre) > BORD ? barre : bboxDe(points);
  return {
    vue: menerLaVue({ id: nouvelId(), echelle: la.echelle * vrai, sauts, zone, coins: [zone.min, zone.max] }, inverse(retour)),
    siens: l.filter((_, i) => ramene(retour, trajets[i] as Trajet)),
  };
}

/** On vient de lui dire son échelle, et ce n'est pas celle qu'il avait. */
const dite = (e: Trait, de: EntiteDessin | null | undefined): boolean => e.echelle !== undefined && !(de && 'echelle' in de && de.echelle === e.echelle);

/**
 * Ceux que l'on a menés ensemble gardent leurs écarts. ⚠ Deux trous copiés de part et d'autre de
 * ce que saute une vue sont encore à trois mètres l'un de l'autre ; et deux trous voisins, posés
 * de part et d'autre, n'y sont pas.
 */
function tenir(r: RetouchesDePlanche, regle: Regle, lots: readonly Sorte[]): { readonly r: RetouchesDePlanche; readonly tenus: ReadonlySet<string> } {
  const parNom = new Map(r.ajouts.map((a) => [a.id, a.entite]));
  const [vues, tenus]: [VueEmportee[], Map<string, Trait>] = [[], new Map()];
  for (const { sorte, regle: avant, modeles, papier, vrai } of lots) {
    if (vrai === null) continue;
    const parVue = new Map<VueSituee, Mene[]>();
    for (const [id, de] of modeles) {
      const a = parNom.get(id);
      if (!aUneTaille(de) || !aUneTaille(a) || !pareils(de, a, papier) || (sorte === 'change' && dite(a, de))) continue;
      const la = avant.vueDe(de);
      const l = parVue.get(la);
      if (l) l.push({ id, de, a });
      else parVue.set(la, [{ id, de, a }]);
    }
    for (const [la, l] of parVue) {
      // Là où ils sont, quoi qu'ils disent encore de leur échelle.
      const ici = [...new Set(l.map((x) => regle.vueDe(dire(x.a, undefined, x.a.vue))))];
      if (![la, ...ici].some((v) => v.sauts)) continue;
      const [de, a] = [l.flatMap((x) => reperes(x.de)), l.flatMap((x) => reperes(x.a))];
      const [v, entier] = [ici[0] as VueSituee, sautes(la, de).length === 0];
      // ⚠ Posée hors de toute vue, une barre se mesurerait dans la plus proche : une cote prise plus loin en trouverait une autre.
      const chezElle = entier || sorte === 'laisse' || v.id !== undefined || a.every((p) => contient(v, p));
      if (ici.length === 1 && chezElle && memes(ecarts(v, a), ecarts(la, de, vrai))) continue;
      const x = entier ? null : emporter(la, l, vrai, sorte === 'laisse');
      if (x) vues.push(x.vue);
      if (x) for (const { id, a: e } of x.siens) tenus.set(id, dire(e, undefined, x.vue.id));
      // Rien n'était sauté entre eux : à eux tous, ils n'ont qu'une échelle.
      else if (entier) for (const { id, a: e } of l) tenus.set(id, dire(e, e.echelle ?? (facteurDe(la) * vrai) / (papier ?? 1)));
    }
  }
  if (tenus.size === 0) return { r, tenus: new Set() };
  const ajouts = r.ajouts.map((a): Ajout => ({ ...a, entite: tenus.get(a.id) ?? a.entite }));
  return { r: { ...r, ajouts, ...(vues.length > 0 ? { vues: [...(r.vues ?? []), ...vues] } : {}) }, tenus: new Set(tenus.keys()) };
}

/* ---------------- Écrire ---------------- */

/**
 * Ces ajouts, que la main vient d'écrire, là où ils sont désormais : chacun garde sa taille en
 * vrai, et les cotes se relisent, celles qui les mesurent aussi ; celles que l'on vient d'écrire
 * retiennent sur quoi elles sont prises. `ecrits` : ce qu'était chacun avant ce geste, `null` s'il
 * est nouveau ; `avant` : la règle d'alors.
 */
export function poser(
  avant: Regle,
  sheet: Sheet,
  r: RetouchesDePlanche,
  ecrits: ReadonlyMap<string, EntiteDessin | null>,
  cles: readonly string[],
  { papier = 1, vrai = 1, copies = [] }: Geste = {},
): RetouchesDePlanche {
  const changes: Lot = { regle: avant, modeles: new Map([...ecrits].flatMap(([id, e]) => (e ? [[id, e] as const] : []))), papier, vrai };
  const suivies = suivre(r, copies, changes);
  const menees = regleDe(sheet, suivies, cles);
  // ⚠ Une vue est partie : ce que la main y avait dessiné, et n'a pas emmené, se mesure encore comme avant.
  const partie = menees.vues.length !== avant.vues.length || menees.vues.some((v, i) => v !== avant.vues[i]);
  const laisses: Lot = { regle: avant, modeles: new Map(partie ? r.ajouts.flatMap((a) => (ecrits.has(a.id) ? [] : [[a.id, a.entite] as const])) : []), papier: 1, vrai: 1 };
  const lots: Sorte[] = [...copies.map((x) => ({ ...x, sorte: 'copie' }) as const), { ...changes, sorte: 'change' }, { ...laisses, sorte: 'laisse' }];
  const { r: tenues, tenus } = tenir(suivies, menees, lots);
  const vues = tenus.size > 0 ? regleDe(sheet, tenues, cles) : menees;

  const ici = (a: Ajout): Ajout => {
    const e = a.entite;
    const lot = lots.find((x) => x.modeles.has(a.id));
    if (tenus.has(a.id) || estAnnotation(e) || !(lot || ecrits.has(a.id))) return a;
    const pose = aUneTaille(e) ? retenir(e, vues, provenance(e, lot, lot?.modeles.get(a.id), avant)) : dire(e);
    return pose === e ? a : { ...a, entite: pose };
  };
  const places = elaguer({ ...tenues, ajouts: tenues.ajouts.map(ici) });

  const regle = regleDe(sheet, places, cles);
  const poses = redireLesEchelles(places, regle, lots);
  const traits = poses.ajouts.flatMap(({ id, entite: e }) => (ecrits.has(id) && !estAnnotation(e) ? [e] : []));
  const sur = (p: Pt): boolean => traits.some((e) => passePar(e, p));
  const relus = poses.ajouts.map((a) => (ecrits.has(a.id) || (a.entite.kind === 'cote' && sur(a.entite.a) && sur(a.entite.b)) ? { ...a, entite: regle.mesurer(a.entite) } : a));
  return { ...poses, ajouts: relus.map((a) => (ecrits.has(a.id) ? attacher(a, ecrits.get(a.id) ?? null, sheet) : a)) };
}

/** D'où vient ce trait : de la vue de son modèle, de celle où on l'a tracé, ou de l'échelle qu'on lui a dite. */
function provenance(e: Trait, lot: Sorte | undefined, de: EntiteDessin | undefined, avant: Regle): Provenance {
  if (e.echelle !== undefined && lot?.sorte !== 'copie' && dite(e, de)) return { la: aSonEchelle(e.echelle), k: e.echelle, attendu: null };
  const la = lot && de ? lot.regle.vueDe(de) : avant.entre(...boutsDe(e));
  if (!lot || !de) return { la, k: facteurDe(la), attendu: null };
  const k = e.echelle ?? (facteurDe(la) * (lot.vrai ?? lot.papier ?? 1)) / (lot.papier ?? 1);
  return { la, k, attendu: lot.vrai !== null && aUneTaille(de) && pareils(de, e, lot.papier) ? taille(la, de, lot.vrai) : null };
}
