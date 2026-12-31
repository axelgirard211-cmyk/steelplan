import { useEffect, useRef, useState } from 'react';
import { PROJECT_EXTENSION } from '../core/io/serialize';
import type { FileSystemHandleLike } from './fichier';

/**
 * LES FICHIERS QUI ARRIVENT SANS PASSER PAR « OUVRIR » : un projet glissé sur la
 * fenêtre, ou ouvert d'un double-clic dans l'explorateur une fois l'application
 * installée.
 *
 * ⚠ Sans rien pour le recevoir, un fichier lâché sur la page la REMPLAÇAIT : le
 * navigateur quittait l'application pour afficher le contenu du fichier.
 */

export type Source = FileSystemHandleLike | File;

const estProjet = (nom: string): boolean => [PROJECT_EXTENSION, '.json'].some((e) => nom.toLowerCase().endsWith(e));

/**
 * Le projet déposé, ou `null` si c'est autre chose.
 *
 * ⚠ À appeler PENDANT l'évènement : le navigateur vide le dépôt sitôt rendu la main.
 */
export async function sourceDeposee(depot: DataTransfer): Promise<Source | null> {
  const fichier = depot.files[0];
  if (!fichier || !estProjet(fichier.name)) return null;
  const item = depot.items[0] as
    | (DataTransferItem & { getAsFileSystemHandle?: () => Promise<(FileSystemHandleLike & { kind: string }) | null> })
    | undefined;
  // La poignée permet de réenregistrer au même endroit ; elle peut être refusée, le contenu suffit alors.
  const poignee = await item?.getAsFileSystemHandle?.().catch(() => null);
  return poignee?.kind === 'file' ? poignee : fichier;
}

interface FileDeLancement {
  setConsumer(f: (l: { readonly files: readonly FileSystemHandleLike[] }) => void): void;
}

/** Un fichier survole-t-il la page, hors d'un champ qui sait déjà le recevoir (le logo du devis) ? */
function survole(e: DragEvent): boolean {
  const cible = e.target;
  if (cible instanceof HTMLInputElement && cible.type === 'file') return false;
  return e.dataTransfer?.types.includes('Files') ?? false;
}

/**
 * Écoute les deux arrivées. Rend `true` tant qu'un fichier survole la fenêtre.
 *
 * @param ouvrir reçoit la source, ou `null` si le fichier n'est pas un projet.
 */
export function useFichiersEntrants(ouvrir: (source: Promise<Source | null>, origine: 'depot' | 'lancement') => void): boolean {
  const [survol, setSurvol] = useState(false);
  const recevoir = useRef(ouvrir);
  recevoir.current = ouvrir;

  useEffect(() => {
    const surSurvol = (e: DragEvent): void => {
      if (!survole(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
      setSurvol(true);
    };
    // `relatedTarget` vide : le fichier sort de la fenêtre, et non d'un élément vers un autre.
    const surSortie = (e: DragEvent): void => {
      if (!e.relatedTarget) setSurvol(false);
    };
    const surDepot = (e: DragEvent): void => {
      setSurvol(false);
      if (!survole(e)) return;
      e.preventDefault();
      recevoir.current(sourceDeposee(e.dataTransfer!), 'depot');
    };
    window.addEventListener('dragover', surSurvol);
    window.addEventListener('dragleave', surSortie);
    window.addEventListener('drop', surDepot);
    const { launchQueue } = window as unknown as { launchQueue?: FileDeLancement };
    launchQueue?.setConsumer(({ files: [f] }) => {
      if (f) recevoir.current(Promise.resolve(f), 'lancement');
    });
    return () => {
      window.removeEventListener('dragover', surSurvol);
      window.removeEventListener('dragleave', surSortie);
      window.removeEventListener('drop', surDepot);
    };
  }, []);

  return survol;
}
