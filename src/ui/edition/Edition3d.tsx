/// <reference types="vite/client" />
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { blocDeplace } from '../../core/edition3d/bloc';
import { filesDe } from '../../render3d/files';
import { ouvrirScene } from '../../render3d/ouverture';
import type { SteelScene } from '../../render3d/scene';
import { useProjetEffectif, useStructuralModel } from '../../state/derived';
import { BarreDOutils } from '../dao/BarreDOutils';
import { LigneDeCommande, type Ligne } from '../dao/LigneDeCommande';
import { MenuDuClicDroit } from '../dao/MenuDuClicDroit';
import { gesteDeVue, Souris } from '../dao/souris';
import { auClavier, useClavier } from '../dao/useClavier';
import { useThemeDeScene } from '../useThemeDeScene';
import { CubeDeVues, PLACE_DU_CUBE, type SurRegard } from '../vue3d/CubeDeVues';
import { Atelier } from './atelier';
import { BarreDEtat, type Etat } from './BarreDEtat';
import { AMORCES, MENU, RANGEES } from './outils';
import { Palette } from './palette/Palette';
import { seance, vueDuProjet } from './seance';
import { useTaux } from './useTaux';
import '../theme/dao.css';
import '../theme/edition3d.css';

/**
 * ÉDITION DU MODÈLE EN 3D, à la manière d'un logiciel de dessin.
 *
 * Une barre d'outils, la vue, la ligne de commande dessous, la palette des propriétés
 * à droite. Toute pièce se modifie à la main, seule ou avec d'autres : les plans, les
 * listes et les calculs suivent.
 *
 * ⚠ Cet écran ne fait que brancher : la `Session` tient ce qui est choisi et la
 * commande en cours, l'`Atelier` traduit la souris, la `SteelScene` dessine.
 */
export function Edition3d({ actif }: { actif: boolean }): JSX.Element {
  const model = useStructuralModel();
  const projet = useProjetEffectif();
  const bloc = blocDeplace(projet, model);
  const files = useMemo(() => filesDe(projet.grid, bloc), [projet.grid, bloc]);
  const { masques, isole, couleurs } = useSyncExternalStore(vueDuProjet.ecouter, vueDuProjet.lire);
  const suivi = useTaux(actif);
  const { taux } = suivi;

  const racine = useRef<HTMLDivElement>(null);
  const conteneur = useRef<HTMLDivElement>(null);
  const scene = useRef<SteelScene | null>(null);
  const atelier = useRef<Atelier | null>(null);
  const souris = useRef<Souris | null>(null);
  const ligne = useRef<Ligne>(null);
  const etat = useRef<Etat>(null);
  const surRegard: SurRegard = useRef(null);
  const [parallele, setParallele] = useState(false);
  const [menu, setMenu] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const fermerLeMenu = useCallback(() => setMenu(null), []);

  useEffect(() => {
    const c = conteneur.current;
    if (!c) return undefined;
    const s = ouvrirScene(c, { onRegard: (axes, sansFuite) => surRegard.current?.(axes, sansFuite), coin: PLACE_DU_CUBE, outil: { geste: gesteDeVue } });
    if (!s) return undefined;
    const a = new Atelier(s, seance, {
      surVisee: (v, sous) => etat.current?.pointer(v, sous),
      surMenu: (x, y) => setMenu({ x, y }),
      // Sur le conteneur : pendant un geste de la vue, elle pose le sien sur son image.
      surCurseur: (forme) => (c.style.cursor = forme),
    });
    scene.current = s;
    atelier.current = a;
    souris.current = new Souris(s.dom, a);
    vueDuProjet.brancher({
      cadrer: (ids) => (ids ? s.cadrerSurPoints(a.bornes(ids)) : s.recadrer()),
      planDeFace: (par) => a.planDeFace(par),
      signaler: (points) => a.signaler(points),
    });
    // Accès de mise au point, en développement seulement.
    if (import.meta.env.DEV) Object.assign(window, { __scene3d: s, __seance: seance });
    return () => {
      // Une commande commencée ici ne se finit pas sur une autre page.
      if (seance.lire().commande) seance.echapper();
      vueDuProjet.brancher(null);
      souris.current?.dispose();
      a.dispose();
      s.dispose();
      scene.current = atelier.current = souris.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setModel(model, files);
    atelier.current?.poser(model, files);
    vueDuProjet.pret();
  }, [model, files]);
  useEffect(() => scene.current?.montrer({ masques, isole }), [masques, isole]);
  useEffect(() => scene.current?.setColorMode(couleurs, (id) => taux[id]?.taux ?? undefined), [couleurs, taux]);
  useEffect(() => scene.current?.setParallel(parallele), [parallele]);
  useThemeDeScene(scene);

  useClavier(seance, actif, { racine, ligne, atelier, lacher: () => souris.current?.abandonner() ?? false });
  const reprendreLeClavier = (): void => {
    if (auClavier()) ligne.current?.champ?.focus({ preventScroll: true });
    // Sous les doigts, le champ de la palette que l'on quitte rend seulement le sien.
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  };

  return (
    <div ref={racine} className="dao">
      <BarreDOutils session={seance} rangees={RANGEES} surLancer={reprendreLeClavier} />
      <div className="cadre-3d dao-vue">
        {/* ⚠ La vue ne prend pas le clavier d'un clic : tout ce qui se tape va à la ligne de commande. */}
        <div
          ref={conteneur}
          className="edition3d-canevas"
          onMouseDown={(e) => {
            e.preventDefault();
            reprendreLeClavier();
          }}
        />
        <CubeDeVues scene={scene} surRegard={surRegard} parallele={parallele} setParallele={setParallele} />
        <div className="bandeaux-3d">
          {(isole || masques.size > 0) && (
            <div className="bandeau-3d">
              <span>{isole ? 'Seules les pièces isolées sont affichées.' : masques.size === 1 ? 'Une pièce est masquée.' : `${masques.size} pièces sont masquées.`}</span>
              <button type="button" className="plat" onClick={() => vueDuProjet.toutAfficher()}>
                Tout afficher
              </button>
            </div>
          )}
        </div>
        {menu && <MenuDuClicDroit session={seance} propose={MENU} x={menu.x} y={menu.y} fermer={fermerLeMenu} />}
      </div>
      <LigneDeCommande ref={ligne} session={seance} amorces={AMORCES} surEcrit={(t) => atelier.current?.ecrire(t)} />
      <BarreDEtat ref={etat} session={seance} suivi={suivi} />
      <Palette session={seance} m={model} suivi={suivi} />
    </div>
  );
}
