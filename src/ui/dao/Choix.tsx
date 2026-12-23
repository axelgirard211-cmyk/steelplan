import { useEffect, useState } from 'react';
import { enNombre, type Groupe } from './valeurs';

/** La partie de la sélection que l'on regarde ; `null` : toute la sélection. */
export function usePartie(groupes: readonly Groupe[]): readonly [Groupe | null, (nom: string) => void] {
  const [partie, setPartie] = useState('');
  // Une autre sélection : la partie que l'on regardait n'y est peut-être plus.
  useEffect(() => {
    if (partie !== '' && !groupes.some((g) => g.nom === partie)) setPartie('');
  }, [groupes, partie]);
  return [(groupes.length > 1 && groupes.find((g) => g.nom === partie)) || null, setPartie];
}

/**
 * CE QUI EST CHOISI, en tête de la palette : son nom, ou ses sortes, que l'on regarde
 * une à une.
 */
export function Choix({
  groupes,
  partie,
  regarder,
  precision = '',
  quoi,
  garder,
}: {
  groupes: readonly Groupe[];
  partie: Groupe | null;
  regarder(nom: string): void;
  /** Le repère d'une pièce seule, après son nom. */
  precision?: string;
  /** « ces pièces », « ces objets ». */
  quoi: string;
  garder(ids: readonly string[]): void;
}): JSX.Element {
  const [seul] = groupes;
  const tous = groupes.reduce((s, g) => s + g.ids.length, 0);
  if (groupes.length <= 1) return <h3>{seul ? `${enNombre(seul.nom, tous)}${precision && ` ${precision}`}` : ''}</h3>;
  return (
    <>
      <label>
        <span className="visually-hidden">Partie de la sélection</span>
        <select value={partie?.nom ?? ''} onChange={(e) => regarder(e.target.value)}>
          <option value="">Toute la sélection ({tous})</option>
          {groupes.map((g) => (
            <option key={g.nom} value={g.nom}>
              {enNombre(g.nom, g.ids.length)}
            </option>
          ))}
        </select>
      </label>
      {partie && (
        <button type="button" className="dao-mot" onClick={() => garder(partie.ids)}>
          Ne garder que {quoi}
        </button>
      )}
    </>
  );
}
