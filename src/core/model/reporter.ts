/**
 * Reporte sur `sur` ce qui diffère de `avant` à `apres`, réglage par réglage, et rien d'autre.
 *
 * Un calcul part du projet tel qu'il était quand on l'a lancé ; quand on accepte son résultat,
 * la saisie a pu avancer. ⚠ Recopier une liste de champs tenue à la main en oubliait un à
 * chaque réglage ajouté : il était proposé, vérifié, puis perdu à l'application.
 */
export function reporterChangements<T>(avant: T, apres: T, sur: T): T {
  if (!estObjet(avant) || !estObjet(apres) || !estObjet(sur)) return pareils(avant, apres) ? sur : apres;
  const out: Record<string, unknown> = { ...sur };
  let change = false;
  for (const k of new Set([...Object.keys(avant), ...Object.keys(apres)])) {
    out[k] = reporterChangements(avant[k], apres[k], sur[k]);
    change ||= out[k] !== sur[k];
  }
  return change ? (out as T) : sur;
}

/** Une liste se compare et se remplace entière : ses éléments n'ont pas de nom. */
const pareils = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

const estObjet = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
