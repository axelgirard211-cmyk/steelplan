import type { StructuralModel } from '../build/types';
import type { Member, MemberRole } from '../geometry/member';
import { frameStations } from '../model/grid';
import type { ProjectParams } from '../model/project';

/**
 * LES PLANS DE PORTIQUE du bâtiment, tels qu'ils sont construits.
 *
 * Tant que le générateur pose tout, deux portiques suffisent à décrire le
 * bâtiment : le courant et celui de rive. Dès que la main en retouche un, ce
 * n'est plus vrai — le portique 3, son poteau alourdi, n'est ni l'un ni l'autre,
 * et lire son taux sur le portique du milieu serait lire celui d'une autre pièce.
 *
 * On relève donc les plans un à un, et l'on rassemble ceux qui se RESSEMBLENT :
 * mêmes barres aux mêmes places, même bande de toiture. Un bâtiment sans retouche
 * retombe sur ses deux portiques, et ne coûte pas une analyse de plus.
 */

/** Rôles qui appartiennent au plan d'un portique. */
export const ROLES_PORTIQUE: readonly MemberRole[] = [
  'poteau',
  'traverse',
  // Le porte-à-faux de rive : sans lui, le portique perdrait la charge du débord.
  'console',
  'membrure-sup',
  'membrure-inf',
  'montant',
  'diagonale',
];

/** Rôles qui reçoivent directement la charge de toiture. */
export const ROLES_TOITURE: readonly MemberRole[] = ['traverse', 'console', 'membrure-sup'];

export interface PlanDePortique {
  /** « 3 », ou « 3′ » pour un portique ajouté entre les files 3 et 4. */
  readonly nom: string;
  /** Rang de sa file ; `null` pour un portique que la main a posé hors des files. */
  readonly file: number | null;
  readonly x: number;
  /** Largeur de toiture qu'il reprend (mm). */
  readonly largeur: number;
  /** Bande du bâtiment qu'il reprend, comptée depuis le pignon le plus proche (mm). */
  readonly bande: readonly [number, number];
  readonly rive: boolean;
  /** Ajouté entre deux files en place : il prend sa part de toiture sans en décharger ses voisines. */
  readonly enPlus: boolean;
  readonly barres: readonly Member[];
}

export interface PlansDePortique {
  readonly plans: readonly PlanDePortique[];
  /** Barres de portique qui ne sont dans aucun plan : l'une d'elles sortie du sien le prive d'une pièce. */
  readonly isolees: readonly Member[];
}

/**
 * Écart admis entre une barre et le plan de son portique (mm).
 *
 * ⚠ Les barres d'un treillis en cornières vont par paires dos à dos, décalées de
 * quelques dizaines de millimètres de part et d'autre du plan. Exiger x
 * exactement égal les exclurait toutes. Les deux cornières d'une paire se
 * rabattent alors sur les mêmes nœuds, ce qui est physiquement correct — elles
 * travaillent ensemble et chacune reçoit sa part de l'effort.
 */
const HORS_PLAN = 250;

export const dansLePlan = (m: Member, x: number): boolean => Math.abs(m.start.x - x) < HORS_PLAN && Math.abs(m.end.x - x) < HORS_PLAN;

interface Ebauche {
  readonly file: number | null;
  readonly x: number;
  readonly barres: Member[];
}

export function plansDePortique(p: ProjectParams, model: StructuralModel): PlansDePortique {
  const files = frameStations(p.grid);
  const ebauches: Ebauche[] = files.map((x, file) => ({ file, x, barres: [] }));
  const isolees: Member[] = [];
  for (const m of model.members) {
    if (!ROLES_PORTIQUE.includes(m.role)) continue;
    const x = (m.start.x + m.end.x) / 2;
    const plan = ebauches.find((e) => dansLePlan(m, e.x));
    if (plan) plan.barres.push(m);
    else if (Math.abs(m.start.x - m.end.x) < HORS_PLAN) ebauches.push({ file: null, x, barres: [m] });
    else isolees.push(m);
  }

  const portiques: Ebauche[] = [];
  for (const e of ebauches) {
    if (e.barres.length === 0) continue;
    // Hors des files, une barre seule n'est pas un portique : rien ne dit ce qu'elle porte.
    if (e.file === null && !e.barres.some((m) => ROLES_TOITURE.includes(m.role))) isolees.push(...e.barres);
    else portiques.push(e);
  }
  portiques.sort((a, b) => a.x - b.x);
  return { plans: nommer(p, portiques), isolees };
}

/**
 * Ce que chaque plan reprend de toiture : la moitié de ce qui le sépare de ses voisins.
 *
 * ⚠ Un portique ajouté ENTRE deux files en place prend sa part, mais n'en
 * décharge pas ses voisines : il faudrait pour cela que toutes les pannes
 * reposent sur lui, ce que le modèle ne garantit pas. Déplacé, en revanche — sa
 * file est vide —, il change bel et bien ce que reprennent les deux autres.
 */
