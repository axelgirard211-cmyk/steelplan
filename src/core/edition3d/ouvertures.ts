import { passagesBarres } from '../build/palees';
import { repereFacade } from '../build/secondaire/ouvertures';
import { ouverturesRefusees } from '../build/secondaire/refusDesOuvertures';
import type { StructuralModel } from '../build/types';
import type { Bout } from '../geometry/coupeDAbout';
import { enMm } from '../math/nombre';
import { sub, v3, type Vec3 } from '../math/vec3';
import { FACES_OUVERTURE, LIBELLE_FACE, numeroDOuverture, type FaceOuverture, type Ouverture, type OuvertureParams } from '../model/ouvertures';
import type { ProjectParams } from '../model/project';
import { boulonsDe } from './boulons';
import { lexique } from './lexique';
import type { Mouvement } from './mouvement';
import type { Designation } from './mouvoir';
import { Refus } from './refus';

/**
 * UNE OUVERTURE MENÉE PAR SON CADRE — portail, porte ou châssis.
 *
 * ⚠ Ce ne sont pas quatre barres comme les autres. Les lisses s'arrêtent à ses montants, le
 * bardage s'y interrompt, le vent s'y reporte : mener le cadre seul laissait le vide où il était,
 * des lisses coupées en l'air et d'autres en travers de la porte. C'est donc l'ouverture du projet
 * qui change, et le générateur refait autour d'elle tout ce qui en dépend.
 */

/** Ce qui borde le vide : montant gauche, montant droit, linteau, traverse basse. */
const COTES = ['MG', 'MD', 'LT', 'TB'] as const;
type Cote = (typeof COTES)[number];

/** Une ouverture, et ce que l'on a pris de son cadre. */
interface Cadre {
  readonly o: Ouverture;
  readonly pris: ReadonlySet<Cote>;
  readonly entier: boolean;
}

/** Un geste qui s'écarte de la façade, ou du sol, de moins que cela la suit encore (mm) : une ouverture n'en sort pas. */
const PRES = 500;
/** Au dixième : un point visé tombe rarement au millimètre, et cela ne se voit pas dans la fiche du projet. */
const arrondi = (v: number): number => Math.round(v * 10) / 10 + 0;
const nul = (v: number): boolean => Math.abs(v) < 0.05;

const cotesDe = (o: Ouverture): readonly Cote[] => (o.allege > 0 ? COTES : COTES.filter((c) => c !== 'TB'));
const idDe = (o: Ouverture, c: Cote): string => `${o.id}-${c}`;

/* ---------------- Ce que l'on a pris ---------------- */

/** Les ouvertures dont la sélection prend le cadre ; `null` si elle prend aussi autre chose, qui se mène barre par barre. */
function cadresPris(p: ProjectParams, m: StructuralModel, { pieces, bouts = [] }: Designation): readonly Cadre[] | null {
  if (!p.ouvertures.enabled) return null;
  const lx = lexique(m);
  const dites = new Map(p.ouvertures.items.flatMap((o) => cotesDe(o).map((c) => [idDe(o, c), { o, c }] as const)));
  const ids = [...pieces];
  const prises = new Set(ids.filter((id) => dites.has(id) && lx.barres.has(id)));
  if (prises.size === 0) return null;

  // Ce qui est posé sur le cadre le suit de lui-même, et les boulons qui l'y tiennent.
  const suit = (id: string): boolean => prises.has(id) || lx.meneurs(id).some((x) => prises.has(x));
  if (!ids.every((id) => suit(id) || boulonsDe(m).get(id)?.pieces.some(suit))) return null;
  // Et ce qui s'y arrête : tirer un montant d'une fenêtre prend aussi le bout du linteau et ceux des lisses.
  const tenue = (piece: string, bout: Bout): boolean => {
    const x = dites.get(piece);
    if (x && (x.c === 'LT' || x.c === 'TB')) return prises.has(idDe(x.o, bout === 'start' ? 'MG' : 'MD'));
    if (x) return prises.has(idDe(x.o, bout === 'start' ? 'TB' : 'LT'));
    const b = lx.barres.get(piece);
    return b !== undefined && [...prises].some((id) => auBout(b[bout], b[bout === 'start' ? 'end' : 'start'], lx.barres.get(id)?.start) && lx.soudees(id).some((e) => lx.percees(e).includes(piece)));
  };
  if (![...bouts].every((x) => tenue(x.piece, x.bout))) return null;

  const cadres = p.ouvertures.items.flatMap((o): Cadre[] => {
    const pris = new Set(cotesDe(o).filter((c) => prises.has(idDe(o, c))));
    return pris.size === 0 ? [] : [{ o, pris, entier: cotesDe(o).every((c) => pris.has(c) || !lx.barres.has(idDe(o, c))) }];
  });
  // ⚠ Tourné à la main, avec son bâtiment ou sans lui, un cadre n'est plus dans la façade où le projet place son ouverture.
  const tourne = ({ o }: Cadre): boolean => cotesDe(o).some((c) => ['haut', 'miroir'].some((k) => k in (p.retouches3d.barres[idDe(o, c)] ?? {})));
  return cadres.some(tourne) ? null : cadres;
}

