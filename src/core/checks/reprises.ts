import { telsQueGeneres } from '../build/retouches/origines';
import type { StructuralModel } from '../build/types';
import type { Member } from '../geometry/member';
import { buildingLength, leftSlopeRad, ridgeY, rightSlopeRad, roofSide } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { plusGrandIntervalle } from './lisses';
import { diagonalesSeules, partsDesDiagonales } from './palees';
import { pannesAuFaitage } from './pannes';

/**
 * CE QUE REPREND CHAQUE PANNE, POTELET OU DIAGONALE, une fois passée la main.
 *
 * Le générateur pose les pannes au même entraxe, et le calcul le lui demande.
 * Effacer une panne en charge deux autres ; en ajouter une les soulage. Lire
 * l'entraxe du générateur après cela, c'est vérifier un bâtiment qui n'existe
 * plus — trop sûr dans un cas, sourd à ce que l'on vient d'ajouter dans l'autre.
 * Les lisses, elles, se lisent toujours sur le modèle : voir `lisses.ts`.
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
  /** Diagonale que rien ne croise plus : elle travaille aussi en compression. */
  readonly seule?: true;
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
    const plusGrande = plusGrandIntervalle([0, ...m.holes.filter((h) => liernes.has(h.from)).map((h) => h.s), l]);
    if (Math.abs(plusGrande - l / (rangs + 1)) > 0.05 * l) noter(m.id, { entreLiernes: plusGrande });
  }

  for (const [id, part] of partsDesDiagonales(p, model)) noter(id, { part });
  for (const m of diagonalesSeules(p, model)) noter(m.id, { seule: true });
  return out;
}

/** La main a-t-elle ôté, ajouté ou déplacé une de ces pièces ? */
export const touches = (avant: readonly Member[], apres: readonly Member[]): boolean =>
  avant.length !== apres.length || apres.some((m) => !avant.some((x) => x.id === m.id && proches(x.start, m.start) && proches(x.end, m.end)));

const proches = (a: Member['start'], b: Member['start']): boolean => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1;
const longueur = (m: Member): number => Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z);
const milieu = (m: Member, k: 'x' | 'y' | 'z'): number => (m.start[k] + m.end[k]) / 2;

/* ------------------------------------------------------------------ */
/* Bandes                                                              */
/* ------------------------------------------------------------------ */

/** Une surface portée par des pièces parallèles : un versant, un pignon. */
interface Nappe {
  readonly role: Member['role'];
  /** Surfaces dont la pièce porte une part : la panne faîtière tient les deux versants. */
  readonly surfaces: (p: ProjectParams, m: Member) => readonly string[];
  /** Sa position dans la direction qui les sépare (mm), et ce qui borne la surface. */
  readonly cote: (p: ProjectParams, m: Member, surface: string) => { readonly u: number; readonly bornes: readonly [number, number] };
  /** Axe suivant lequel elles s'étendent : deux pièces sans rien en regard ne sont pas voisines. */
  readonly etendue: (m: Member) => readonly [number, number];
}

const suivant = (m: Member, k: 'x' | 'y' | 'z'): readonly [number, number] => [Math.min(m.start[k], m.end[k]), Math.max(m.start[k], m.end[k])];

const NAPPES: readonly Nappe[] = [
  {
    role: 'panne',
    surfaces: (p, m) => (pannesAuFaitage(p)(m) ? ['gauche', 'droite'] : [roofSide(p.grid, milieu(m, 'y'))]),
    // ⚠ La couverture s'arrête au faîtage : sans faîtière, la dernière panne de chaque versant la tient jusque-là.
    cote: (p, m, versant) => {
      const sommet = ridgeY(p.grid);
      const gauche = versant === 'gauche';
      const y = gauche ? Math.min(milieu(m, 'y'), sommet) : Math.max(milieu(m, 'y'), sommet);
      const cos = Math.cos(gauche ? leftSlopeRad(p.grid) : rightSlopeRad(p.grid));
      return { u: y / cos, bornes: gauche ? [Math.min(0, y) / cos, sommet / cos] : [sommet / cos, Math.max(p.grid.span, y) / cos] };
    },
    etendue: (m) => suivant(m, 'x'),
  },
  {
    role: 'potelet',
    surfaces: (p, m) => [String(Number(milieu(m, 'x') > buildingLength(p.grid) / 2))],
    // Bornée par les deux poteaux d'angle, qui prennent leur moitié.
    cote: (p, m) => ({ u: milieu(m, 'y'), bornes: [milieu(m, 'y') / 2, (milieu(m, 'y') + p.grid.span) / 2] }),
    etendue: (m) => suivant(m, 'z'),
  },
];

/** De la moitié de ce qui la sépare de chaque voisine, ou du bord, sur chaque surface. */
function bandes(p: ProjectParams, nappe: Nappe, pieces: readonly Member[]): Map<string, number> {
  const l = pieces.flatMap((m) => nappe.surfaces(p, m).map((surface) => ({ id: m.id, surface, etendue: nappe.etendue(m), ...nappe.cote(p, m, surface) })));
  const out = new Map<string, number>();
  for (const a of l) {
    const enRegard = l.filter((b) => b !== a && b.surface === a.surface && Math.min(a.etendue[1], b.etendue[1]) - Math.max(a.etendue[0], b.etendue[0]) > 0.1 * (a.etendue[1] - a.etendue[0]));
    const avant = Math.max(-Infinity, ...enRegard.filter((b) => b.u < a.u - 1).map((b) => b.u));
    const apres = Math.min(Infinity, ...enRegard.filter((b) => b.u > a.u + 1).map((b) => b.u));
    const bas = Number.isFinite(avant) ? (a.u - avant) / 2 : a.u - a.bornes[0];
    const haut = Number.isFinite(apres) ? (apres - a.u) / 2 : a.bornes[1] - a.u;
    out.set(a.id, (out.get(a.id) ?? 0) + Math.max(0, bas) + Math.max(0, haut));
  }
  return out;
}
