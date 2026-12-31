import { useEffect, useState } from 'react';

let passee = false;

/**
 * La première image de l'application est-elle à l'écran ?
 *
 * Générer le modèle prend plus de la moitié du premier rendu. Ce qui en dépend
 * sans se voir à l'ouverture attend cette image : l'écran se remplit d'abord, le
 * modèle vient juste après. Une fois passée, elle l'est pour de bon — revenir à
 * un onglet ne la fait pas rejouer.
 */
export function usePremiereImagePassee(): boolean {
  const [vue, setVue] = useState(passee);
  useEffect(() => {
    if (vue) return undefined;
    let suite: ReturnType<typeof setTimeout>;
    // La fonction d'image passe AVANT le dessin ; la minuterie qu'elle pose, après.
    const image = requestAnimationFrame(() => {
      suite = setTimeout(() => {
        passee = true;
        setVue(true);
      });
    });
    return () => {
      cancelAnimationFrame(image);
      clearTimeout(suite);
    };
  }, [vue]);
  return vue;
}
