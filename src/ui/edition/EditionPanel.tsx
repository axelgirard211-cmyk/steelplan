import { useEffect, useMemo, useRef, useState } from 'react';
import type { Sheet, SheetKind } from '../../core/drawing/sheet';
import { retouchee } from '../../core/drawing/suiviDesRetouches';
import { ajouterEtOuvrir } from '../editeur/ajouter';
import { Editeur } from '../editeur/Editeur';
import type { Cible } from '../editeur/seance';
import { LIBELLES } from '../panels/PlansPanel';
import { useNavigation } from '../../state/navigation';
import { useDossier } from '../useDossier';
import { Edition3d } from './Edition3d';
import '../theme/edition.css';

/**
 * PAGE D'ÉDITION — le modèle en 3D et les plans en 2D, sur toute la page.
 *
 * ⚠ L'éditeur de planches tenait dans un coin de l'onglet Plans, entre la liste
 * des planches et le panneau : la feuille y faisait la moitié de l'écran. Ici,
 * la vue prend toute la place — et toute la fenêtre en plein écran —, et l'on
 * passe du modèle à ses plans sans changer d'onglet.
 */

export function EditionPanel(): JSX.Element {
  const page = useRef<HTMLElement>(null);
  const mode = useNavigation((s) => s.modeEdition);
  const setMode = useNavigation((s) => s.choisirModeEdition);
  const [pleinEcran, setPleinEcran] = useState(false);
  /** Vide tant qu'aucune n'est choisie : ce sera la première de la liasse. */
  const [plancheId, setPlancheId] = useState('');
  const [fondClair, setFondClair] = useState(true);
  /*
   * Une pièce choisie en 3D demande sa planche : on passe en 2D, sur cette
   * planche, cadrée sur ses repères. Choisir une autre planche à la main oublie
   * la pièce.
   */
  const demande = useNavigation((s) => s.demande2d);
  const [cible, setCible] = useState<Cible | null>(null);
  useEffect(() => {
    if (!demande) return;
    setPlancheId(demande.planche);
    setCible(demande);
  }, [demande]);

  useEffect(() => {
    const suivre = (): void => setPleinEcran(document.fullscreenElement === page.current);
    document.addEventListener('fullscreenchange', suivre);
    return () => document.removeEventListener('fullscreenchange', suivre);
  }, []);

  const basculerPleinEcran = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void page.current?.requestFullscreen?.();
  };

  return (
    <section ref={page} className="principal edition">
      <div className="edition-entete">
        {/*
          * Bascule de mode, pas des onglets : role="tab" promettait les flèches,
          * des panneaux reliés et un ordre de tabulation qui n'existaient pas. Deux
          * boutons à état (aria-pressed) disent exactement ce qu'ils font.
          */}
        <div className="segments" role="group" aria-label="Que modifier">
          <button type="button" aria-pressed={mode === '3d'} onClick={() => setMode('3d')}>
            Modèle 3D
          </button>
          <button type="button" aria-pressed={mode === '2d'} onClick={() => setMode('2d')}>
            Plans 2D
          </button>
        </div>
        {mode === '2d' && (
          <>
            <ChoixDeLaPlanche
              id={plancheId}
              choisir={(id) => {
                setPlancheId(id);
                setCible(null);
              }}
            />
            <label className="etiquette">
              <input type="checkbox" checked={fondClair} onChange={(e) => setFondClair(e.target.checked)} /> Fond papier
            </label>
          </>
        )}
        <span className="separateur" />
        <button type="button" className="plat" onClick={basculerPleinEcran} title="Échap pour sortir">
          {pleinEcran ? 'Quitter le plein écran' : 'Plein écran'}
        </button>
      </div>

      <div className="edition-corps">
        {/* La 3D reste montée : en y revenant, on retrouve le point de vue que l'on avait. */}
        <div className="edition-mode dao-poste" hidden={mode !== '3d'}>
          <Edition3d actif={mode === '3d'} />
        </div>
        {mode === '2d' && <PlancheEnCours id={plancheId} fondClair={fondClair} cible={cible} />}
      </div>
    </section>
  );
}

/*
 * ⚠ La liasse n'est tirée que par ces deux-là, qui n'existent qu'en 2D : demandée par la
 * page, elle l'était à chaque retouche du modèle, sans que personne la regarde.
 */
const laPlanche = (dossier: readonly Sheet[], id: string): Sheet | undefined => dossier.find((s) => s.id === id) ?? dossier[0];

function ChoixDeLaPlanche({ id, choisir }: { id: string; choisir: (id: string) => void }): JSX.Element {
  const { dossier, retouches } = useDossier();
  const planche = laPlanche(dossier, id);
  const groupes = useMemo(() => {
    const m = new Map<SheetKind, Sheet[]>();
    for (const s of dossier) m.set(s.kind, [...(m.get(s.kind) ?? []), s]);
    return [...m.entries()];
  }, [dossier]);
  return (
    <>
      {planche && (
        <label className="etiquette">
          Planche
          <select value={planche.id} onChange={(e) => choisir(e.target.value)}>
            {groupes.map(([kind, l]) => (
              <optgroup key={kind} label={LIBELLES[kind]}>
                {l.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.titre}
                    {retouchee(s, retouches.get(s.id)).aRevoir > 0 ? ' ⚠ à revoir' : retouches.has(s.id) && kind !== 'ajoutee' ? ' ✎' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      )}
      <button type="button" className="plat" onClick={() => ajouterEtOuvrir('bureau', planche)} title="Une feuille blanche avec son cartouche, à la fin du dossier">
        Ajouter une planche
      </button>
    </>
  );
}

function PlancheEnCours({ id, fondClair, cible }: { id: string; fondClair: boolean; cible: Cible | null }): JSX.Element {
  const planche = laPlanche(useDossier().dossier, id);
  if (!planche) return <p className="note">Aucune planche dans le dossier.</p>;
  return (
    <div className="edition-mode dao-poste">
      <Editeur sheet={planche} fondClair={fondClair} cible={cible} />
    </div>
  );
}
