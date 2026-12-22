import type { StructuralModel } from '../build/types';
import type { Member } from '../geometry/member';
import { buildingLength, ridgeY, roofSide, roofSlopeAt, roofZ } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { estAjoutee } from '../model/retouches3d';

/**
 * CE QUE REPREND CHAQUE PIÈCE SECONDAIRE, une fois passée la main.
 *
 * Le générateur pose les pannes au même entraxe, et le calcul le lui demande.
 * Effacer une panne en charge deux autres ; en ajouter une les soulage. Lire
 * l'entraxe du générateur après cela, c'est vérifier un bâtiment qui n'existe
 * plus — trop sûr dans un cas, sourd à ce que l'on vient d'ajouter dans l'autre.
 *
 * Une pièce dont ni elle ni ses voisines n'ont bougé garde l'entraxe du
 * générateur : retoucher un poteau ne change pas le taux d'une panne.
 */
export interface Reprise {
  /** Bande reprise (mm) ; absente, l'entraxe du générateur. */
  readonly entraxe?: number;
  /** Plus grande portée entre deux liernes (mm) ; absente, celle du générateur. */
  readonly entreLiernes?: number;
  /** Effort de la diagonale, rapporté à ce qu'il serait sans retouche. */
  readonly part?: number;
}
export type Reprises = ReadonlyMap<string, Reprise>;

export function reprises(p: ProjectParams, model: StructuralModel): Reprises {
  const out = new Map<string, Reprise>();
  const noter = (id: string, r: Reprise): void => void out.set(id, { ...out.get(id), ...r });

  for (const nappe of NAPPES) {
    const apres = model.members.filter((m) => m.role === nappe.role);
    const avant = telsQueGeneres(model, nappe.role);
    if (!touches(avant, apres)) continue;
    const [bandesAvant, bandesApres] = [bandes(p, nappe, avant), bandes(p, nappe, apres)];
    for (const [id, b] of bandesApres) if (Math.abs(b - (bandesAvant.get(id) ?? Infinity)) > 1) noter(id, { entraxe: b });
  }

  const liernes = new Set(model.members.filter((m) => m.role === 'lierne').map((m) => m.id));
  const rangs = p.secondary.purlins.sagBars.enabled ? p.secondary.purlins.sagBars.rows : 0;
  for (const m of model.members) {
    if (m.role !== 'panne') continue;
    const l = longueur(m);
    const s = [0, ...m.holes.filter((h) => liernes.has(h.from)).map((h) => h.s), l].sort((a, b) => a - b);
    const plusGrande = Math.max(...s.slice(1).map((x, i) => x - (s[i] as number)));
    if (Math.abs(plusGrande - l / (rangs + 1)) > 0.05 * l) noter(m.id, { entreLiernes: plusGrande });
  }

  for (const [id, part] of partsDesDiagonales(p, model)) noter(id, { part });
  return out;
}

/** Les pièces d'un rôle, là où le générateur les posait. */
function telsQueGeneres(model: StructuralModel, role: Member['role']): Member[] {
  const generees = model.members.filter((m) => m.role === role && !estAjoutee(m.id)).map((m) => model.origines.get(m.id) ?? m);
  const la = new Set(generees.map((m) => m.id));
  return [...generees, ...[...model.origines.values()].filter((m) => m.role === role && !la.has(m.id))];
}

const touches = (avant: readonly Member[], apres: readonly Member[]): boolean =>
  avant.length !== apres.length || apres.some((m) => !avant.some((x) => x.id === m.id && proches(x.start, m.start) && proches(x.end, m.end)));

const proches = (a: Member['start'], b: Member['start']): boolean => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1;
const longueur = (m: Member): number => Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z);
const milieu = (m: Member, k: 'x' | 'y' | 'z'): number => (m.start[k] + m.end[k]) / 2;

/* ------------------------------------------------------------------ */
/* Bandes                                                              */
/* ------------------------------------------------------------------ */

/** Une surface portée par des pièces parallèles : un versant, une façade. */
interface Nappe {
  readonly role: Member['role'];
  /** Surface où se trouve la pièce, `null` si elle n'est dans aucune. */
  readonly surface: (p: ProjectParams, m: Member) => string;
  /** Sa position dans la direction qui les sépare (mm), et ce qui borne la surface. */
  readonly cote: (p: ProjectParams, m: Member) => { readonly u: number; readonly bornes: readonly [number, number] };
  /** Axe suivant lequel elles s'étendent : deux pièces sans rien en regard ne sont pas voisines. */
  readonly etendue: (m: Member) => readonly [number, number];
}

const suivant = (m: Member, k: 'x' | 'y' | 'z'): readonly [number, number] => [Math.min(m.start[k], m.end[k]), Math.max(m.start[k], m.end[k])];
const longPan = (m: Member): boolean => Math.abs(m.end.x - m.start.x) > Math.abs(m.end.y - m.start.y);