/** Ce bout est celui des deux qui touche à ce montant. */
const auBout = (q: Vec3, autre: Vec3, montant: Vec3 | undefined): boolean =>
  montant !== undefined && Math.hypot(q.x - montant.x, q.y - montant.y) < Math.hypot(autre.x - montant.x, autre.y - montant.y);

/* ---------------- Où le geste la mène ---------------- */

/** Un écart, lu sur une façade : le long d'elle, vers le haut, et devant elle. */
const lu = (face: FaceOuverture, d: Vec3): { readonly s: number; readonly z: number; readonly n: number } =>
  face.startsWith('long-pan') ? { s: d.x, z: d.z, n: d.y } : { s: d.y, z: d.z, n: d.x };
const etendue = (l: readonly number[]): number => Math.max(...l) - Math.min(...l);

/** L'ouverture entière, menée par ce mouvement : dans sa façade, ou dans une autre. `null` s'il ne la mène dans aucune. */
function menee(p: ProjectParams, o: Ouverture, t: Mouvement): Ouverture | null {
  const { point } = repereFacade(p, o.face);
  const [g, d] = [o.position, o.position + o.largeur];
  const coins = [point(g, o.allege), point(d, o.allege), point(d, o.allege + o.hauteur), point(g, o.allege + o.hauteur)].map(t.point);
  for (const face of FACES_OUVERTURE) {
    const l = coins.map((q) => lu(face, sub(q, repereFacade(p, face).point(0, 0))));
    const [s, z, n] = [l.map((q) => q.s), l.map((q) => q.z), l.map((q) => q.n)];
    // Encore d'aplomb, et à plat dans cette façade.
    if (Math.max(...n.map(Math.abs)) > PRES || etendue(n) > 1 || etendue(s) > o.largeur + 1 || etendue(z) > o.hauteur + 1) continue;
    const position = arrondi(Math.min(...s));
    const bas = arrondi(Math.min(...z));
    // Une porte et un portail restent posés au sol.
    if (o.allege === 0 && Math.abs(bas) > PRES) return null;
    const allege = o.allege === 0 ? 0 : bas;
    return face === o.face && nul(position - o.position) && nul(allege - o.allege) ? null : { ...o, face, position, allege };
  }
  return null;
}

/** Un montant va de côté, un linteau et une traverse basse montent ou descendent. */
const deCote = ({ pris }: Cadre): boolean => pris.has('MG') || pris.has('MD');
const deHaut = ({ pris }: Cadre): boolean => pris.has('LT') || pris.has('TB');

