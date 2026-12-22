import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { commande } from './commandes/index';
import { IconeCommande } from './icones';
import type { Session } from './session';

/**
 * MENU DU CLIC DROIT — ce que l'on fait le plus souvent de ce qui est choisi, sous
 * la main. Il redonne d'abord la dernière commande, comme en DAO.
 */
const SUR_LA_SELECTION: readonly (readonly string[])[] = [
  ['deplacer', 'copier', 'rotation', 'miroir', 'etirer', 'ajuster'],
  ['semblables', 'isoler', 'masquer', 'zoom'],
  ['rendre', 'effacer'],
];
const DANS_LE_VIDE: readonly (readonly string[])[] = [['barre', 'tole', 'percer'], ['coller', 'tout', 'precedente'], ['afficher', 'zoom', 'annuler', 'retablir']];

/** Ce qui se tape sans passer par la ligne de commande. */
const TOUCHES: Readonly<Record<string, string>> = { effacer: 'Suppr', coller: 'Ctrl V', tout: 'Ctrl A', annuler: 'Ctrl Z' };

export function MenuDeLaVue({ session, x, y, fermer }: { session: Session; x: number; y: number; fermer(): void }): JSX.Element {
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ x, y });
  const choix = session.selection().length > 0;
  const derniere = session.derniereCommande;

  // Le menu tient dans la vue : au bord, il s'ouvre de l'autre côté du pointeur.
  useLayoutEffect(() => {
    const m = menu.current;
    const cadre = m?.offsetParent;
    if (!m || !cadre) return;
    setPlace({ x: Math.max(4, Math.min(x, cadre.clientWidth - m.offsetWidth - 4)), y: Math.max(4, Math.min(y, cadre.clientHeight - m.offsetHeight - 4)) });
    m.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [x, y]);

  useEffect(() => {
    const dehors = (e: PointerEvent): void => {
      if (!(e.target instanceof Node && menu.current?.contains(e.target))) fermer();
    };
    window.addEventListener('pointerdown', dehors, true);
    window.addEventListener('blur', fermer);
    return () => {
      window.removeEventListener('pointerdown', dehors, true);
      window.removeEventListener('blur', fermer);
    };
  }, [fermer]);

  const parcourir = (e: React.KeyboardEvent): void => {
    e.stopPropagation();
    if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      return fermer();
    }
    const l = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const k = l.indexOf(document.activeElement as HTMLElement);
    const vers = { ArrowDown: k + 1, ArrowUp: k - 1 + l.length, Home: 0, End: l.length - 1 }[e.key];
    if (vers === undefined) return;
    e.preventDefault();
    l[vers % l.length]?.focus();
  };

  const ligne = (nom: string, libelle: string, touche: string): JSX.Element => (
    <button
      key={libelle}
      type="button"
      role="menuitem"
      onClick={() => {
        fermer();
        session.lancer(nom);
      }}
    >
      <IconeCommande nom={nom} taille={17} />
      <span>{libelle}</span>
      <kbd>{touche}</kbd>
    </button>
  );

  return (
    <div ref={menu} className="menu3d" role="menu" aria-label="Commandes sur la sélection" style={{ left: place.x, top: place.y }} onKeyDown={parcourir} onContextMenu={(e) => e.preventDefault()}>
      {derniere && <div role="group">{ligne(derniere.nom, `Refaire : ${derniere.libelle}`, 'Entrée')}</div>}
      {(choix ? SUR_LA_SELECTION : DANS_LE_VIDE).map((l) => (
        <div key={l[0]} role="group">
          {l.map((nom) => {
            const c = commande(nom);
            return ligne(nom, c.libelle, TOUCHES[nom] ?? (c.alias[0] as string));
          })}
        </div>
      ))}
    </div>
  );
}
