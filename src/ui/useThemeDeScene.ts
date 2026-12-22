import { useEffect, type RefObject } from 'react';
import type { Theme } from '../render3d/gpu/moteur';
import './theme/vue3d.css';

/**
 * Le décor d'une scène 3D — fond, sol, grille — suit le THÈME, choisi ou hérité
 * du système.
 *
 * ⚠ Une seule implémentation pour les trois scènes (vue du modèle, aperçu de la
 * saisie, édition), et les couleurs viennent des jetons CSS : le thème ne se
 * définit qu'à un endroit.
 *
 * À appeler APRÈS l'effet qui crée la scène : les effets passent dans l'ordre.
 */
export function useThemeDeScene(scene: RefObject<{ habiller(theme: Theme): void } | null>): void {
  useEffect(() => {
    const appliquer = (): void => {
      const st = getComputedStyle(document.documentElement);
      const jeton = (nom: string): string => st.getPropertyValue(nom).trim();
      scene.current?.habiller({
        fondHaut: jeton('--fond-panneau'),
        fondBas: jeton('--fond-alt'),
        grilleMajeure: jeton('--grille-majeure'),
        grilleMineure: jeton('--grille-mineure'),
        texte: jeton('--texte-doux'),
        sombre: st.colorScheme.includes('dark'),
      });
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
