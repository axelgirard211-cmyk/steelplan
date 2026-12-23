/**
 * Tableau de nomenclature : en-têtes, lignes, et un total éventuel.
 *
 * Partagé par toutes les nomenclatures, pour qu'une liste de débit et un
 * chiffrage se lisent de la même façon.
 */
export function Tableau({
  entetes,
  lignes,
  total,
  groupes,
  enToutesLettres = false,
}: {
  entetes: readonly string[];
  lignes: readonly (readonly string[])[];
  total?: readonly string[];
  /** Rangs des lignes qui titrent un groupe, avec son sous-total. */
  groupes?: ReadonlySet<number>;
  /** La première colonne porte des mots, pas des repères : pas de chasse fixe. */
  enToutesLettres?: boolean;
}): JSX.Element {
  /*
   * Les nombres s'alignent à droite, les MOTS à gauche : une désignation
   * calée à droite se lisait en zigzag, d'une longueur de mot à l'autre.
   * Une colonne est textuelle dès qu'une de ses cellules n'est pas un nombre.
   * Une colonne de PHRASES passe à la ligne : les repères d'un colis, d'un seul
   * tenant, repoussaient sa masse hors de l'écran. Un profil, lui, ne se coupe pas.
   */
  const premiere = enToutesLettres ? 'designation lettres' : 'designation';
  const classes = entetes.map((_, j) => {
    if (j === 0) return premiere;
    const cellules = lignes.map((l) => l[j] ?? '');
    if (cellules.every(estNombre)) return undefined;
    return cellules.some((v) => v.length > PHRASE) ? 'texte long' : 'texte';
  });
  const classe = (j: number): string | undefined => classes[j];
  return (
    <div className="tableau-enveloppe">
      <table className="profils">
        <thead>
          <tr>
            {entetes.map((e, i) => (
              <th key={i} className={classe(i)}>
                {e}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lignes.map((l, i) => (
            <tr key={i} className={groupes?.has(i) ? 'groupe' : undefined}>
              {l.map((v, j) => (
                <td key={j} className={classe(j)}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
          {total && (
            <tr className="total">
              {total.map((v, j) => (
                <td key={j} className={j === 0 ? premiere : undefined}>
                  <strong>{v}</strong>
                </td>
              ))}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Au-delà de ce nombre de signes, une cellule est une phrase et non plus une désignation. */
const PHRASE = 28;

/** Un nombre, une plage ou une absence (« — »), avec son unité : tout ce qui s'aligne à droite. */
export function estNombre(v: string): boolean {
  return /^[\d\s\u202f\u00a0,.+\-−—/×]*(?:€(?:\/(?:kg|m²|m))?|%|kg|m²|m|mm)?$/.test(v);
}