const NAPPES: readonly Nappe[] = [
  {
    role: 'panne',
    surface: (p, m) => roofSide(p.grid, milieu(m, 'y')),
    cote: (p, m) => {
      const y = milieu(m, 'y');
      const cos = Math.cos(roofSlopeAt(p.grid, y));
      const gauche = roofSide(p.grid, y) === 'gauche';
      const [bas, haut] = [gauche ? Math.min(0, y) : ridgeY(p.grid), gauche ? ridgeY(p.grid) : Math.max(p.grid.span, y)];
      return { u: y / cos, bornes: [bas / cos, haut / cos] };
    },
    etendue: (m) => suivant(m, 'x'),
  },
  {
    role: 'lisse',
    surface: (p, m) => (longPan(m) ? `y${Number(milieu(m, 'y') > p.grid.span / 2)}` : `x${Number(milieu(m, 'x') > buildingLength(p.grid) / 2)}`),
    cote: (p, m) => ({ u: milieu(m, 'z'), bornes: [0, longPan(m) ? p.grid.eaveHeight : roofZ(p.grid, milieu(m, 'y'))] }),
    etendue: (m) => suivant(m, longPan(m) ? 'x' : 'y'),
  },
  {
    role: 'potelet',
    surface: (p, m) => String(Number(milieu(m, 'x') > buildingLength(p.grid) / 2)),
    // Bornée par les deux poteaux d'angle, qui prennent leur moitié.
    cote: (p, m) => ({ u: milieu(m, 'y'), bornes: [milieu(m, 'y') / 2, (milieu(m, 'y') + p.grid.span) / 2] }),
    etendue: (m) => suivant(m, 'z'),
  },
];

/** De la moitié de ce qui la sépare de chaque voisine, ou du bord. */
function bandes(p: ProjectParams, nappe: Nappe, pieces: readonly Member[]): Map<string, number> {
  const l = pieces.map((m) => ({ id: m.id, surface: nappe.surface(p, m), etendue: nappe.etendue(m), ...nappe.cote(p, m) }));
  return new Map(
    l.map((a) => {
      const enRegard = l.filter((b) => b !== a && b.surface === a.surface && Math.min(a.etendue[1], b.etendue[1]) - Math.max(a.etendue[0], b.etendue[0]) > 0.1 * (a.etendue[1] - a.etendue[0]));
      const avant = Math.max(-Infinity, ...enRegard.filter((b) => b.u < a.u - 1).map((b) => b.u));
      const apres = Math.min(Infinity, ...enRegard.filter((b) => b.u > a.u + 1).map((b) => b.u));
      const bas = Number.isFinite(avant) ? (a.u - avant) / 2 : a.u - a.bornes[0];
      const haut = Number.isFinite(apres) ? (apres - a.u) / 2 : a.bornes[1] - a.u;
      return [a.id, Math.max(0, bas) + Math.max(0, haut)] as const;
    }),
  );
}

/* ------------------------------------------------------------------ */
/* Contreventements                                                    */
/* ------------------------------------------------------------------ */

export type Famille = 'toiture' | 'long-pan' | 'pignon';

/** Où est cette diagonale, et de quelle palée : lu sur sa place, que la main ou le générateur l'ait posée. */
export function palee(p: ProjectParams, m: Pick<Member, 'start' | 'end'>): { readonly famille: Famille; readonly cote: string; readonly palee: string } {
  const y = (m.start.y + m.end.y) / 2;
  const x = (m.start.x + m.end.x) / 2;
  const cote = String(Number(y > (p.grid.roofType === 'monopente' ? p.grid.span / 2 : ridgeY(p.grid))));
  const travee = String(Math.floor(x / p.grid.baySpacing + 1e-6));
  if (Math.abs(m.end.x - m.start.x) < 0.05 * Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z)) {
    return { famille: 'pignon', cote: String(Math.round(x / 1000)), palee: `${Math.round(y / 1000)}` };
  }
  const sousLeToit = [m.start, m.end].every((q) => Math.abs(q.z - roofZ(p.grid, q.y)) < 0.15 * p.grid.eaveHeight);
  return { famille: sousLeToit ? 'toiture' : 'long-pan', cote, palee: travee };
}

const PREFIXES: Record<string, Famille> = { CVT: 'toiture', CVP: 'long-pan', CVG: 'pignon' };

/** Les palées du générateur, « CVP-4-1 » : la travée, puis le côté. */
function paleeGeneree(id: string): { famille: Famille; cote: string; palee: string } | null {
  const [prefixe, a, b] = id.split('-');
  const famille = PREFIXES[prefixe ?? ''];
  if (!famille || a === undefined || b === undefined) return null;
  return famille === 'pignon' ? { famille, cote: a, palee: b } : { famille, cote: b, palee: a };
}

