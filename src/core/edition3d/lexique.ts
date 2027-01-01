import type { Member } from '../geometry/member';
import type { Weld } from '../geometry/weld';
import { estAjoutee } from '../model/retouches3d';
import { PART, PORTEUSES } from '../build/retouches/deUnBloc';
import { listerBoulons } from '../build/bolts';
import type { Haunch, Plate, StructuralModel } from '../build/types';

/**
 * QUI SUIT QUI, quand la main déplace une pièce.
 *
 * Le générateur repose les assemblages sur les barres où qu'elles soient : la
 * platine suit sa traverse, l'échantignolle sa panne, la diagonale ses poteaux.
 * Sélectionner un portique entier à la fenêtre et le déplacer désigne donc deux
 * fois la même chose — la traverse, et la platine qui la suit déjà. Déplacée deux
 * fois, la platine se retrouvait deux fois trop loin.
 */
export interface Lexique {
  readonly barres: ReadonlyMap<string, Member>;
  readonly jarrets: ReadonlyMap<string, Haunch>;
  readonly toles: ReadonlyMap<string, Plate>;
  readonly cordons: ReadonlyMap<string, Weld>;
  /** Pièces que celle-ci suit d'elle-même ; vide si rien ne la mène. */
  readonly meneurs: (id: string) => readonly string[];
  /** Pièces soudées en atelier sur celle-ci. */
  readonly soudees: (id: string) => readonly string[];
  /** Barres percées POUR celle-ci : la panne pour son échantignolle, ou pour la lierne qui la traverse. */
  readonly percees: (id: string) => readonly string[];
  /** Pièces où s'attache chaque about d'une diagonale : `null` s'il est en l'air. */
  readonly appuis: (tube: string) => { readonly start: string | null; readonly end: string | null };
}

export function lexique(m: StructuralModel): Lexique {
  let l = LEXIQUES.get(m);
  if (!l) LEXIQUES.set(m, (l = etablir(m)));
  return l;
}

const LEXIQUES = new WeakMap<StructuralModel, Lexique>();

/** Rôles que le générateur pose sur d'autres barres, et qui les suivent. */
export const SUIVEURS: ReadonlySet<Member['role']> = new Set(['attache', 'equerre', 'lierne', 'contreventement']);

function etablir(m: StructuralModel): Lexique {
  const barres = parId(m.members);
  const jarrets = parId(m.haunches);
  const toles = parId(m.plates);
  const cordons = parId(m.welds);

  const soudees = new Map<string, string[]>();
  for (const x of [...m.members, ...m.haunches, ...m.plates]) if (x.porteur) noter(soudees, x.porteur, x.id);

  // Trous percés POUR une pièce dans les barres qu'elle rencontre.
  const percees = new Map<string, string[]>();
  for (const b of m.members) for (const h of b.holes) if (h.from !== b.id) noter(percees, h.from, b.id);

  // Pièces serrées ensemble, vues depuis chaque tôle.
  const serrees = new Map<string, string[]>();
  for (const b of listerBoulons(m.members, m.plates)) {
    for (const x of b.pieces) if (toles.has(x)) for (const y of b.pieces) if (y !== x) noter(serrees, x, y);
  }
  const barreDe = (id: string): string | null => toles.get(id)?.porteur ?? (barres.has(id) ? id : null);

  const appuis = (tube: string): { start: string | null; end: string | null } => {
    const out: { start: string | null; end: string | null } = { start: null, end: null };
    const b = barres.get(tube);
    if (!b) return out;
    for (const pl of soudees.get(tube) ?? []) {
      const t = toles.get(pl);
      if (t?.kind !== 'plat-tube') continue;
      const d = (q: 'start' | 'end'): number => Math.hypot(t.origin.x - b[q].x, t.origin.y - b[q].y, t.origin.z - b[q].z);
      const bout = d('start') < d('end') ? 'start' : 'end';
      // Soudé sur sa pièce, ou — sous une ferme — boulonné sur elle.
      const goussets = serrees.get(pl) ?? [];
      out[bout] = goussets.map(barreDe).find((x) => x !== null && x !== tube) ?? goussets.flatMap((g) => serrees.get(g) ?? []).find((x) => x !== tube && barres.has(x)) ?? null;
    }
    return out;
  };

  const meneurs = (id: string): string[] => {
    if (estAjoutee(id)) return [];
    const b = barres.get(id);
    if (b) {
      if (!SUIVEURS.has(b.role)) return [];
      if (b.role === 'contreventement') return Object.values(appuis(id)).filter((x): x is string => x !== null);
      return [...(b.porteur ? [b.porteur] : []), ...(percees.get(id) ?? [])];
    }
    const h = jarrets.get(id);
    if (h) return h.porteur ? [h.porteur] : [];
    const t = toles.get(id);
    if (t) {
      const serre = (serrees.get(id) ?? []).flatMap((x) => barreDe(x) ?? []);
      return [...new Set([...(t.porteur ? [t.porteur] : []), ...(percees.get(id) ?? []), ...serre])];
    }
    const w = cordons.get(id);
    return w ? [...w.between] : [];
  };

  return { barres, jarrets, toles, cordons, meneurs, soudees: (id) => soudees.get(id) ?? [], percees: (id) => percees.get(id) ?? [], appuis };
}

const parId = <T extends { readonly id: string }>(l: readonly T[]): Map<string, T> => new Map(l.map((x) => [x.id, x]));

function noter(m: Map<string, string[]>, cle: string, x: string): void {
  const l = m.get(cle);
  if (!l) m.set(cle, [x]);
  else if (!l.includes(x)) l.push(x);
}

/** Les barres du générateur qui portent les autres. */
export const porteusesDe = (m: StructuralModel): Member[] => m.members.filter((b) => PORTEUSES.has(b.role) && !estAjoutee(b.id));

/** Prendre ces pièces, est-ce prendre le bâtiment ? Oui dès que s'y trouvent presque toutes celles qui portent les autres. */
export function estLeBatiment(m: StructuralModel, pieces: Iterable<string>): boolean {
  const porteuses = porteusesDe(m);
  const prises = new Set(pieces);
  return porteuses.length > 0 && porteuses.filter((b) => prises.has(b.id)).length >= PART * porteuses.length;
}

/** Toutes les pièces que l'on peut désigner : barres, jarrets et tôles. */
export const piecesDe = (m: StructuralModel): string[] => [...m.members, ...m.haunches, ...m.plates].map((x) => x.id);