function nommer(p: ProjectParams, l: readonly Ebauche[]): PlanDePortique[] {
  const presentes = new Set(l.flatMap((e) => (e.file === null ? [] : [e.file])));
  const files = frameStations(p.grid);
  const enPlus = (e: Ebauche): boolean => {
    if (e.file !== null) return false;
    const apres = files.findIndex((x) => x > e.x);
    return apres > 0 && presentes.has(apres) && presentes.has(apres - 1);
  };
  const porteurs = l.filter((e) => !enPlus(e));
  const [debut, fin] = [porteurs[0]?.x ?? 0, porteurs[porteurs.length - 1]?.x ?? 0];
  const vus = new Map<number, number>();

  return l.map((e) => {
    const voisins = enPlus(e) ? l : porteurs;
    const i = voisins.indexOf(e);
    const [avant, apres] = [voisins[i - 1]?.x, voisins[i + 1]?.x];
    const seul = avant === undefined && apres === undefined;
    const demi = (x: number | undefined): number => (x === undefined ? 0 : Math.abs(x - e.x) / 2);
    const largeur = seul ? p.grid.baySpacing / 2 : demi(avant) + demi(apres);
    const depart = Math.min(Math.max(0, e.x - demi(avant) - debut), Math.max(0, fin - e.x - demi(apres)));

    const precedente = files.filter((x) => x < e.x).length; // 0 : avant la première file
    const rang = e.file === null ? (vus.get(precedente) ?? 0) + 1 : 0;
    if (e.file === null) vus.set(precedente, rang);
    return {
      nom: e.file === null ? `${precedente}${'′'.repeat(rang)}` : String(e.file + 1),
      file: e.file,
      x: e.x,
      largeur,
      bande: [depart, depart + largeur],
      rive: avant === undefined || apres === undefined,
      enPlus: enPlus(e),
      barres: e.barres,
    };
  });
}

export type Facade = 'gauche' | 'droite';

/** Poteaux d'une même façade, à l'écart de pose près (mm). */
const MEME_FACADE = 500;

/**
 * Les poteaux de façade d'un portique : les plus au-dehors de part et d'autre.
 *
 * ⚠ Eux seuls reçoivent le vent et le bardage. Un poteau ajouté au milieu de la
 * travée prenait le vent de toute une façade, comme s'il était dehors.
 */
export function poteauxDeFacade(barres: readonly Member[]): Map<string, Facade> {
  const ys = barres.flatMap((m) => [m.start.y, m.end.y]);
  const axe = (Math.min(...ys) + Math.max(...ys)) / 2;
  const poteaux = barres.filter((m) => m.role === 'poteau').map((m) => ({ id: m.id, y: (m.start.y + m.end.y) / 2 }));
  const [gauche, droite] = [poteaux.filter((q) => q.y < axe), poteaux.filter((q) => q.y >= axe)];
  const [a, b] = [Math.min(...gauche.map((q) => q.y)), Math.max(...droite.map((q) => q.y))];
  return new Map<string, Facade>([
    ...gauche.filter((q) => q.y - a < MEME_FACADE).map((q) => [q.id, 'gauche'] as const),
    ...droite.filter((q) => b - q.y < MEME_FACADE).map((q) => [q.id, 'droite'] as const),
  ]);
}

/* ------------------------------------------------------------------ */

/** Des portiques qui se ressemblent, et celui que l'on calcule pour tous. */
export interface GroupeDePlans {
  readonly calcule: PlanDePortique;
  readonly plans: readonly PlanDePortique[];
}

/** @param courant abscisse du portique à calculer de préférence, s'il est dans un groupe. */
export function rassembler(plans: readonly PlanDePortique[], courant: number): GroupeDePlans[] {
  const groupes = new Map<string, PlanDePortique[]>();
  for (const plan of plans) {
    const cle = `${plan.rive ? 'rive' : 'courant'}|${plan.largeur.toFixed(0)}|${enOrdre(plan).map(empreinte).join(';')}`;
    groupes.set(cle, [...(groupes.get(cle) ?? []), plan]);
  }
  return [...groupes.values()]
    .map((l) => ({
      calcule: l.find((x) => Math.abs(x.x - courant) < 1) ?? (l[0] as PlanDePortique),
      // ⚠ La bande la plus exposée du groupe : le portique calculé vaut pour tous.
      plans: l,
    }))
    .map((g) => ({ ...g, calcule: { ...g.calcule, bande: g.plans.reduce((b, x) => (x.bande[0] < b[0] ? x.bande : b), g.calcule.bande) } }))
    .sort((a, b) => Number(a.calcule.rive) - Number(b.calcule.rive) || rangDe(a, courant) - rangDe(b, courant));
}

const rangDe = (g: GroupeDePlans, courant: number): number => (g.plans.some((x) => Math.abs(x.x - courant) < 1) ? -1 : g.calcule.x);

const cote = (v: number): string => (Math.round(v * 10) / 10 + 0).toFixed(1);
const empreinte = (m: Member): string => [m.role, m.profileId, m.grade, cote(m.start.y), cote(m.start.z), cote(m.end.y), cote(m.end.z)].join(' ');

/** Les barres d'un plan, dans un ordre qui ne dépend que de leur place : à même rang, pièces homologues. */
export function enOrdre(plan: PlanDePortique): Member[] {
  return plan.barres
    .map((m) => ({ m, cle: empreinte(m), dx: m.start.x - plan.x }))
    .sort((a, b) => (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : a.dx - b.dx))
    .map((x) => x.m);
}
