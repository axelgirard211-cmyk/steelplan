import type { RefObject } from 'react';
import { enMm } from '../../core/math/nombre';
import type { Mesure } from '../../render3d/metre';
import type { ClipConfig } from '../../render3d/coupe';
import type { Portiques } from '../../render3d/files';
import type { SteelScene } from '../../render3d/scene';
import { mm } from '../format';

/**
 * BANDEAUX posés sur la vue : les réglages de la coupe, la dernière mesure, ce qui
 * est masqué.
 *
 * ⚠ Ils se tenaient dans la barre d'outils, qui passait sur deux lignes dès qu'on
 * posait une coupe : la vue sautait sous la main. Posés sur la vue, ils
 * apparaissent sans rien déplacer.
 */

/** `travers` : l'axe en travers duquel sont les portiques, qui n'est plus X dans un bâtiment tourné d'équerre. */
const coupes = (travers: 'x' | 'y') =>
  [
    [travers, 'Transversale', 'Coupe à travers le bâtiment, parallèle aux portiques'],
    [travers === 'x' ? 'y' : 'x', 'Longitudinale', 'Coupe dans la longueur, parallèle aux longs pans'],
    ['z', 'Horizontale', 'Vue en plan, à la hauteur voulue'],
  ] as const;

/** Recul de la coupe devant un portique (mm) : il reste entier, on le voit de face. */
const DEVANT = 300;

export function BandeauCoupe({
  scene,
  clip,
  setClip,
  portiques,
}: {
  scene: RefObject<SteelScene | null>;
  clip: ClipConfig;
  setClip(c: ClipConfig | null): void;
  portiques: Portiques;
}): JSX.Element {
  const { min, max } = scene.current?.extent(clip.axis) ?? { min: 0, max: 1 };
  // La matière gardée est du côté opposé au regard : on recule d'autant.
  const recul = clip.flipped ? -DEVANT : DEVANT;
  const places = clip.axis === portiques.axe ? portiques.places : [];
  const ici = places.find(({ q }) => Math.abs(q + recul - clip.position) < 1);
  const suivant = (sens: 1 | -1): number | undefined =>
    places.map(({ q }) => q).filter((q) => sens * (q + recul - clip.position) > 1).sort((a, b) => sens * (a - b))[0];
  const aller = (sens: 1 | -1): void => {
    const x = suivant(sens);
    if (x !== undefined) setClip({ ...clip, position: x + recul });
  };
  const fleche = (sens: 1 | -1): JSX.Element => (
    <button
      type="button"
      className="plat"
      onClick={() => aller(sens)}
      disabled={suivant(sens) === undefined}
      title={sens > 0 ? 'Portique suivant' : 'Portique précédent'}
      aria-label={sens > 0 ? 'Portique suivant' : 'Portique précédent'}
    >
      {sens > 0 ? '›' : '‹'}
    </button>
  );
  return (
    <div className="bandeau-3d" role="group" aria-label="Coupe">
      <div className="segment">
        {coupes(portiques.axe).map(([axe, nom, titre]) => (
          <button
            key={axe}
            type="button"
            aria-pressed={clip.axis === axe}
            title={titre}
            onClick={() => setClip(scene.current?.coupeDevant(axe) ?? null)}
          >
            {nom}
          </button>
        ))}
      </div>
      <span className="d-un-tenant">
        {places.length > 0 && fleche(-1)}
        <input
          type="range"
          aria-label="Position de la coupe"
          min={min}
          max={max}
          step={10}
          value={clip.position}
          onChange={(e) => setClip({ ...clip, position: Number(e.target.value) })}
        />
        {places.length > 0 && fleche(1)}
      </span>
      <output className="chiffres position-de-coupe">
        {mm(clip.position)} mm{ici ? ` · portique ${ici.nom}` : ''}
      </output>
      <span className="d-un-tenant">
        <button type="button" className="plat" onClick={() => setClip({ ...clip, flipped: !clip.flipped })} title="Garder l’autre côté">
          Inverser
        </button>
        <button type="button" className="fermer" onClick={() => setClip(null)} title="Retirer la coupe" aria-label="Retirer la coupe">
          ×
        </button>
      </span>
    </div>
  );
}

export function BandeauMesure({
  scene,
  mesure,
  quitter,
}: {
  scene: RefObject<SteelScene | null>;
  mesure: Mesure | null;
  quitter(): void;
}): JSX.Element {
  // Sur une élévation, l'écart en profondeur est nul par construction : on ne le dit pas.
  const ecarts = mesure
    ? (['x', 'y', 'z'] as const)
        .filter((c) => !mesure.face?.[c])
        .map((c) => `Δ${c.toUpperCase()} ${enMm(Math.abs(mesure.b.p[c] - mesure.a.p[c]))}`)
    : [];
  return (
    <div className="bandeau-3d" role="group" aria-label="Mesure">
      {mesure ? (
        <>
          <output className="chiffres">
            <strong>{enMm(mesure.distance)} mm</strong>
          </output>
          <span className="chiffres doux">
            {ecarts.join(' · ')}
            {mesure.face && ', dans le plan de la vue'}
          </span>
          <button type="button" className="plat" onClick={() => scene.current?.effacerMesures()}>
            Effacer
          </button>
        </>
      ) : (
        <span className="doux">Cliquez deux points. La mesure s’accroche aux angles, aux centres des trous, aux milieux et aux arêtes.</span>
      )}
      <button type="button" className="fermer" onClick={quitter} title="Quitter la mesure" aria-label="Quitter la mesure">
        ×
      </button>
    </div>
  );
}

/** Ce qui n'est pas montré en plein : repère isolé, pièces masquées. */
export function BandeauFiltre({
  isole,
  masquees,
  toutAfficher,
}: {
  isole: { readonly repere: string; readonly ids: ReadonlySet<string> } | null;
  masquees: number;
  toutAfficher(): void;
}): JSX.Element | null {
  if (!isole && masquees === 0) return null;
  const pieces = (n: number): string => `${n} pièce${n > 1 ? 's' : ''}`;
  return (
    <div className="bandeau-3d" role="status">
      {isole && (
        <span>
          Repère <strong>{isole.repere}</strong> isolé, {pieces(isole.ids.size)}
        </span>
      )}
      {masquees > 0 && (
        <span>
          {pieces(masquees)} masquée{masquees > 1 ? 's' : ''}
        </span>
      )}
      <button type="button" className="plat" onClick={toutAfficher}>
        Tout afficher
      </button>
    </div>
  );
}
