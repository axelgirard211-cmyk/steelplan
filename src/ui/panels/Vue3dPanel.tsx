/// <reference types="vite/client" />
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildEnveloppe } from '../../core/build/enveloppe';
import { tauxParPiece } from '../../core/checks/types';
import { blocDeplace, surSesFiles } from '../../core/edition3d/bloc';
import { useChecksReport, useEtatModele, useProjetEffectif, useStructuralModel } from '../../state/derived';
import { maquetteIfc } from '../../export/ifc/index';
import type { ColorMode } from '../../render3d/colorMaps';
import { Legende, LegendeTaux } from './Vue3dLegendes';
import { FicheBarre, FicheJarret, FichePan, FicheTole } from './Vue3dFiches';
import { idDePan } from '../../render3d/affichage';
import { piecesDHabillage, SANS_HABILLAGE } from '../../render3d/habillage';
import { filesDe, portiquesDe } from '../../render3d/files';
import { trouverRaccourci } from '../raccourcis';
import { useThemeDeScene } from '../useThemeDeScene';
import type { Mesure } from '../../render3d/metre';
import type { ClipConfig } from '../../render3d/coupe';
import type { StandardView } from '../../render3d/ensemble';
import { ouvrirScene } from '../../render3d/ouverture';
import type { SteelScene } from '../../render3d/scene';
import { modifierEn3d } from '../edition/modifier';
import { num } from '../format';
import { IconeCoupe, IconeImage, IconeMesure } from '../icones';
import { BandeauCoupe, BandeauFiltre, BandeauMesure } from '../vue3d/Bandeaux';
import { CubeDeVues, PLACE_DU_CUBE, type SurRegard } from '../vue3d/CubeDeVues';
import { Infobulle, resumer, resumerPan, type SurSurvol } from '../vue3d/Infobulle';
import { telecharger } from '../vue3d/telecharger';
import { nomDeFichier } from '../fichier';

/** Largeur de l'image exportée (px) : une page A4 à trois cents points par pouce. */
const LARGEUR_IMAGE = 3200;

const VUES: Readonly<Record<string, StandardView>> = {
  'vue-iso': 'iso',
  'vue-face': 'face',
  'vue-cote': 'cote',
  'vue-dessus': 'dessus',
};

/** Ce qu'on montre de la couverture et du bardage. */
type Enveloppe = 'masquee' | 'transparente' | 'opaque';

