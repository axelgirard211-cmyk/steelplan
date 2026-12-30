import { emprise, similitude, symetrie, translation, type Affine } from './geometrie2d';
import type { EntiteDessin, RetouchesDePlanche } from './retouches';
import { pt, type Bbox, type DrawEntity, type DrawScene, type Mesurage, type Pt, type VueTracee } from './scene';
import type { Sheet } from './sheet';

/**
 * OÙ SONT LES VUES D'UNE PLANCHE — là où elle les a tracées, ou là où la main les a menées.
 *
 * ⚠ Une vue déplacée pour faire de la place, tournée ou agrandie d'un bloc reste la même
 * vue : ses textes disent toujours 1 200, et ce que l'on y cote doit le dire aussi. Elle se
 * mesure donc toujours là où la planche l'avait tracée.
 */
export interface VueSituee extends Mesurage {
  /** Là où la planche l'a tracée. */
  readonly zone: Bbox;
  /** Ramène à cette place les points de l'endroit où elle est. */
  readonly retour: Affine;
  /** Son nom, si c'est une vue emportée : ne s'y mesurent que les traits qui le portent. */
  readonly id?: string;
}

/**
 * UNE VUE INTERROMPUE QUE DES TRAITS ONT EMPORTÉE, copiés ou menés loin d'elle.
 *
 * ⚠ Les deux bouts d'une barre interrompue sont à seize centimètres sur le papier, et à douze
 * mètres en vrai ; rien, dans ses traits, ne dit ce qui manque entre eux. Ceux que l'on en sort
 * emportent donc ce qu'elle saute, et chacun en garde le nom (`poser.ts`).
 */
export interface VueEmportee extends Mesurage {
  readonly id: string;
  /** La place qu'ils tenaient là où elle a été tracée. */
  readonly zone: Bbox;
  /** Où sont aujourd'hui les deux coins de cette place : en bas à gauche, en haut à droite. */
  readonly coins: readonly [Pt, Pt];
  /** On l'a retournée, comme dans un miroir. */
  readonly retournee?: true;
}

export const SUR_PLACE: Affine = translation(0, 0);

/** Celle dont ce trait porte le nom. */
export const vueDuTrait = (e: EntiteDessin | undefined): string | undefined => (e && 'vue' in e ? e.vue : undefined);

/** La même, menée par `t`. */
export function menerLaVue({ retournee, ...v }: VueEmportee, t: Affine): VueEmportee {
  const [a, b] = v.coins;
  return { ...v, coins: [t.point(a), t.point(b)], ...((retournee ?? false) !== t.miroir ? { retournee: true } : {}) };
}

/** Celles dont il ne reste aucun trait s'en vont avec eux. */
export function elaguer({ vues, ...r }: RetouchesDePlanche): RetouchesDePlanche {
  if (!vues) return r;
  const noms = new Set(r.ajouts.map((a) => vueDuTrait(a.entite)));
  const la = vues.filter((v) => noms.has(v.id));
  return la.length === 0 ? r : { ...r, vues: la.length === vues.length ? vues : la };
}

const situees = new WeakMap<VueEmportee, VueSituee | null>();
/** ⚠ La même d'un geste à l'autre, tant qu'elle n'a pas bougé : on voit ainsi d'un coup d'œil laquelle l'a fait. */
function situer(x: VueEmportee): VueSituee | null {
  let la = situees.get(x);
  if (la === undefined) {
    const { coins, retournee, ...v } = x;
    const retour = retoursPossibles([v.zone.min, v.zone.max], coins, 0)[retournee ? 1 : 0];
    situees.set(x, (la = retour ? { ...v, retour } : null));
  }
  return la;
}

/** Les vues d'un dessin, de la plus petite à la plus grande, et à laquelle appartient chaque entité. */
interface Carte {
  readonly vues: readonly VueSituee[];
  readonly duRang: readonly (VueSituee | undefined)[];
  readonly parTrait: ReadonlyMap<EntiteDessin, VueSituee>;
}

/** Ce qu'une vue couvre du papier, là où elle est. */
const aire = ({ zone: { min, max }, retour }: VueSituee): number => ((max.x - min.x) * (max.y - min.y)) / retour.facteur ** 2;
/** ⚠ À la poussière d'un calcul près, deux aires sont égales : le premier le reste. Une vue emmenée à moitié est encore là où elle était, et y a la même taille. */
export const plusPetite = (a: number, b: number): number => (Math.abs(a - b) <= 1e-9 * Math.max(1, a, b) ? 0 : a - b);
const parTaille = (a: VueSituee, b: VueSituee): number => plusPetite(aire(a), aire(b));

const cartes = new WeakMap<DrawScene, Carte>();
function carteDe(scene: DrawScene): Carte {
  const connue = cartes.get(scene);
  if (connue) return connue;
  const surPlace = (v: VueTracee): VueTracee & VueSituee => ({ ...v, zone: emprise(scene.entities.slice(v.de, v.a)), retour: SUR_PLACE });
  const vues = scene.vues.map(surPlace).sort(parTaille);
  const duRang: (VueSituee | undefined)[] = [];
  // Une vue peut en contenir une autre : la plus petite passe la dernière, et l'emporte.
  for (const v of [...vues].reverse()) for (let i = v.de; i < v.a; i++) duRang[i] = v;
  const parTrait = new Map(scene.entities.flatMap((e, i) => (duRang[i] ? [[e, duRang[i]] as const] : [])));
  const carte = { vues, duRang, parTrait };
  cartes.set(scene, carte);
  return carte;
}

