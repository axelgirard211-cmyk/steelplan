import { hautDeFacade, piedDuBardage } from '../build/enveloppe';
import type { StructuralModel } from '../build/types';
import type { Member } from '../geometry/member';
import { distance } from '../math/vec3';
import type { FaceOuverture } from '../model/ouvertures';
import type { ProjectParams } from '../model/project';

/**
 * CE QUE PORTE CHAQUE LISSE, et la longueur de poteau que les lisses laissent libre.
 *
 * ⚠ Les deux se prenaient sur l'entraxe courant. La lisse du haut porte aussi la moitié de ce
 * qui monte jusqu'à la toiture, celle du bas tout ce qui pend sous elle ; et un poteau n'est
 * tenu ni sous la première, ni au-dessus de la dernière.
 */

/** Hauteur de bardage que porte chaque lisse, par identifiant : de mi-distance en mi-distance de ses voisines (mm). */
export function bandesDesLisses(p: ProjectParams, model: StructuralModel): ReadonlyMap<string, number> {
  const murs = new Map<FaceOuverture, Pose[]>();
  for (const m of model.members) {
    if (m.role !== 'lisse') continue;
    const pose = poseDe(m);
    const mur = murs.get(pose.face);
    if (mur) mur.push(pose);
    else murs.set(pose.face, [pose]);
  }

  const out = new Map<string, number>();
  for (const [face, poses] of murs) {
    const haut = hautDeFacade(p, face);
    for (const x of poses) {
      const voisines = poses.filter((v) => Math.min(v.b, x.b) - Math.max(v.a, x.a) > 1).map((v) => v.z);
      const dessous = Math.max(...voisines.filter((z) => z < x.z - 1));
      const dessus = Math.min(...voisines.filter((z) => z > x.z + 1));
      out.set(
        x.id,
        (Number.isFinite(dessous) ? (x.z - dessous) / 2 : sousLaPremiere(p, x.z)) +
          (Number.isFinite(dessus) ? dessus - x.z : moyenneAMiPortee(haut, x.a, x.b) - x.z) / 2,
      );
    }
  }
  return out;
}

/** Plus grande longueur de chaque poteau que rien ne retient de côté : sous la première lisse, entre deux, au-dessus de la dernière (mm). */
export function longueursLibresDesPoteaux(model: StructuralModel): ReadonlyMap<string, number> {
  const niveaux = new Map(model.members.filter((m) => m.role === 'lisse').map((m) => [m.id, m.start.z]));
  const out = new Map<string, number>();
  for (const m of model.members) {
    if (m.role !== 'poteau') continue;
    // Celles qui s'y boulonnent, et non toutes celles de la façade : une ouverture en interrompt.
    const tenues = m.holes.flatMap((h) => niveaux.get(h.from) ?? []).map((z) => z - m.start.z);
    out.set(m.id, plusGrandIntervalle([0, ...tenues, distance(m.start, m.end)]));
  }
  return out;
}

export function plusGrandIntervalle(abscisses: readonly number[]): number {
  const l = [...abscisses].sort((x, y) => x - y);
  return Math.max(...l.slice(1).map((x, i) => x - (l[i] as number)));
}

/* ------------------------------------------------------------------ */

interface Pose {
  readonly id: string;
  readonly face: FaceOuverture;
  /** Étendue le long de la façade, et altitude (mm). */
  readonly a: number;
  readonly b: number;
  readonly z: number;
}

function poseDe({ id, start, end }: Member): Pose {
  const longPan = Math.abs(end.x - start.x) > Math.abs(end.y - start.y);
  const [s, e] = longPan ? [start.x, end.x] : [start.y, end.y];
  // Une lisse se plaque dehors : du côté négatif de la première file, ou au-delà de la dernière.
  const premiere = (longPan ? start.y : start.x) < 0;
  const face = longPan ? (premiere ? 'long-pan-gauche' : 'long-pan-droit') : premiere ? 'pignon-ouest' : 'pignon-est';
  return { id, face, a: Math.min(s, e), b: Math.max(s, e), z: start.z };
}

/** Sous la première lisse, la tôle ne tient qu'à elle. Sans lisse courante, le mur pose au sol : la moitié. */
function sousLaPremiere(p: ProjectParams, z: number): number {
  return p.secondary.rails.enabled ? Math.max(0, z - piedDuBardage(p)) : z / 2;
}

/**
 * Hauteur uniforme qui plie la lisse autant que `haut` : près du milieu, une charge compte plus
 * qu'au bout. Seul un pignon qui passe le faîtage au milieu d'une travée s'en ressent.
 */
function moyenneAMiPortee(haut: (s: number) => number, a: number, b: number): number {
  const N = 50;
  let somme = 0;
  let poids = 0;
  for (let i = 0; i < N; i++) {
    const t = (i + 0.5) / N;
    const w = Math.min(t, 1 - t);
    somme += w * haut(a + t * (b - a));
    poids += w;
  }
  return somme / poids;
}
