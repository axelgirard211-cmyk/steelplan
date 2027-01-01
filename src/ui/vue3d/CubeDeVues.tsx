import { useEffect, useRef, useState, type MutableRefObject, type PointerEvent, type RefObject } from 'react';
import type { Axes } from '../../render3d/regard';
import type { Direction } from '../../render3d/ensemble';
import type { SteelScene } from '../../render3d/scene';
import { IconePleinEcran, IconeRecadrer, IconeSansPerspective } from '../icones';
import { directionDe, FACES, nommer, orientationDuCube, poseDeFace } from './cube';

/**
 * CUBE DE VUES — où l'on est, et comment aller ailleurs.
 *
 * Il tourne avec le bâtiment. Un clic sur une face, une arête ou un coin amène la
 * vue en face ; le glisser fait tourner le bâtiment entier.
 *
 * ⚠ La scène change d'orientation à chaque image pendant un geste : le cube s'écrit
 * directement dans son style, sans repasser par React.
 */

/** Demi-côté du cube (px). */
const DEMI = 35;
const RANGS = [1, 0, -1] as const;
/** Un tour de cube vaut un tour de bâtiment : sa course est plus courte que celle de la vue. */
const COURSE = 3;

/** Coin de la vue que prennent le cube et ses boutons (px). */
export const PLACE_DU_CUBE = { l: 136, h: 166 } as const;

/** Rappel de la scène vers le cube : l'œil a bougé. */
export type SurRegard = MutableRefObject<((axes: Axes, parallele: boolean) => void) | null>;

export function CubeDeVues({
  scene,
  surRegard,
  parallele,
  setParallele,
  cadre,
}: {
  scene: RefObject<SteelScene | null>;
  surRegard: SurRegard;
  parallele: boolean;
  setParallele(oui: boolean): void;
  /** Ce que montre le plein écran : la vue et ce qui est posé dessus. Sans lui, pas de plein écran. */
  cadre?: RefObject<HTMLElement | null>;
}): JSX.Element {
  const cube = useRef<HTMLDivElement>(null);
  const [survolee, setSurvolee] = useState<string | null>(null);
  const geste = useRef<{ x: number; y: number; glisse: boolean } | null>(null);

  useEffect(() => {
    surRegard.current = (axes, sansFuite) => {
      if (!cube.current) return;
      cube.current.style.transform = orientationDuCube(axes);
      cube.current.parentElement?.classList.toggle('fuyant', !sansFuite);
    };
    return () => {
      surRegard.current = null;
    };
  }, [surRegard]);

  const glisser = (e: PointerEvent<HTMLDivElement>): void => {
    const g = geste.current;
    if (!g) return;
    const [dx, dy] = [e.clientX - g.x, e.clientY - g.y];
    if (!g.glisse && Math.hypot(dx, dy) < 4) return;
    if (!g.glisse) {
      // Capturé seulement au premier vrai mouvement : un clic reste un clic de zone.
      e.currentTarget.setPointerCapture(e.pointerId);
      setSurvolee(null);
    }
    scene.current?.tourner(dx * COURSE, dy * COURSE);
    geste.current = { x: e.clientX, y: e.clientY, glisse: true };
  };

  const zone = (d: Direction, nom: string | null): JSX.Element => {
    const cle = d.join();
    return (
      <button
        key={cle}
        type="button"
        tabIndex={-1}
        className={survolee === cle ? 'actif' : undefined}
        title={nom ?? nommer(d)}
        aria-label={nom ?? nommer(d)}
        onClick={() => scene.current?.vuDepuis(d)}
        onPointerEnter={() => setSurvolee(cle)}
        onPointerLeave={() => setSurvolee(null)}
      />
    );
  };

  return (
    <div className="orientation-3d">
      <div
        className="cube-3d"
        role="group"
        aria-label="Orientation de la vue"
        onPointerDown={(e) => {
          if (e.button === 0) geste.current = { x: e.clientX, y: e.clientY, glisse: false };
        }}
        onPointerMove={glisser}
        onPointerUp={() => (geste.current = null)}
        onPointerCancel={() => (geste.current = null)}
      >
        <div ref={cube} className="cube-3d-corps">
          {FACES.map((f) => (
            <div key={f.nom} className="cube-3d-face" style={{ transform: poseDeFace(f, DEMI) }}>
              {RANGS.flatMap((j) => ([-1, 0, 1] as const).map((i) => zone(directionDe(f, i, j), i === 0 && j === 0 ? f.titre : null)))}
              <span aria-hidden="true">{f.nom}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="boutons-3d">
        <button type="button" onClick={() => scene.current?.recadrer()} title="Recadrer sur tout le bâtiment (R)" aria-label="Recadrer sur tout le bâtiment">
          <IconeRecadrer />
        </button>
        <button
          type="button"
          aria-pressed={parallele}
          onClick={() => setParallele(!parallele)}
          title="Vue sans perspective : les longueurs se comparent à l’œil (P)"
          aria-label="Vue sans perspective"
        >
          <IconeSansPerspective />
        </button>
        {cadre && document.fullscreenEnabled && (
          <button
            type="button"
            onClick={() => void (document.fullscreenElement ? document.exitFullscreen() : cadre.current?.requestFullscreen())}
            title="Plein écran"
            aria-label="Plein écran"
          >
            <IconePleinEcran />
          </button>
        )}
      </div>
    </div>
  );
}
