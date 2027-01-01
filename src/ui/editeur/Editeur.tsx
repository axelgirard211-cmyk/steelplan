/// <reference types="vite/client" />
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Sheet } from '../../core/drawing/sheet';
import { sheetToSvg } from '../../render2d/svgString';
import { TableADessin } from '../../render2d/table';
import { useProjectStore } from '../../state/store';
import { BarreDOutils } from '../dao/BarreDOutils';
import { LigneDeCommande, type Ligne } from '../dao/LigneDeCommande';
import { MenuDuClicDroit } from '../dao/MenuDuClicDroit';
import { gesteDeVue, Souris } from '../dao/souris';
import { auClavier, useClavier } from '../dao/useClavier';
import { Atelier } from './atelier';
import { BarreDEtat, type Etat } from './BarreDEtat';
import { AMORCES, MENU, RANGEES } from './outils';
import { Palette } from './palette/Palette';
import { montrerLaCible, ouvrir, regard, seance, type Cible } from './seance';
import '../theme/dao.css';
import '../theme/editeur.css';

/** La feuille à l'écran : l'encre et le papier. */
const CLAIRE = { papier: '#ffffff' } as const;
const SOMBRE = { encre: '#e6e9ef', papier: '#1b1f26' } as const;

/**
 * ÉDITION D'UNE PLANCHE, à la manière d'un logiciel de dessin — le même poste que pour le
 * modèle en 3D : les outils, la feuille, la ligne de commande, la palette.
 *
 * Le plan généré est dessous, tel que l'imprimera le dossier. Tout ce que la main y fait
 * est rangé dans les retouches de la planche, qui survivent à sa régénération.
 *
 * ⚠ Cet écran ne fait que brancher : la `Session` tient ce qui est choisi et la commande
 * en cours, l'`Atelier` traduit la souris, la `TableADessin` montre la feuille.
 */
export function Editeur({ sheet, fondClair, cible, onQuitter }: { sheet: Sheet; fondClair: boolean; /** Une pièce venue de la 3D, ou des retouches à revoir : la vue s'ouvre dessus. */ cible?: Cible | null; onQuitter?: () => void }): JSX.Element {
  const { masques } = useSyncExternalStore(seance.ecouter, seance.lire);
  const retouches = useProjectStore((s) => s.project.retouches);

  const racine = useRef<HTMLDivElement>(null);
  const conteneur = useRef<HTMLDivElement>(null);
  const table = useRef<TableADessin | null>(null);
  const atelier = useRef<Atelier | null>(null);
  const souris = useRef<Souris | null>(null);
  const ligne = useRef<Ligne>(null);
  const etat = useRef<Etat>(null);
  const [menu, setMenu] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const fermerLeMenu = useCallback(() => setMenu(null), []);

  useLayoutEffect(() => {
    const c = conteneur.current;
    if (!c) return undefined;
    const t = new TableADessin(c, regard, gesteDeVue);
    const a = new Atelier(t, seance, {
      surVisee: (v) => etat.current?.pointer(v),
      surMenu: (x, y) => setMenu({ x, y }),
      surCurseur: (forme) => (c.style.cursor = forme),
    });
    t.dessin = () => a.dessin;
    table.current = t;
    atelier.current = a;
    souris.current = new Souris(c, a);
    // Accès de mise au point, en développement seulement.
    if (import.meta.env.DEV) Object.assign(window, { __planche: { table: t, atelier: a, seance, regard } });
    return () => {
      // Une commande commencée ici ne se finit pas sur une autre page.
      if (seance.lire().commande) seance.echapper();
      souris.current?.dispose();
      a.dispose();
      t.dispose();
      table.current = atelier.current = souris.current = null;
    };
  }, []);

  useLayoutEffect(() => ouvrir(sheet), [sheet]);
  useLayoutEffect(() => {
    const style = fondClair ? CLAIRE : SOMBRE;
    table.current?.montrer(sheetToSvg(seance.planche().affichee, style), style.papier);
    atelier.current?.suivreLaSession();
  }, [sheet, retouches, masques, fondClair]);
  useEffect(() => {
    if (cible) montrerLaCible(cible);
  }, [cible]);

  useClavier(seance, true, { racine, ligne, atelier, lacher: () => souris.current?.abandonner() ?? false });
  const reprendreLeClavier = (): void => {
    if (auClavier()) ligne.current?.champ?.focus({ preventScroll: true });
    // Sous les doigts, le champ de la palette que l'on quitte rend seulement le sien.
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };

  return (
    <div ref={racine} className="dao">
      <BarreDOutils
        session={seance}
        rangees={RANGEES}
        surLancer={reprendreLeClavier}
        fin={
          onQuitter && (
            <button type="button" className="primaire dao-fin" onClick={onQuitter}>
              Terminer l’édition
            </button>
          )
        }
      />
      <div className="table-vue dao-vue">
        {/* ⚠ La feuille ne prend pas le clavier d'un clic : tout ce qui se tape va à la ligne de commande. */}
        <div
          ref={conteneur}
          className="table"
          onMouseDown={(e) => {
            e.preventDefault();
            reprendreLeClavier();
          }}
        />
        {menu && <MenuDuClicDroit session={seance} propose={MENU} x={menu.x} y={menu.y} fermer={fermerLeMenu} />}
      </div>
      <LigneDeCommande ref={ligne} session={seance} amorces={AMORCES} surEcrit={(t) => atelier.current?.ecrire(t)} />
      <BarreDEtat ref={etat} session={seance} />
      <Palette session={seance} />
    </div>
  );
}
