import type { Sheet } from '../drawing/sheet';

/**
 * PLANCHES À RÉÉMETTRE — celles dont le DESSIN a changé d'un état à l'autre.
 *
 * ⚠ Renvoyer cent planches quand douze ont bougé, c'est demander à l'atelier de
 * les relire toutes, et à coup sûr d'en laisser passer une. On compare donc le
 * contenu, hors cartouche : l'indice, la date et le rang « n/N » changent à
 * chaque diffusion et ne disent rien de la planche.
 */
export type StatutPlanche = 'nouvelle' | 'modifiee' | 'supprimee';

export interface PlancheComparee {
  readonly id: string;
  readonly titre: string;
  /** Rang dans le dossier d'arrivée ; `null` pour une planche qui n'y est plus. */
  readonly rang: number | null;
  readonly statut: StatutPlanche;
}

export interface ComparaisonPlanches {
  readonly planches: readonly PlancheComparee[];
  readonly inchangees: number;
  readonly total: number;
}

export function comparerPlanches(avant: readonly Sheet[], apres: readonly Sheet[]): ComparaisonPlanches {
  const anciennes = new Map(avant.map((s) => [s.id, s]));
  const planches: PlancheComparee[] = [];
  let inchangees = 0;
  for (const [i, s] of apres.entries()) {
    const a = anciennes.get(s.id);
    anciennes.delete(s.id);
    if (a && a.titre === s.titre && a.echelle === s.echelle && dessin(a) === dessin(s)) inchangees += 1;
    else planches.push({ id: s.id, titre: s.titre, rang: i + 1, statut: a ? 'modifiee' : 'nouvelle' });
  }
  for (const s of anciennes.values()) planches.push({ id: s.id, titre: s.titre, rang: null, statut: 'supprimee' });
  return { planches, inchangees, total: apres.length };
}

/** Ce que la planche montre, écrit au centième de millimètre papier. */
function dessin(s: Sheet): string {
  return JSON.stringify(
    s.scene.entities.filter((e) => !('layer' in e) || e.layer !== 'cartouche'),
    (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v),
  );
}