export interface Palees {
  readonly famille: Famille;
  readonly avant: number;
  readonly apres: number;
}

/** Combien de palées, de chaque côté du bâtiment, avant et après la main. */
export function comptesDePalees(p: ProjectParams, model: StructuralModel): Map<string, Palees> {
  const effacees = Object.entries(p.retouches3d.barres).flatMap(([id, r]) => (r.efface ? [id] : []));
  const diagonales = model.members.filter((m) => m.role === 'contreventement');
  const generees = diagonales.filter((m) => !estAjoutee(m.id));
  const avant = new Map<string, Set<string>>();
  const apres = new Map<string, Set<string>>();
  const noter = (dans: Map<string, Set<string>>, cle: string, x: string): void => void dans.set(cle, (dans.get(cle) ?? new Set()).add(x));

  // Le générateur et la main ne nomment pas les côtés pareil : on les lit tous deux sur la place.
  const parPalee = new Map(generees.map((m) => [m.id.replace(/-[^-]+$/, ''), palee(p, m)]));
  for (const id of [...generees.map((m) => m.id), ...effacees]) {
    const g = paleeGeneree(id);
    if (!g) continue;
    const q = parPalee.get(id.replace(/-[^-]+$/, ''));
    noter(avant, `${g.famille}|${q?.cote ?? coteGenere(p, g)}`, g.palee);
  }
  for (const m of diagonales) {
    const q = palee(p, m);
    noter(apres, `${q.famille}|${q.cote}`, paleeGeneree(m.id)?.palee ?? q.palee);
  }
  return new Map(
    [...new Set([...avant.keys(), ...apres.keys()])].map((k) => [
      k,
      { famille: k.split('|')[0] as Famille, avant: avant.get(k)?.size ?? 0, apres: apres.get(k)?.size ?? 0 },
    ]),
  );
}

/** Côté d'une palée entièrement effacée, dont il ne reste que le nom. */
const coteGenere = (p: ProjectParams, g: { famille: Famille; cote: string }): string =>
  g.famille === 'pignon' ? String(g.cote === '0' ? 0 : Math.round(buildingLength(p.grid) / 1000)) : g.cote;

/** ⚠ Moins de palées pour le même vent : chacune en prend davantage. */
function partsDesDiagonales(p: ProjectParams, model: StructuralModel): [string, number][] {
  const comptes = comptesDePalees(p, model);
  return model.members.flatMap((m): [string, number][] => {
    if (m.role !== 'contreventement') return [];
    const q = palee(p, m);
    const c = comptes.get(`${q.famille}|${q.cote}`);
    const part = c && c.apres > 0 ? Math.max(1, c.avant) / c.apres : 1;
    return part === 1 ? [] : [[m.id, part]];
  });
}

/* ------------------------------------------------------------------ */
/* Maintiens des portiques                                             */
/* ------------------------------------------------------------------ */

/**
 * Plus grande longueur de chaque barre de portique sans panne, ou sans lisse,
 * pour la tenir (mm) ; `null` là où la main n'a rien changé.
 */
export function maintiensDesBarres(model: StructuralModel): (id: string) => number | null {
  const portees = (role: 'panne' | 'lisse'): { avant: readonly Member[]; apres: readonly Member[] } | null => {
    const [avant, apres] = [telsQueGeneres(model, role), model.members.filter((x) => x.role === role)];
    return avant.length > 0 && touches(avant, apres) ? { avant, apres } : null;
  };
  const [pannes, lisses] = [portees('panne'), portees('lisse')];
  const connus = new Map<string, number | null>();
  return (id) => {
    if (!connus.has(id)) {
      const m = model.members.find((x) => x.id === id);
      const l = m?.role === 'poteau' ? lisses : pannes;
      const [avant, apres] = m && l ? [sansMaintien(m, l.avant), sansMaintien(m, l.apres)] : [0, 0];
      connus.set(id, Math.abs(apres - avant) > 1 ? apres : null);
    }
    return connus.get(id) ?? null;
  };
}

function sansMaintien(m: Member, portees: readonly Member[]): number {
  const poteau = m.role === 'poteau';
  const k = poteau ? 'z' : 'y';
  const x = milieu(m, 'x');
  const [bas, haut] = suivant(m, k);
  const l = longueur(m);
  const s = portees
    .filter((q) => {
      const [x0, x1] = suivant(q, 'x');
      return x0 - 50 <= x && x <= x1 + 50 && (!poteau || Math.abs(milieu(q, 'y') - milieu(m, 'y')) < 1000);
    })
    .map((q) => milieu(q, k))
    .filter((u) => u > bas && u < haut)
    .map((u) => ((u - bas) / Math.max(1, haut - bas)) * l);
  const bornes = [0, ...s, l].sort((a, b) => a - b);
  return Math.max(...bornes.slice(1).map((b, i) => b - (bornes[i] as number)));
}
