import { useMemo } from 'react';
import { gabaritLibre } from '../../core/build/gabarit';
import { surSesFiles } from '../../core/edition3d/bloc';
import { rad2deg } from '../../core/math/tolerance';
import {
  buildingLength,
  footprintArea,
  leftSlopeRad,
  rafterLength,
  ridgeHeight,
  ridgeY,
  rightSlopeRad,
  roofArea,
} from '../../core/model/grid';
import { useEtatModele, useProjetEffectif, useStructuralModel } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import { ChampLongueur, ChampNombre } from '../champs';
import { mm, num } from '../format';
import { usePremiereImagePassee } from '../premiereImage';

/** La trame : ce qui se saisit, et tout ce qui s'en déduit. */
export function TrameFiche(): JSX.Element {
  const project = useProjectStore((s) => s.project);
  const edit = useProjectStore((s) => s.edit);
  const g = project.grid;

  return (
    <div className="fiche">
      <h3>Trame — paramètres</h3>
      <dl className="paires">
        <dt>Travées</dt>
        <dd>
          <ChampNombre
            valeur={g.nBays}
            pas={1}
            min={1}
            onChange={(v) => edit('Nombre de travées', (d) => void (d.grid.nBays = Math.round(v)))}
          />
        </dd>
        <dt>Entraxe des portiques</dt>
        <dd>
          <ChampLongueur valeur={g.baySpacing} pas={500} onChange={(v) => edit('Entraxe', (d) => void (d.grid.baySpacing = v))} />
        </dd>
        <dt>Portée</dt>
        <dd>
          <ChampLongueur valeur={g.span} pas={500} onChange={(v) => edit('Portée', (d) => void (d.grid.span = v))} />
        </dd>
        <dt>Hauteur à l’égout</dt>
        <dd>
          <ChampLongueur valeur={g.eaveHeight} pas={250} onChange={(v) => edit('Hauteur égout', (d) => void (d.grid.eaveHeight = v))} />
        </dd>
        <dt>Pente</dt>
        <dd>
          <ChampNombre
            valeur={g.slope}
            pas={1}
            unite={g.slopeUnit === 'degres' ? '°' : '%'}
            onChange={(v) => edit('Pente', (d) => void (d.grid.slope = v))}
          />
        </dd>
      </dl>
    </div>
  );
}

export function TrameDeduite(): JSX.Element {
  const g = useProjectStore((s) => s.project.grid);
  /*
   * ⚠ Pendant une saisie invalide, ces grandeurs se calculaient sur la valeur
   * fautive : une portée négative donnait une emprise de −600 m², affichée
   * comme un résultat. Tant que la trame est fausse, rien n'en est déduit.
   */
  const trameFausse = useProjectStore((s) => s.issues.some((i) => i.level === 'erreur' && i.path.startsWith('grid.')));
  const v = (texte: () => string): string => (trameFausse ? '—' : texte());
  const degres = (rad: number): string => `${num(rad2deg(rad), 2)} °`;
  // Le modèle attend la première image : la fiche s'affiche sans lui.
  const modelePret = usePremiereImagePassee();
  const mono = g.roofType === 'monopente';
  const inegaux = !mono && g.asymmetric;
  return (
    <div className="fiche">
      <h3>Trame — grandeurs déduites</h3>
      <dl className="paires">
        {modelePret ? <PassageLibre /> : <Passage largeur="…" hauteur="…" />}
        <dt>{mono ? 'Hauteur du côté haut' : 'Hauteur au faîtage'}</dt>
        <dd className="derive">{v(() => `${mm(ridgeHeight(g))} mm`)}</dd>
        {!mono && (
          <>
            <dt>Position du faîtage</dt>
            <dd className="derive">{v(() => `${mm(ridgeY(g))} mm`)}</dd>
          </>
        )}
        <dt>{inegaux ? 'Pente gauche' : 'Pente'}</dt>
        <dd className="derive">{v(() => degres(leftSlopeRad(g)))}</dd>
        {inegaux && (
          <>
            <dt>Pente droite</dt>
            <dd className="derive">{v(() => degres(rightSlopeRad(g)))}</dd>
          </>
        )}
        <dt>{inegaux ? 'Rampant gauche' : 'Rampant'}</dt>
        <dd className="derive">{v(() => `${mm(rafterLength(g, 'gauche'))} mm`)}</dd>
        {inegaux && (
          <>
            <dt>Rampant droit</dt>
            <dd className="derive">{v(() => `${mm(rafterLength(g, 'droite'))} mm`)}</dd>
          </>
        )}
        <dt>Longueur du bâtiment</dt>
        <dd className="derive">{v(() => `${mm(buildingLength(g))} mm`)}</dd>
        <dt>Emprise au sol</dt>
        <dd className="derive">{v(() => `${num(footprintArea(g), 1)} m²`)}</dd>
        <dt>Toiture développée</dt>
        <dd className="derive">{v(() => `${num(roofArea(g), 1)} m²`)}</dd>
      </dl>
      {trameFausse && (
        <p className="note" style={{ margin: '8px 0 0' }}>
          Trame invalide : corrigez les paramètres signalés pour retrouver ces grandeurs.
        </p>
      )}
    </div>
  );
}

/** Ce qui passe sous la charpente, lu sur le modèle construit ; rien tant que la saisie ne se construit pas. */
function PassageLibre(): JSX.Element {
  const model = useStructuralModel();
  const { aJour } = useEtatModele();
  const projet = useProjetEffectif();
  const libre = useMemo(() => gabaritLibre(surSesFiles(projet, model).modele), [projet, model]);
  if (!aJour) return <Passage largeur="—" hauteur="—" />;
  // Poteaux ou toiture effacés à la main : ce côté-là n'arrête plus rien.
  const cote = (v: number): string => (v > 0 ? `${mm(v)} mm` : '—');
  return <Passage largeur={cote(libre.largeur)} hauteur={cote(libre.hauteur)} {...(libre.hauteur > 0 ? { sous: libre.sous } : {})} />;
}

function Passage({ largeur, hauteur, sous }: { largeur: string; hauteur: string; sous?: string }): JSX.Element {
  return (
    <>
      <dt>Largeur libre entre poteaux</dt>
      <dd className="derive">{largeur}</dd>
      <dt>{sous ? `Hauteur libre sous ${sous}` : 'Hauteur libre'}</dt>
      <dd className="derive">{hauteur}</dd>
    </>
  );
}