/** La même, un côté du cadre tiré ailleurs ; `null` s'il est tiré autrement : ce n'est plus qu'une barre. */
function tiree(c: Cadre, t: Mouvement): Ouverture | null {
  if (!t.pas) return null;
  const { o, pris } = c;
  const { s, z, n } = lu(o.face, t.pas);
  if (Math.abs(n) > PRES || (!deCote(c) && Math.abs(s) > PRES) || (!deHaut(c) && Math.abs(z) > PRES)) return null;
  const [position, largeur] = tirer(o.position, o.largeur, s, pris.has('MG'), pris.has('MD'));
  const [allege, hauteur] = tirer(o.allege, o.hauteur, z, pris.has('TB'), pris.has('LT'));
  const x = { ...o, position, largeur, allege, hauteur };
  return CHAMPS.every(([k]) => nul(x[k] - o[k])) ? null : x;
}

/** Où commence le vide, et sa taille, quand on en tire le début, la fin ou les deux. */
function tirer(de: number, taille: number, pas: number, debut: boolean, fin: boolean): readonly [number, number] {
  if (!debut) return [de, fin ? arrondi(taille + pas) : taille];
  const la = arrondi(de + pas);
  return [la, fin ? taille : arrondi(de + taille - la)];
}

/** Les ouvertures de ces cadres, une fois menées ; `null` si ce geste ne mène que des barres. */
function menees(p: ProjectParams, l: readonly Cadre[] | null, t: Mouvement): readonly Ouverture[] | null {
  const out = l?.map((c) => (c.entier ? menee(p, c.o, t) : tiree(c, t)));
  return out?.every((o) => o !== null) ? out : null;
}

/* ---------------- L'écrire dans le projet ---------------- */

/** Pourquoi le bâtiment ne recevrait pas l'une d'elles, ou n'en recevrait plus une qu'il a ; `null` s'il les reçoit toutes. */
function raisonDuRefus(p: ProjectParams, items: readonly Ouverture[]): { readonly id: string; readonly raison: string } | null {
  const deja = new Set(ouverturesRefusees(p).map((x) => x.ouverture.id));
  const x = ouverturesRefusees({ ...p, ouvertures: { ...p.ouvertures, items } }).find((r) => !deja.has(r.ouverture.id));
  return x ? { id: x.ouverture.id, raison: x.raison } : null;
}

/** ⚠ Là où elle n'a pas sa place, une ouverture disparaîtrait du bâtiment : le geste est refusé, et dit pourquoi. */
export function menerLesOuvertures(p: ProjectParams, m: StructuralModel, d: Designation, t: Mouvement): OuvertureParams | null {
  const l = menees(p, cadresPris(p, m, d), t);
  if (!l) return null;
  const neuves = new Map(l.map((o) => [o.id, o]));
  const items = p.ouvertures.items.map((o) => neuves.get(o.id) ?? o);
  const refus = raisonDuRefus(p, items);
  if (refus) throw new Refus(`Ouverture ${refus.id} : ${refus.raison}.`);
  return { ...p.ouvertures, items };
}

export interface OuverturesCopiees {
  readonly ouvertures: OuvertureParams;
  /** Les barres de leurs cadres. */
  readonly crees: readonly string[];
  /** Pourquoi les autres n'ont pas été posées. */
  readonly refusees: readonly string[];
}

/** Une ouverture de plus à chaque place. `null` si l'une des copies sort des façades : on ne copie alors que des barres. */
export function copierLesOuvertures(p: ProjectParams, m: StructuralModel, d: Designation, ts: readonly Mouvement[]): OuverturesCopiees | null {
  const cadres = cadresPris(p, m, d);
  if (!cadres?.every((c) => c.entier)) return null;
  const poses = ts.map((t) => menees(p, cadres, t));
  if (poses.length === 0 || poses.some((l) => l === null)) return null;
  let { ouvertures } = p;
  const crees: string[] = [];
  const refusees: string[] = [];
  for (const o of poses.flatMap((l) => l ?? [])) {
    const neuve = { ...o, id: numeroDOuverture(ouvertures.items) };
    const items = [...ouvertures.items, neuve];
    const refus = raisonDuRefus({ ...p, ouvertures }, items);
    if (refus) {
      refusees.push(refus.raison);
      continue;
    }
    ouvertures = { ...ouvertures, items };
    crees.push(...cotesDe(neuve).map((c) => idDe(neuve, c)));
  }
  if (crees.length === 0) throw new Refus(`Ouverture copiée : ${refusees[0] as string}.`);
  return { ouvertures, crees, refusees };
}

