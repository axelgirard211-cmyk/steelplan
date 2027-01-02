import { getProfile } from '../catalog/index';
import { sortant, type Bout } from '../geometry/coupeDAbout';
import { fibreAbscissa, memberFrame, type Member } from '../geometry/member';
import type { Notch, NotchSide } from '../geometry/notches';
import { sectionOutline } from '../geometry/section';
import type { ProjectParams } from '../model/project';
import type { Entaille } from '../model/retouches3d';
import { longueurAxe } from '../build/connections/geom';
import type { StructuralModel } from '../build/types';
import { Carnet, nanometre, type Retouche } from './carnet';

/**
 * GRUGER un about : retirer une semelle, et ce qu'il faut d'âme, pour qu'une
 * barre vienne buter contre l'âme d'une autre.
 */

export interface Grugeage {
  readonly bout: Bout;
  /** Depuis l'extrémité, le long de la barre (mm). */
  readonly longueur: number;
  /** Depuis la fibre extrême, dans la section (mm). */
  readonly profondeur: number;
  readonly cote: NotchSide;
}

/** Les profils que l'on grugue : ceux qui ont des semelles. */
export const seGruge = (b: Pick<Member, 'profileId'>): boolean => ['I', 'U'].includes(getProfile(b.profileId).shape);

export function gruger(p: ProjectParams, m: StructuralModel, id: string, g: Grugeage): Retouche | null {
  const b = m.members.find((x) => x.id === id);
  if (!b || !seGruge(b)) return null;
  const pr = getProfile(b.profileId);
  const maxi = g.cote === 'sup' || g.cote === 'inf' ? pr.h : pr.b;
  if (g.longueur <= 0 || g.profondeur <= 0 || g.profondeur >= maxi) return null;
  const f = memberFrame(b);
  // Jusqu'à la fibre la plus longue : un about coupé de biais garderait un éclat de semelle.
  const s = sectionOutline(pr, 1).outer.map((q) => fibreAbscissa(f, b.start, g.bout === 'start' ? b.cutStart : b.cutEnd, q));
  const [bord, court] = g.bout === 'start' ? [Math.min(...s), Math.max(...s)] : [Math.max(...s), Math.min(...s)];
  const fin = court - sortant(g.bout) * g.longueur;
  const c = new Carnet(p);
  const e = entailleDe({ s0: Math.min(bord, fin), s1: Math.max(bord, fin), depth: g.profondeur, side: g.cote }, longueurAxe(b));
  c.completer('barres', id, { entailles: [...(c.lire('barres', id)?.entailles ?? []), e] });
  return c.rendre();
}

/** Referme une entaille, désignée par son rang ; toutes, sans rang. */
export function degruger(p: ProjectParams, id: string, rang?: number): Retouche {
  const c = new Carnet(p);
  const l = c.lire('barres', id)?.entailles ?? [];
  c.completer('barres', id, { entailles: rang === undefined ? undefined : l.filter((_, i) => i !== rang) });
  return c.rendre();
}

/** Laisse une barre ajoutée comme elle est tracée, ou la rend au générateur, qui la gruge où elle arrive sur une poutre. */
export function laisserBrute(p: ProjectParams, id: string, brute: boolean): Retouche {
  const c = new Carnet(p);
  c.completer('barres', id, { sansGrugeage: brute ? true : undefined });
  return c.rendre();
}

/** Écrite depuis l'about le plus proche, pour y rester quand la barre change de longueur. */
export function entailleDe(n: Omit<Notch, 'reason'>, l: number): Entaille {
  const fin = (n.s0 + n.s1) / 2 > l / 2;
  const [s0, s1] = fin ? [l - n.s1, l - n.s0] : [n.s0, n.s1];
  return { s0: nanometre(s0), s1: nanometre(s1), depth: nanometre(n.depth), side: n.side, ...(fin ? { depuis: 'fin' as const } : {}) };
}
