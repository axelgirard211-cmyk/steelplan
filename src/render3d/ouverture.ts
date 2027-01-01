import { CarteRefusee } from './gpu/moteur';
import { SteelScene, type SceneOptions } from './scene';

/**
 * Ouvre une vue 3D dans `conteneur`, ou y dit pourquoi elle manque.
 *
 * ⚠ Sur un bureau à distance, un vieux poste ou un navigateur dont l'accélération
 * est coupée, la carte graphique est refusée. L'exception emportait tout l'écran :
 * l'aperçu vit dans la page des paramètres, et l'on ne pouvait plus saisir un projet
 * que les calculs, les plans et les exports savent pourtant traiter sans 3D.
 */
export function ouvrirScene(conteneur: HTMLElement, options?: SceneOptions): SteelScene | null {
  try {
    return new SteelScene(conteneur, options);
  } catch (e) {
    if (!(e instanceof CarteRefusee)) throw e;
    const avis = document.createElement('p');
    avis.className = 'sans-3d';
    avis.setAttribute('role', 'status');
    const titre = document.createElement('strong');
    titre.textContent = 'La vue 3D n’est pas disponible sur ce poste.';
    avis.append(
      titre,
      ' Le navigateur n’a pas accès à la carte graphique. La saisie, les calculs, les plans et les exports fonctionnent sans elle. ' +
        'Pour la retrouver, activez l’accélération graphique dans les réglages du navigateur, puis rechargez la page.',
    );
    conteneur.replaceChildren(avis);
    return null;
  }
}
