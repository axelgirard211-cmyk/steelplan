import type { Member } from '../geometry/member';
import type { ProjectParams } from '../model/project';
import type { StructuralModel } from '../build/types';
import type { Mouvement } from './mouvement';
import { Recopie, type Creation } from './recopie';

/**
 * COPIER, en une ou plusieurs fois : la même commande sert à la copie, au
 * réseau rectangulaire, au réseau polaire et au miroir qui garde l'original.
 *
 * Une barre vient avec ce qui est soudé sur elle, et une panne avec les
 * échantignolles qu'il lui faut là où elle arrive.
 */
export function copier(p: ProjectParams, m: StructuralModel, pieces: Iterable<string>, mouvements: readonly Mouvement[]): Creation {
  const r = new Recopie(p, m);
  const { lx } = r;
  const choisies = new Set(pieces);
  // Ce qui est soudé sur une barre fait partie d'elle.
  const soudees = new Set<string>();
  const cornieres = new Set<string>();
  for (const id of choisies) {
    if (!lx.barres.has(id)) continue;
    for (const x of lx.soudees(id)) if (!choisies.has(x)) soudees.add(x);
    for (const x of attachesDe(r, id)) cornieres.add(x);
  }

  for (const t of mouvements) {
    const noms = r.serie(t);
    // Une barre déjà là garde ce qu'elle porte : rien ne s'y ajoute sans qu'on l'ait demandé.
    const aRecopier = (x: { readonly id: string; readonly porteur: string | null }): boolean =>
      choisies.has(x.id) || (soudees.has(x.id) && r.neuf(noms.get(x.porteur ?? '')));
    const barres = m.members.filter((b) => choisies.has(b.id));
    for (const b of barres) r.barre(b, t, noms);
    // Provisoires : à la place d'une traverse effacée, le générateur repose lui-même ses cornières.
    for (const b of m.members) if (!choisies.has(b.id) && aRecopier(b)) r.provisoire(b, t, noms, false);
    for (const id of cornieres) r.provisoire(lx.barres.get(id) as Member, t, noms, true);
    for (const h of m.haunches) if (aRecopier(h)) r.jarret(h, t, noms);
    for (const pl of m.plates) if (aRecopier(pl)) r.tole(pl, t, noms);
  }
  return r.rendre();
}

/** Les cornières où cette panne, ou cette lisse, est boulonnée. */
function attachesDe({ lx }: Recopie, id: string): string[] {
  const b = lx.barres.get(id) as Member;
  if (b.role !== 'panne' && b.role !== 'lisse') return [];
  return [...new Set(b.holes.map((h) => h.from))].filter((x) => {
    const role = lx.barres.get(x)?.role;
    return role === 'attache' || role === 'equerre';
  });
}
