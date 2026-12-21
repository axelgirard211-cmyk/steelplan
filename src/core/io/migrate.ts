/**
 * Migrations du format de fichier.
 *
 * Règle : un fichier .steelplan enregistré aujourd'hui doit rester ouvrable
 * dans dix ans. Chaque évolution du schéma incrémente CURRENT_VERSION et ajoute
 * une fonction de migration ; on ne modifie JAMAIS une migration déjà publiée.
 */

export const CURRENT_VERSION = 6;

/** Une migration transforme un projet de la version `n` vers `n + 1`. */
type Migration = (raw: Record<string, unknown>) => Record<string, unknown>;

/**
 * Migrations indexées par version de départ.
 *
 * ⚠ 1 → 2 : arrivée des retouches du dessinateur. Le champ manquant prendrait
 * de lui-même sa valeur par défaut ; la version change pour l'autre sens : une
 * version antérieure de SteelPlan, qui ignore ce champ, refuse le fichier au
 * lieu de l'ouvrir en perdant les retouches sans un mot.
 */
const MIGRATIONS: Readonly<Record<number, Migration>> = {
  1: (raw) => ({ ...raw, retouches: [] }),
  /*
   * ⚠ 2 → 3 : arrivée de la grille de prix. Un fichier ancien reçoit la grille
   * par défaut à la relecture ; la version change pour qu'une version antérieure
   * refuse le fichier plutôt que de perdre en silence les prix de l'entreprise.
   */
  2: (raw) => raw,
  /*
   * 3 → 4 : soudure des semelles sur platine d'about (cordons d'angle par
   * défaut, ce qu'étaient tous les projets enregistrés).
   */
  3: (raw) => raw,
  /*
   * 4 → 5 : classe des tiges d'ancrage (`connections.columnBase.anchorClass`).
   * Un fichier ancien reçoit la valeur par défaut, 4.6 : la 8.8 qu'il supposait
   * n'a jamais figuré ni sur ses plans ni dans sa nomenclature — elle n'était
   * qu'une hypothèse du calcul, non une prescription. Sa vérification de pied
   * peut donc se durcir à la relecture, et c'est voulu : elle décrit enfin la
   * tige que le chantier a reçue.
   */
  4: (raw) => raw,
  /*
   * ⚠ 5 → 6 : arrivée de la couverture et du bardage. Un projet existant les
   * reçoit DÉSACTIVÉS : son prix a peut-être déjà été remis à un client, il ne
   * doit pas prendre vingt mille euros de bac à l'ouverture. Le chiffrage les
   * nomme parmi les postes non chiffrés, et une case les ajoute.
   */
  5: (raw) => ({ enveloppe: { couverture: { enabled: false }, bardage: { enabled: false } }, ...raw }),
};

export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatError';
  }
}

/** Amène un projet brut à la version courante du schéma. */
export function migrate(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new FormatError('Le fichier ne contient pas un projet SteelPlan.');
  }
  let obj = raw as Record<string, unknown>;
  const v = obj['version'];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    throw new FormatError('Numéro de version du fichier absent ou invalide.');
  }
  if (v > CURRENT_VERSION) {
    throw new FormatError(
      `Fichier enregistré avec une version plus récente de SteelPlan (format ${v}, cette version lit jusqu'au format ${CURRENT_VERSION}).`,
    );
  }

  let cur = v;
  while (cur < CURRENT_VERSION) {
    const m = MIGRATIONS[cur];
    if (!m) throw new FormatError(`Migration manquante du format ${cur} vers ${cur + 1}.`);
    obj = m(obj);
    cur += 1;
    obj['version'] = cur;
  }
  return obj;
}