/** Sans les ouvertures dont tout le cadre est pris : les lisses et le bardage se referment. `null` s'il n'en est rien. */
export function effacerLesOuvertures(p: ProjectParams, m: StructuralModel, d: Designation): OuvertureParams | null {
  const cadres = cadresPris(p, m, d);
  if (!cadres?.every((c) => c.entier)) return null;
  const parties = new Set(cadres.map((c) => c.o.id));
  return { ...p.ouvertures, items: p.ouvertures.items.filter((o) => !parties.has(o.id)) };
}

/* ---------------- Le dire ---------------- */

const CHAMPS = [
  ['position', 'position'],
  ['largeur', 'largeur'],
  ['hauteur', 'hauteur'],
  ['allege', 'allège'],
] as const;

/** Ce qui a changé d'elles : « position 3 200 mm, largeur 1 000 mm ». */
const change = (a: Ouverture, b: Ouverture): string =>
  [...(a.face === b.face ? [] : [LIBELLE_FACE[b.face].toLowerCase()]), ...CHAMPS.flatMap(([k, nom]) => (nul(b[k] - a[k]) ? [] : [`${nom} ${enMm(b[k])} mm`]))].join(', ');

/** Une phrase par ouverture que ce geste a changée, posée ou retirée, et par croix qui en barre désormais une. */
export function direLesOuvertures(avant: ProjectParams, apres: ProjectParams): string[] {
  if (avant.ouvertures === apres.ouvertures) return [];
  const de = new Map(avant.ouvertures.items.map((o) => [o.id, o]));
  const vers = new Set(apres.ouvertures.items.map((o) => o.id));
  const barrees = new Set(passagesBarres(avant).map((x) => x.ouverture.id));
  return [
    ...apres.ouvertures.items.flatMap((o) => {
      const a = de.get(o.id);
      if (!a) return [`Ouverture ${o.id} posée : ${LIBELLE_FACE[o.face].toLowerCase()}, position ${enMm(o.position)} mm.`];
      return a === o ? [] : [`Ouverture ${o.id} : ${change(a, o)}. La façade a suivi.`];
    }),
    ...avant.ouvertures.items.flatMap((o) => (vers.has(o.id) ? [] : [`Ouverture ${o.id} retirée : la façade se referme.`])),
    ...passagesBarres(apres).flatMap((x) => (barrees.has(x.ouverture.id) ? [] : [`⚠ Ouverture ${x.ouverture.id} : ${x.raison}`])),
  ];
}

/** Ces pièces, et ces abouts, tiennent-ils une ouverture, et elle seule ? */
export const prendUneOuverture = (p: ProjectParams, m: StructuralModel, d: Designation): boolean => cadresPris(p, m, d) !== null;

/** Ce que ce geste ferait d'elles, à montrer pendant qu'on le fait : de combien leur cadre bouge vraiment, et ce qu'elles deviennent. */
export function apercuDesOuvertures(p: ProjectParams, m: StructuralModel, d: Designation, t: Mouvement): { readonly pas: Vec3 | null; readonly texte: string } | null {
  const cadres = cadresPris(p, m, d);
  const l = menees(p, cadres, t);
  const [c, o] = [cadres?.[0], l?.[0]];
  if (!cadres || !c || !l || !o) return null;
  const texte = l.map((x, i) => `${x.id} : ${change((cadres[i] as Cadre).o, x)}`).join(' ; ');
  if (o.face !== c.o.face || !t.pas) return { pas: null, texte };
  // Il glisse dans sa façade, quoi que fasse le pointeur devant elle.
  const s = deCote(c) ? lu(o.face, t.pas).s : 0;
  const z = deHaut(c) && !(c.entier && o.allege === 0) ? t.pas.z : 0;
  return { pas: o.face.startsWith('long-pan') ? v3(s, 0, z) : v3(0, s, z), texte };
}
