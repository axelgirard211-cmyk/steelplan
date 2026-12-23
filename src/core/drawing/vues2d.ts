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
}

export const SUR_PLACE: Affine = translation(0, 0);

/** Les vues d'un dessin, de la plus petite à la plus grande, et à laquelle appartient chaque entité. */
interface Carte {
  readonly vues: readonly VueSituee[];
  readonly duRang: readonly (VueSituee | undefined)[];
}

const cartes = new WeakMap<DrawScene, Carte>();
function carteDe(scene: DrawScene): Carte {
  const connue = cartes.get(scene);
  if (connue) return connue;
  const aire = ({ min, max }: Bbox): number => (max.x - min.x) * (max.y - min.y);
  const situer = (v: VueTracee): VueTracee & VueSituee => ({ ...v, zone: emprise(scene.entities.slice(v.de, v.a)), retour: SUR_PLACE });
  const vues = scene.vues.map(situer).sort((a, b) => aire(a.zone) - aire(b.zone));
  const duRang: (VueSituee | undefined)[] = [];
  // Une vue peut en contenir une autre : la plus petite passe la dernière, et l'emporte.
  for (const v of [...vues].reverse()) for (let i = v.de; i < v.a; i++) duRang[i] = v;
  const carte = { vues, duRang };
  cartes.set(scene, carte);
  return carte;
}

/** Une entité de la planche, et ce qu'elle est devenue sous la main. */
type Paire = readonly [DrawEntity, EntiteDessin];

/** Les vues de cette planche retouchée, de la plus petite à la plus grande. `cles` : les empreintes de ses entités. */
export function vuesDe({ scene }: Sheet, r: RetouchesDePlanche | undefined, cles: readonly string[]): readonly VueSituee[] {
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
  return vues.map((v) => {
    const l = parVue.get(v);
    const retour = l && retourCommun(l, duRang.reduce((n, x) => (x === v ? n + 1 : n), 0) / 2);
    return retour ? { ...v, retour } : v;
  });
}

/** Au centième près, comme l'empreinte d'une entité. */
const JUSTE = 0.02;
/** Trop court, un trait ne dit pas dans quelle direction il est. */
const COURT = 0.5;
/** La plupart ont bougé ensemble : il est rare d'en essayer deux. */
const ESSAIS = 12;

/** Les points auxquels on reconnaît une entité, où qu'elle soit. */
function reperes(e: EntiteDessin): readonly Pt[] {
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

/**
 * Le mouvement que la main a donné à plus de `assez` de ces entités, à l'envers ; `null` si
 * elles n'en ont pas un en commun : la vue dont on n'a tiré que quelques traits est restée
 * où elle était.
 */
function retourCommun(l: readonly Paire[], assez: number): Affine | null {
  if (l.length <= assez) return null;
  const paires = l.map(([avant, apres]) => [reperes(avant), reperes(apres)] as const);
  const loin = (a: Pt, b: Pt | undefined): number => (b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity);
  const suivent = (t: Affine): number => paires.filter(([avant, apres]) => apres.length > 0 && apres.every((q, k) => loin(t.point(q), avant[k]) <= JUSTE)).length;
  for (let i = 0; i < paires.length; i += Math.max(1, Math.floor(paires.length / ESSAIS))) {
    const [avant, apres] = paires[i] as (typeof paires)[number];
    const commun = retoursPossibles(avant, apres).find((t) => suivent(t) > assez);
    if (commun) return commun;
  }
  return null;
}

/** Les deux mouvements qui ramènent ce trait à sa place : l'un tourne la feuille, l'autre la retourne. */
function retoursPossibles(avant: readonly Pt[], apres: readonly Pt[]): Affine[] {
  const [a = pt(0, 0)] = avant;
  const eloignement = (p: Pt): number => Math.hypot(p.x - a.x, p.y - a.y);
  const k = avant.reduce((m, p, i) => (eloignement(p) > eloignement(avant[m] as Pt) ? i : m), 0);
  const [b, a2, b2] = [avant[k], apres[0], apres[k]];
  if (!b || !a2 || !b2 || eloignement(b) < COURT) return [];
  const direct = similitude(a2, a, b2, b, true);
  if (!direct) return [];
  const m = symetrie(a, b);
  return [direct, { point: (p) => m.point(direct.point(p)), rotation: m.rotation - direct.rotation, facteur: direct.facteur, miroir: true }];
}