/** La vue où ce dessin a tracé chacun de ses traits. */
export const vuesDesTraits = (scene: DrawScene): ReadonlyMap<EntiteDessin, VueSituee> => carteDe(scene).parTrait;

/** Une entité de la planche, et ce qu'elle est devenue sous la main. */
type Paire = readonly [DrawEntity, EntiteDessin];

/** Les vues de cette planche retouchée, de la plus petite à la plus grande. `cles` : les empreintes de ses entités. */
export function vuesDe(sheet: Sheet, r: RetouchesDePlanche | undefined, cles: readonly string[]): readonly VueSituee[] {
  const [tracees, emportees] = [vuesTracees(sheet, r, cles), (r?.vues ?? []).flatMap((v) => situer(v) ?? [])];
  return emportees.length === 0 ? tracees : [...tracees, ...emportees].sort(parTaille);
}

function vuesTracees({ scene }: Sheet, r: RetouchesDePlanche | undefined, cles: readonly string[]): readonly VueSituee[] {
  const { vues, duRang } = carteDe(scene);
  const changees = vues.length === 0 ? [] : (r?.ajouts ?? []).filter((a) => a.origine !== '');
  if (changees.length === 0) return vues;
  const rangs = new Map(cles.map((cle, i) => [cle, i]));
  const parVue = new Map<VueSituee, Paire[]>();
  for (const { origine, entite } of changees) {
    const i = rangs.get(origine);
    const v = i === undefined ? undefined : duRang[i];
    if (i !== undefined && v) parVue.set(v, [...(parVue.get(v) ?? []), [scene.entities[i] as DrawEntity, entite]]);
  }
  const parties = new Set(r?.masques);
  return vues.flatMap((v) => {
    const siens = duRang.flatMap((x, i) => (x === v ? [cles[i] as string] : []));
    const l = parVue.get(v)?.map(([avant, apres]) => [reperes(avant), reperes(apres)] as const);
    const retour = l && retourCommun(l, siens.length / 2);
    if (!retour) return [v];
    // ⚠ Ce que la main a oublié d'emmener se mesure encore là où il est resté.
    return [{ ...v, retour }, ...(siens.every((cle) => parties.has(cle)) ? [] : [v])];
  });
}

/** Au centième près, comme l'empreinte d'une entité. */
const JUSTE = 0.02;
/** Trop court, un trait ne dit pas dans quelle direction il est. */
const COURT = 0.5;
/** La plupart ont bougé ensemble : il est rare d'en essayer deux. */
const ESSAIS = 12;

/** Les points auxquels on reconnaît une entité, où qu'elle soit. */
export function reperes(e: EntiteDessin): readonly Pt[] {
  switch (e.kind) {
    case 'ligne':
      return [e.a, e.b];
    case 'polyligne':
      return e.points;
    case 'cercle':
    case 'arc':
      return [e.c];
    case 'texte':
      return [e.at];
    case 'hachure':
    case 'remplissage':
      return e.contour;
    default:
      return [];
  }
}

/** Les points d'un trait, avant un geste et après. */
export type Trajet = readonly [readonly Pt[], readonly Pt[]];

/** Ce mouvement ramène ce trait d'où il vient. */
export const ramene = (t: Affine, [avant, apres]: Trajet): boolean =>
  apres.length > 0 &&
  apres.length === avant.length &&
  apres.every((q, k) => {
    const [p, a] = [t.point(q), avant[k] as Pt];
    return Math.hypot(p.x - a.x, p.y - a.y) <= JUSTE;
  });

/**
 * Le mouvement que la main a donné à plus de `assez` de ces traits, à l'envers ; `null` s'ils
 * n'en ont pas un en commun : la vue dont on n'a tiré que quelques traits est restée où elle
 * était.
 */
export function retourCommun(l: readonly Trajet[], assez: number, court = COURT): Affine | null {
  if (l.length <= assez) return null;
  const essayer = ([avant, apres]: Trajet): Affine | undefined => retoursPossibles(avant, apres, court).find((t) => l.filter((x) => ramene(t, x)).length > assez);
  for (let i = 0; i < l.length; i += Math.max(1, Math.floor(l.length / ESSAIS))) {
    const commun = essayer(l[i] as Trajet);
    if (commun) return commun;
  }
  // Un trou n'a qu'un centre, qui ne dit pas comment on l'a tourné ; plusieurs le disent.
  const premiers = (k: 0 | 1): Pt[] => l.flatMap((x) => x[k].slice(0, 1));
  return essayer([premiers(0), premiers(1)]) ?? null;
}

/** Les deux mouvements qui ramènent ce trait à sa place : l'un tourne la feuille, l'autre la retourne. */
function retoursPossibles(avant: readonly Pt[], apres: readonly Pt[], court: number): Affine[] {
  const [a = pt(0, 0)] = avant;
  const eloignement = (p: Pt): number => Math.hypot(p.x - a.x, p.y - a.y);
  const k = avant.reduce((m, p, i) => (eloignement(p) > eloignement(avant[m] as Pt) ? i : m), 0);
  const [b, a2, b2] = [avant[k], apres[0], apres[k]];
  if (!b || !a2 || !b2 || eloignement(b) < court) return [];
  const direct = similitude(a2, a, b2, b, true);
  if (!direct) return [];
  const m = symetrie(a, b);
  return [direct, { point: (p) => m.point(direct.point(p)), rotation: m.rotation - direct.rotation, facteur: direct.facteur, miroir: true }];
}
