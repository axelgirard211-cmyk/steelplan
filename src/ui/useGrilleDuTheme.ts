import { useEffect, type RefObject } from 'react';

/**
 * La grille du sol d'une scène 3D suit le THÈME, choisi ou hérité du système.
 *
 * ⚠ Une seule implémentation pour les trois scènes (vue du modèle, aperçu de
 * la saisie, édition). Seule la vue du modèle relisait les jetons : l'aperçu et
 * l'édition gardaient la grille sombre de la scène, un maillage noir plus
 * visible que la charpente sur le fond clair.
 *
 * À appeler APRÈS l'effet qui crée la scène : les effets passent dans l'ordre.
 */
export function useGrilleDuTheme(scene: RefObject<{ teinterGrille(majeure: string, mineure: string): void } | null>): void {
  useEffect(() => {
    const appliquer = (): void => {
      const st = getComputedStyle(document.documentElement);
      const maj = st.getPropertyValue('--grille-majeure').trim();
      const min = st.getPropertyValue('--grille-mineure').trim();
      if (maj && min) scene.current?.teinterGrille(maj, min);
    };
    appliquer();
    const mo = new MutationObserver(appliquer);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', appliquer);
    return () => {
      mo.disconnect();
      mq.removeEventListener('change', appliquer);
    };
  }, [scene]);
}
