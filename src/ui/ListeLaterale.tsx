import { useEffect, useRef } from 'react';

/**
 * LISTE LATÉRALE — les rubriques d'un écran, dont une seule est ouverte.
 *
 * En colonne sur un écran large ; en ligne au-dessus du contenu sur une tablette
 * ou un téléphone, où elle défile (voir `theme/etroit.css`). La rubrique ouverte
 * est ramenée à l'écran : « Chiffrage », ouvert depuis le devis, y restait sinon
 * hors de vue.
 */
export function ListeLaterale<T extends string>({
  rubriques,
  choisie,
  choisir,
}: {
  rubriques: readonly { readonly id: T; readonly libelle: string; readonly compte?: number }[];
  /** `null` : aucune, par exemple pendant une recherche qui les traverse toutes. */
  choisie: T | null;
  choisir: (id: T) => void;
}): JSX.Element {
  const liste = useRef<HTMLUListElement>(null);
  useEffect(() => {
    liste.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [choisie]);
  return (
    <nav className="laterale">
      <ul ref={liste} className="familles">
        {rubriques.map((r) => (
          <li key={r.id}>
            <button type="button" aria-current={r.id === choisie} onClick={() => choisir(r.id)}>
              <span>{r.libelle}</span>
              {r.compte ? <span className="compte">{r.compte}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
