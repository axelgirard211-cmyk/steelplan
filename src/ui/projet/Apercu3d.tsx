import { useEffect, useMemo, useRef, useState } from 'react';
import { buildEnveloppe } from '../../core/build/enveloppe';
import { useThemeDeScene } from '../useThemeDeScene';
import type { StandardView } from '../../render3d/ensemble';
import { piecesDHabillage, SANS_HABILLAGE } from '../../render3d/habillage';
import { ouvrirScene } from '../../render3d/ouverture';
import type { SteelScene } from '../../render3d/scene';
import { useEtatModele, useProjetEffectif, useStructuralModel } from '../../state/derived';

/**
 * APERÇU 3D À CÔTÉ DE LA SAISIE.
 *
 * ⚠ On tapait une portée, une pente, un entraxe de pannes… puis on changeait
 * d'onglet pour voir ce que cela donnait, et l'on revenait. L'aperçu suit la
 * saisie à chaque frappe : le bâtiment se déforme sous les yeux, et une valeur
 * aberrante se voit avant d'être lue.
 */

const VUES: readonly (readonly [StandardView, string])[] = [
  ['iso', 'Iso'],
  ['face', 'Face'],
  ['cote', 'Côté'],
  ['dessus', 'Dessus'],
];

export function Apercu3d(): JSX.Element {
  const model = useStructuralModel();
  const projet = useProjetEffectif();
  const etat = useEtatModele();
  const [habille, setHabille] = useState(false);
  const conteneur = useRef<HTMLDivElement>(null);
  const scene = useRef<SteelScene | null>(null);

  useEffect(() => {
    if (!conteneur.current) return undefined;
    const s = ouvrirScene(conteneur.current);
    scene.current = s;
    return () => {
      s?.dispose();
      scene.current = null;
    };
  }, []);

  useThemeDeScene(scene);
  const sansPan = useMemo(() => buildEnveloppe(projet).length === 0, [projet]);
  const habillage = useMemo(() => (habille ? piecesDHabillage(projet, model) : SANS_HABILLAGE), [projet, model, habille]);
  useEffect(() => scene.current?.setModel(model, null, habillage), [model, habillage]);

  return (
    <aside className="apercu3d" aria-label="Aperçu 3D">
      <div className="apercu3d-outils">
        {VUES.map(([v, l]) => (
          <button key={v} type="button" className="plat" onClick={() => scene.current?.setView(v)}>
            {l}
          </button>
        ))}
        <button
          type="button"
          className="plat"
          aria-pressed={habille}
          disabled={sansPan}
          onClick={() => setHabille(!habille)}
          title={sansPan ? 'Ce projet n’a ni couverture ni bardage' : 'Montre la couverture et le bardage, dans leur système et leur teinte'}
        >
          Enveloppe
        </button>
        <span className="compte">
          {model.stats.memberCount} barres · {Math.round(model.stats.massKg).toLocaleString('fr-FR')} kg
        </span>
      </div>
      <div ref={conteneur} className="apercu3d-canevas" />
      {!etat.aJour && <p className="note avertissement-apercu">Saisie invalide : l’aperçu montre le dernier état valide.</p>}
    </aside>
  );
}