/** Vue 3D interactive : orbite, sélection, isolement, coupe dynamique, mesure. */
export function Vue3dPanel(): JSX.Element {
  const model = useStructuralModel();
  const projet = useProjetEffectif();
  const rapport = useChecksReport();
  const etat = useEtatModele();
  const cadre = useRef<HTMLDivElement>(null);
  const conteneur = useRef<HTMLDivElement>(null);
  const scene = useRef<SteelScene | null>(null);
  const surRegard: SurRegard = useRef(null);
  const surSurvol: SurSurvol = useRef(null);

  const [selection, setSelection] = useState<string | null>(null);
  const [colorMode, setColorMode] = useState<ColorMode>('realiste');
  const [enveloppe, setEnveloppe] = useState<Enveloppe>('masquee');
  const [masques, setMasques] = useState<ReadonlySet<string>>(new Set());
  const [isole, setIsole] = useState<{ readonly repere: string; readonly ids: ReadonlySet<string> } | null>(null);
  const [clip, setClip] = useState<ClipConfig | null>(null);
  const [mesure, setMesure] = useState<Mesure | null>(null);
  const [modeMesure, setModeMesure] = useState(false);
  const [parallele, setParallele] = useState(false);
  const [grille, setGrille] = useState(true);
  const [aretes, setAretes] = useState(true);
  const [percagesIfc, setPercagesIfc] = useState(false);
  const [photo, setPhoto] = useState(false);

  // --- Création / destruction de la scène ---
  useEffect(() => {
    if (!conteneur.current) return undefined;
    const s = ouvrirScene(conteneur.current, {
      onSelect: setSelection,
      onMeasure: setMesure,
      onHover: (id, x, y) => surSurvol.current?.(id === null ? null : { id, x, y }),
      onRegard: (axes, sansFuite) => surRegard.current?.(axes, sansFuite),
      coin: PLACE_DU_CUBE,
    });
    scene.current = s;
    // Accès de mise au point, en développement seulement : piloter la caméra
    // depuis la console pour inspecter un nœud. Absent de l'application construite.
    if (import.meta.env.DEV) (window as unknown as { __scene3d?: SteelScene | null }).__scene3d = s;
    return () => {
      s?.dispose();
      scene.current = null;
    };
  }, []);

  const bloc = blocDeplace(projet, model);
  const files = useMemo(() => filesDe(projet.grid, bloc), [projet.grid, bloc]);
  const pans = useMemo(() => {
    const pose = surSesFiles(projet, model);
    return new Map(buildEnveloppe(pose.projet, pose.modele).map((x) => [idDePan(x.id), x]));
  }, [projet, model]);
  const habille = enveloppe !== 'masquee';
  const habillage = useMemo(() => (habille ? piecesDHabillage(projet, model) : SANS_HABILLAGE), [projet, model, habille]);

  // L'état d'affichage — pièces masquées, coupe, sélection — survit au nouveau modèle.
  useEffect(() => scene.current?.setModel(model, files, habillage), [model, files, habillage]);

  // Mode de couleur ou nouveau rapport : on reteint les pièces en place, sans
  // rien reconstruire — chaque modification du projet change aussi le rapport.
  useEffect(() => scene.current?.setColorMode(colorMode, tauxParPiece(rapport)), [colorMode, rapport]);

  useThemeDeScene(scene);

  useEffect(
    () => scene.current?.montrer({ masques, isole: isole?.ids ?? null, transparent: enveloppe === 'transparente' }),
    [masques, isole, enveloppe],
  );
  useEffect(() => scene.current?.setSelected(selection), [selection]);
  useEffect(() => scene.current?.setClip(clip), [clip]);
  useEffect(() => scene.current?.setMeasureMode(modeMesure), [modeMesure]);
  useEffect(() => scene.current?.setParallel(parallele), [parallele]);
  useEffect(() => scene.current?.setGridVisible(grille), [grille]);
  useEffect(() => scene.current?.setEdgesVisible(aretes), [aretes]);

  /**
   * Raccourcis propres à la vue 3D.
   *
   * ⚠ Ils vivent ici et non dans `App` : la scène est détenue par ce composant,
   * et faire remonter une référence impérative jusqu'à l'application entière pour
   * changer de point de vue créerait un couplage sans contrepartie.
   */
  useEffect(() => {
    const agir = (id: string): boolean => {
      const vue = VUES[id];
      if (vue) scene.current?.setView(vue);
      else if (id === 'recadrer') scene.current?.recadrer();
      else if (id === 'vue-parallele') setParallele((v) => !v);
      else if (id === 'mesurer') setModeMesure((v) => !v);
      // Échap referme ce qu'on a ouvert en dernier : l'outil, puis la sélection.
      else if (id === 'fermer' && modeMesure) setModeMesure(false);
      else if (id === 'fermer' && selection) setSelection(null);
      else return false;
      return true;
    };
    const onKey = (e: KeyboardEvent): void => {
      const r = trouverRaccourci(e, e.target);
      if (r && agir(r.id)) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selection, modeMesure]);

  const barres = useMemo(() => new Map(model.members.map((m) => [m.id, m])), [model]);
  const jarrets = useMemo(() => new Map(model.haunches.map((h) => [h.id, h])), [model]);
  const toles = useMemo(() => new Map(model.plates.map((pl) => [pl.id, pl])), [model]);
  const barre = selection ? barres.get(selection) : undefined;
  const jarret = selection ? jarrets.get(selection) : undefined;
  const tole = selection ? toles.get(selection) : undefined;
  const pan = selection && habille ? pans.get(selection) : undefined;
  const repere = (barre ?? jarret ?? tole)?.mark;

  const survolee = useCallback(
    (id: string) => {
      const x = pans.get(id);
      return x ? resumerPan(x, projet.enveloppe) : resumer(model, rapport, id);
    },
    [model, rapport, pans, projet],
  );

  /** Isoler : ne garder en plein que les pièces portant le même repère que la sélection. */
  const isolerRepere = (): void => {
    if (repere === undefined) return;
    const meme = [...model.members, ...model.haunches, ...model.plates].filter((x) => x.mark === repere);
    setIsole({ repere, ids: new Set(meme.map((x) => x.id)) });
  };

  const toutAfficher = (): void => {
    setMasques(new Set());
    setIsole(null);
  };

  /** Image de la vue, à la taille d'une page, à joindre à un devis. */
  const photographier = async (): Promise<void> => {
    if (!scene.current) return;
    setPhoto(true);
    try {
      const toile = await scene.current.image(LARGEUR_IMAGE);
      const png = await new Promise<Blob | null>((r) => toile.toBlob(r, 'image/png'));
      if (png) telecharger(png, nomDeFichier(projet).replace(/\.steelplan$/, '-vue-3d.png'));
    } finally {
      setPhoto(false);
    }
  };

  /** Maquette IFC du modèle AFFICHÉ — celui que montre la vue, tiré du dernier projet valide. */
  const exporterIfc = (): void => {
    const m = maquetteIfc(projet, model, { percages: percagesIfc });
    telecharger(new Blob([m.contenu], { type: 'application/x-step' }), m.nom);
  };

  return (
    <section className="principal vue3d">
      {/*
        * UNE barre, en groupes : l'apparence, les outils, l'export. Les points de vue
        * sont sur le cube, dans la vue ; les réglages d'un outil y apparaissent
        * aussi, et les actions sur la pièce choisie sont sur sa fiche.
        */}
      <div className="barre-outils barre-3d">
        <label className="etiquette">
          Couleurs
          <select value={colorMode} onChange={(e) => setColorMode(e.target.value as ColorMode)}>
            <option value="realiste">réaliste (acier)</option>
            <option value="role">par type d’élément</option>
            <option value="profil">par profil</option>
            <option value="taux">par taux de travail</option>
            <option value="uniforme">uniforme</option>
          </select>
        </label>

        <label
          className="etiquette"
          title={pans.size > 0 ? 'La couverture et le bardage, avec leurs façonnés' : 'Ce projet n’a ni couverture ni bardage'}
        >
          Enveloppe
          <select value={enveloppe} onChange={(e) => setEnveloppe(e.target.value as Enveloppe)} disabled={pans.size === 0}>
            <option value="masquee">masquée</option>
            <option value="transparente">transparente</option>
            <option value="opaque">opaque</option>
          </select>
        </label>

        <div className="groupe-cases">
          <label className="etiquette" title="Grille au sol, et files du bâtiment : 1, 2, 3… et A, B">
            <input type="checkbox" checked={grille} onChange={(e) => setGrille(e.target.checked)} /> Grille et files
          </label>
          <label className="etiquette">
            <input type="checkbox" checked={aretes} onChange={(e) => setAretes(e.target.checked)} /> Arêtes
          </label>
        </div>

        <div className="segment" role="group" aria-label="Outils">
          <button type="button" aria-pressed={modeMesure} onClick={() => setModeMesure(!modeMesure)} title="Mesurer entre deux points (M)">
            <IconeMesure /> Mesurer
          </button>
          <button
            type="button"
            aria-pressed={clip !== null}
            onClick={() => setClip(clip ? null : (scene.current?.coupeDevant('x') ?? null))}
            title="Couper le bâtiment pour voir l’intérieur"
          >
            <IconeCoupe /> Couper
          </button>
        </div>

        <span className="separateur" />
        <div className="groupe-export">
          <button type="button" className="plat" onClick={() => void photographier()} disabled={photo} title="Enregistre la vue en PNG, à la taille d’une page">
            <IconeImage /> {photo ? 'Image en cours…' : 'Image'}
          </button>
          <button
            type="button"
            className="plat"
            onClick={exporterIfc}
            // Le modèle affiché est le dernier VALIDE : exporté d'une saisie fausse,
            // il ne correspondrait pas à ce que l'utilisateur croit avoir saisi.
            disabled={!etat.aJour}
            title={
              etat.aJour
                ? 'Maquette IFC4 de la charpente — barres, tôles, boulons, assemblages et repères — pour la synthèse BIM'
                : "Saisie invalide : l'export ne correspondrait pas à la saisie"
            }
          >
            Exporter en IFC
          </button>
          <label
            className="etiquette"
            title="Évide les barres de leurs perçages. Inutile à la synthèse, et certains lecteurs IFC les soustraient mal : la fabrication a les fichiers DSTV."
          >
            <input type="checkbox" checked={percagesIfc} onChange={(e) => setPercagesIfc(e.target.checked)} /> avec perçages
          </label>
        </div>
      </div>

      <div className="scene-et-fiche">
        <div className="colonne-3d">
          <div ref={cadre} className="cadre-3d">
            <div ref={conteneur} className="canevas3d" />
            <Infobulle surSurvol={surSurvol} resumer={survolee} />
            <CubeDeVues scene={scene} surRegard={surRegard} parallele={parallele} setParallele={setParallele} cadre={cadre} />
            <div className="bandeaux-3d">
              <BandeauFiltre isole={isole} masquees={masques.size} toutAfficher={toutAfficher} />
              {modeMesure && <BandeauMesure scene={scene} mesure={mesure} quitter={() => setModeMesure(false)} />}
              {clip && <BandeauCoupe scene={scene} clip={clip} setClip={setClip} portiques={portiquesDe(files)} />}
            </div>
          </div>
          <p className="statut-3d">
            {model.stats.memberCount} barres · {model.stats.haunchCount} jarrets · {model.stats.plateCount} tôles ·{' '}
            {model.stats.boltCount} boulons · {num(model.stats.weldMetres, 0)} m de cordon · {model.stats.markCount} repères ·{' '}
            {num(model.stats.massKg, 0)} kg · {num(model.stats.paintM2, 0)} m² à peindre · généré en {model.buildMs.toFixed(1)} ms
          </p>
        </div>
        <aside className="fiche-selection">
          {selection && (repere !== undefined || pan) && (
            <div className="actions-selection" role="group" aria-label="Pièce sélectionnée">
              {repere !== undefined && (
                <button type="button" className="plat" onClick={() => void modifierEn3d([selection])} title="Ouvre la pièce dans l’écran d’édition">
                  Modifier
                </button>
              )}
              <button type="button" className="plat" onClick={() => scene.current?.cadrerSur(selection)} title="Amène la pièce au centre de la vue. Un double-clic sur elle fait de même">
                Cadrer
              </button>
              {repere !== undefined && (
                <button type="button" className="plat" onClick={isolerRepere} title="Ne garde en plein que les pièces de ce repère">
                  Isoler
                </button>
              )}
              <button
                type="button"
                className="plat"
                onClick={() => {
                  setMasques(new Set([...masques, selection]));
                  setSelection(null);
                }}
              >
                Masquer
              </button>
            </div>
          )}
          {barre ? (
            <FicheBarre m={barre} />
          ) : jarret ? (
            <FicheJarret h={jarret} />
          ) : tole ? (
            <FicheTole pl={tole} />
          ) : pan ? (
            <FichePan pan={pan} reglages={projet.enveloppe} />
          ) : (
            <div className="fiche">
              <h3>Sélection</h3>
              <p className="note" style={{ margin: 0 }}>
                Cliquez une pièce pour lire ses caractéristiques de débit,{' '}
                <strong>double-cliquez</strong> pour cadrer dessus et voir son assemblage de près.
                Glissez pour tourner autour du point saisi, molette pour zoomer dessous, clic droit pour déplacer.
              </p>
            </div>
          )}
          {colorMode === 'taux' ? <LegendeTaux /> : <Legende />}
        </aside>
      </div>
    </section>
  );
}
