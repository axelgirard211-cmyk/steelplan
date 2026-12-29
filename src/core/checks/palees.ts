import type { ActionIntensities } from '../analysis/loadCases';
import { tetesDePalee } from '../build/buildBracing';
import { traveesDePalee } from '../build/palees';
import type { StructuralModel } from '../build/types';
import type { Member } from '../geometry/member';
import { buildingLength, ridgeHeight, ridgeY, roofZ } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { estAjoutee } from '../model/retouches3d';
import type { ReactionPalee } from './types';

/**
 * LES PALÉES — combien il y en a de chaque côté, ce que chacune prend du vent de
 * pignon, et ce qu'elle en rend à ses deux pieds.
 */

export type Famille = 'toiture' | 'long-pan' | 'pignon';

/** Où est cette diagonale, et de quelle palée : lu sur sa place, que la main ou le générateur l'ait posée. */
export function palee(p: ProjectParams, m: Pick<Member, 'start' | 'end'>): { readonly famille: Famille; readonly cote: string; readonly palee: string } {
  const y = (m.start.y + m.end.y) / 2;
  const x = (m.start.x + m.end.x) / 2;
  const monopente = p.grid.roofType === 'monopente';
  const cote = String(Number(y > (monopente ? p.grid.span / 2 : ridgeY(p.grid))));
  const travee = String(Math.floor(x / p.grid.baySpacing + 1e-6));
  if (Math.abs(m.end.x - m.start.x) < 0.05 * Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z)) {
    return { famille: 'pignon', cote: String(Math.round(x / 1000)), palee: `${Math.round(y / 1000)}` };
  }
  const sousLeToit = [m.start, m.end].every((q) => Math.abs(q.z - roofZ(p.grid, q.y)) < 0.15 * p.grid.eaveHeight);
  // ⚠ Un seul versant, une seule poutre au vent : à mi-portée, ses deux diagonales se partageaient entre deux côtés.
  return sousLeToit ? { famille: 'toiture', cote: monopente ? '0' : cote, palee: travee } : { famille: 'long-pan', cote, palee: travee };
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

/** Diagonales du générateur que la main a effacées, ou qui ne tiennent plus à rien : le modèle du calcul ne les a plus. */
export function diagonalesAbsentes(p: ProjectParams, model: StructuralModel): string[] {
  const effacees = Object.entries(p.retouches3d.barres).flatMap(([id, r]) => (r.efface ? [id] : []));
  const la = new Set(model.members.map((m) => m.id));
  const lachees = [...model.origines.values()].filter((m) => m.role === 'contreventement' && !la.has(m.id)).map((m) => m.id);
  return [...effacees, ...lachees].filter((id) => paleeGeneree(id) !== null);
}

/** Combien de palées, de chaque côté du bâtiment, avant et après la main. */
export function comptesDePalees(p: ProjectParams, model: StructuralModel): Map<string, Palees> {
  const diagonales = model.members.filter((m) => m.role === 'contreventement');
  const generees = diagonales.filter((m) => !estAjoutee(m.id));
  const avant = new Map<string, Set<string>>();
  const apres = new Map<string, Set<string>>();
  const noter = (dans: Map<string, Set<string>>, cle: string, x: string): void => void dans.set(cle, (dans.get(cle) ?? new Set()).add(x));

  // Le générateur et la main ne nomment pas les côtés pareil : on les lit tous deux sur la place.
  const parPalee = new Map(generees.map((m) => [m.id.replace(/-[^-]+$/, ''), palee(p, m)]));
  for (const id of [...generees.map((m) => m.id), ...diagonalesAbsentes(p, model)]) {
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
export function partsDesDiagonales(p: ProjectParams, model: StructuralModel): [string, number][] {
  const comptes = comptesDePalees(p, model);
  return model.members.flatMap((m): [string, number][] => {
    if (m.role !== 'contreventement') return [];
    const q = palee(p, m);
    const c = comptes.get(`${q.famille}|${q.cote}`);
    const part = c && c.apres > 0 ? Math.max(1, c.avant) / c.apres : 1;
    return part === 1 ? [] : [[m.id, part]];
  });
}

/** Vent de pignon qui remonte à la toiture et descend par UNE palée d'un long-pan, sans coefficient (N). */
export function ventParPalee(p: ProjectParams, q: ActionIntensities): number {
  // Aire du pignon : rectangle sous l'égout + triangle jusqu'au faîtage.
  const airePignon =
    (p.grid.span * p.grid.eaveHeight +
      (p.grid.span * (ridgeHeight(p.grid) - p.grid.eaveHeight)) / 2) /
    1e6; // m²
  const force = q.wMur * airePignon * 1000; // N
  const nPalees = Math.max(1, traveesDePalee(p).length);
  return force / 2 / (2 * nPalees);
}

/**
 * Ce que chaque palée de long-pan rend à ses deux pieds.
 *
 * La diagonale tendue tire son pied le long du long-pan et le soulève ; l'autre
 * poteau est comprimé d'autant. Le couple se lit sur la palée entière : effort
 * en tête × hauteur = N × travée, quelle que soit la forme de la croix.
 *
 * @param retouche le modèle, quand la main a pu effacer ou ajouter une palée.
 */
export function reactionsDePalees(p: ProjectParams, q: ActionIntensities, retouche: StructuralModel | null = null): ReactionPalee[] {
  const h = ventParPalee(p, q) / 1000;
  if (h <= 0) return [];
  const tetes = tetesDePalee(p);
  const generees = traveesDePalee(p);
  const posees = (['A', 'B'] as const).map((file, k) => {
    const travees = retouche ? traveesPalees(p, retouche, k) : generees;
    // Moins de palées pour le même vent : chacune en prend davantage.
    return { file, travees, h: travees.length > 0 ? (h * Math.max(1, generees.length)) / travees.length : 0, z: tetes[k] as number };
  });
  const toutes = [...new Set(posees.flatMap((x) => x.travees))].sort((a, b) => a - b);
  return toutes.flatMap((t) =>
    posees
      .filter((x) => x.travees.includes(t))
      .map((x) => ({ pieds: [`${x.file}${t + 1}`, `${x.file}${t + 2}`] as const, h: x.h, n: (x.h * x.z) / p.grid.baySpacing })),
  );
}

/** Travées réellement contreventées d'un long-pan. */
function traveesPalees(p: ProjectParams, model: StructuralModel, cote: number): number[] {
  const l = model.members.filter((m) => m.role === 'contreventement').map((m) => palee(p, m));
  return [...new Set(l.filter((x) => x.famille === 'long-pan' && x.cote === String(cote)).map((x) => Number(x.palee)))].sort((a, b) => a - b);
}
