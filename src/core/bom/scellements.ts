import { reperesDesPieds } from '../analysis/pieds';
import { diametreNominal } from '../build/bolts';
import type { Plate, StructuralModel } from '../build/types';
import type { Member } from '../geometry/member';
import type { ClasseTige } from '../model/connections';
import { buildingLength } from '../model/grid';
import type { ProjectParams } from '../model/project';
import { longueurDAncrage } from './boulonnerie';

/**
 * TIGES D'ANCRAGE À SCELLER.
 *
 * Le maçon travaille des semaines avant que l'acier n'arrive : il lui faut
 * savoir, pour chaque pied, où piquer les tiges depuis les axes, à quel niveau
 * araser le béton et de combien laisser dépasser la tige. Tout se lit sur les
 * platines posées dans le modèle : ce sont elles que l'atelier perce.
 */

/** Un pied de la charpente, et la platine qui l'ancre. */
export interface Pied {
  /** « A2 » pour un poteau, comme sur la descente de charges ; sinon le repère de la pièce. */
  readonly repere: string;
  readonly platine: Plate;
  readonly porteur: Member;
}

/** Une tige, depuis le croisement des axes, et le trou de platine où elle passe (mm). */
export interface TigeDAncrage {
  readonly x: number;
  readonly y: number;
  readonly d: number;
  readonly trou: number;
}

/** Pieds qui se scellent de la même façon : même platine, même position sur les axes. */
export interface Scellement {
  /** Repère de la platine. */
  readonly mark: string;
  readonly pieds: readonly Pied[];
  /** Les tiges du premier pied du groupe ; il y en a au moins une. */
  readonly tiges: readonly TigeDAncrage[];
  /** La plus forte : c'est elle qui dépasse le plus. */
  readonly tige: { readonly d: number; readonly classe: ClasseTige; readonly longueur: number };
  /** Longueur prise dans le béton (mm). */
  readonly scellement: number;
  /** Ce qui sort du béton : calage, platine, écrou et filets libres (mm). */
  readonly depassement: number;
  /** Mortier entre le béton et la platine (mm). */
  readonly calage: number;
  /** Niveau du dessus du béton, 0 étant le dessus de la platine des poteaux (mm). */
  readonly arase: number;
  /** Distance de l'axe de façade à l'axe du pied, vers l'extérieur (mm). */
  readonly deport: number;
}

const RANG: Partial<Record<Member['role'], number>> = { poteau: 0, potelet: 1, chevetre: 2 };

/** Un point de la platine, au sol, dans les axes du bâtiment (mm). */
export function surLeSol(pl: Plate, y: number, z: number): Vec2 {
  return { x: pl.origin.x + pl.u.x * y + pl.v.x * z, y: pl.origin.y + pl.u.y * y + pl.v.y * z };
}

/** Tous les pieds ancrés : les poteaux file A puis file B, les potelets, les montants d'ouverture. */
export function piedsDuBatiment(model: StructuralModel, p: ProjectParams): Pied[] {
  const parId = new Map(model.members.map((m) => [m.id, m]));
  const brut = model.plates.flatMap((platine) => {
    const porteur = platine.kind === 'platine-pied' && platine.porteur ? parId.get(platine.porteur) : undefined;
    return porteur ? [{ platine, porteur }] : [];
  });
  const reperes = reperesDesPieds(p, model);
  const pieds = brut.map(({ platine, porteur }) => ({ repere: reperes.get(porteur.id) ?? (porteur.assemblage || porteur.mark), platine, porteur }));
  const rang = (q: Pied): number => RANG[q.porteur.role] ?? 3;
  return pieds.sort(
    (a, b) => rang(a) - rang(b) || a.repere.localeCompare(b.repere, 'fr', { numeric: true }) || a.platine.origin.x - b.platine.origin.x || a.platine.origin.y - b.platine.origin.y,
  );
}

/**
 * Les façons différentes de sceller un pied, dans l'ordre où elles apparaissent.
 *
 * ⚠ Chaque tige a le diamètre qu'appelle son trou, et un pied dont la main a ôté toutes les
 * tiges ne se scelle pas : la planche en annonçait zéro, avec un jeu infini dans la platine.
 */
export function scellements(model: StructuralModel, p: ProjectParams): Scellement[] {
  const cb = p.connections.columnBase;
  const groupes = new Map<string, Scellement & { pieds: Pied[] }>();
  for (const pied of piedsDuBatiment(model, p)) {
    const { platine } = pied;
    if (platine.holes.length === 0) continue;
    const { axe, dehors, leLong } = facadeDe(platine, p);
    const depuisLAxe = platine.holes.map(({ at, d }): TigeDAncrage => {
      const q = surLeSol(platine, at.y, at.z);
      return { x: q.x - axe.x, y: q.y - axe.y, d: diametreNominal({ d, kind: 'ancrage' }), trou: d };
    });
    const deport = (platine.origin.x - axe.x) * dehors.x + (platine.origin.y - axe.y) * dehors.y;
    // Vu depuis sa façade, un pied de la file B se scelle comme celui de la file A.
    const vu = depuisLAxe
      .map((t) => [t.x * leLong.x + t.y * leLong.y, t.x * dehors.x + t.y * dehors.y].map((v) => Math.round(v * 10)))
      .sort((a, b) => (a[0] as number) - (b[0] as number) || (a[1] as number) - (b[1] as number));
    const cle = JSON.stringify([platine.mark, platine.thickness, vu]);
    const deja = groupes.get(cle);
    if (deja) {
      deja.pieds.push(pied);
      continue;
    }
    const d = Math.max(...depuisLAxe.map((t) => t.d));
    const longueur = longueurDAncrage(cb, platine.thickness, d);
    groupes.set(cle, {
      mark: platine.mark,
      pieds: [pied],
      tiges: depuisLAxe.sort((a, b) => a.y - b.y || a.x - b.x),
      tige: { d, classe: cb.anchorClass, longueur },
      scellement: cb.anchorEmbedment,
      depassement: longueur - cb.anchorEmbedment,
      calage: cb.groutThickness,
      arase: platine.origin.z - platine.thickness / 2 - cb.groutThickness,
      deport,
    });
  }
  return [...groupes.values()];
}

/** Les tiges d'un pied, diamètre par diamètre : ce qu'il faut de chacune, et sa longueur. */
export function lotsDeTiges(t: Scellement): { readonly d: number; readonly nombre: number; readonly longueur: number }[] {
  return [...new Set(t.tiges.map((q) => q.d))]
    .sort((a, b) => a - b)
    .map((d) => ({ d, nombre: t.tiges.filter((q) => q.d === d).length, longueur: t.tige.longueur - 2 * (t.tige.d - d) }));
}

/** L'axe de façade dont dépend un pied, et de quel côté est le dehors. */
function facadeDe(platine: Plate, p: ProjectParams): { axe: Vec2; dehors: Vec2; leLong: Vec2 } {
  const { x, y } = platine.origin;
  // Le premier axe de la platine court le long de la façade.
  if (Math.abs(platine.u.x) > Math.abs(platine.u.y)) {
    const arriere = y > p.grid.span / 2;
    return { axe: { x, y: arriere ? p.grid.span : 0 }, dehors: { x: 0, y: arriere ? 1 : -1 }, leLong: { x: 1, y: 0 } };
  }
  const longueur = buildingLength(p.grid);
  const est = x > longueur / 2;
  return { axe: { x: est ? longueur : 0, y }, dehors: { x: est ? 1 : -1, y: 0 }, leLong: { x: 0, y: 1 } };
}

interface Vec2 {
  readonly x: number;
  readonly y: number;
}
