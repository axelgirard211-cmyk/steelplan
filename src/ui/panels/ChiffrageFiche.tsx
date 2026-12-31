import { useState } from 'react';
import { lireGrilleEntreprise, memoriserGrilleEntreprise } from '../../core/io/grilleEntreprise';
import { systemeEnveloppe, type SystemeEnveloppeId } from '../../core/model/enveloppe';
import { GRILLE_PAR_DEFAUT, type GrillePrix, type TableDePrix } from '../../core/model/prix';
import { useProjectStore } from '../../state/store';
import { ChampNombre } from '../champs';

/**
 * CHIFFRAGE — la grille de prix du projet.
 *
 * Elle s'enregistre avec le projet ; « Mémoriser comme grille de l'entreprise »
 * en fait la grille que reprendra chaque nouveau projet sur ce poste. Le total
 * se recalcule à chaque saisie, dans l'onglet Nomenclatures.
 */

type Numerique = Exclude<keyof GrillePrix, TableDePrix>;

interface Champ {
  readonly cle: Numerique;
  readonly libelle: string;
  readonly unite: string;
  readonly pas: number;
}

const ATELIER: readonly Champ[] = [
  { cle: 'froid', libelle: 'Profils à froid, percés et galvanisés', unite: '€/kg', pas: 0.05 },
  { cle: 'boulon', libelle: 'Boulon posé', unite: '€', pas: 0.1 },
  { cle: 'heureAtelier', libelle: 'Heure d’atelier', unite: '€/h', pas: 1 },
  { cle: 'heureParPiece', libelle: 'Temps par pièce', unite: 'h', pas: 0.05 },
  { cle: 'cadenceSoudure', libelle: 'Cadence de soudure', unite: 'm/h', pas: 0.5 },
  { cle: 'peinture', libelle: 'Peinture', unite: '€/m²', pas: 0.5 },
  { cle: 'galvanisation', libelle: 'Galvanisation', unite: '€/m²', pas: 0.5 },
  { cle: 'transport', libelle: 'Transport', unite: '€/t', pas: 5 },
  { cle: 'montage', libelle: 'Montage et levage', unite: '€/t', pas: 10 },
];
const ENVELOPPE: readonly Champ[] = [
  { cle: 'faconnes', libelle: 'Façonnés posés', unite: '€/m', pas: 1 },
  { cle: 'gouttiere', libelle: 'Gouttière posée', unite: '€/m', pas: 1 },
];
const FERMETURES: readonly Champ[] = [
  { cle: 'portail', libelle: 'Portail posé', unite: '€/m²', pas: 10 },
  { cle: 'porte', libelle: 'Porte posée', unite: '€/u', pas: 10 },
  { cle: 'chassis', libelle: 'Châssis posé', unite: '€/m²', pas: 10 },
];
const VENTE: readonly Champ[] = [
  { cle: 'fraisGeneraux', libelle: 'Frais généraux', unite: '%', pas: 1 },
  { cle: 'aleas', libelle: 'Aléas', unite: '%', pas: 1 },
  { cle: 'marge', libelle: 'Marge', unite: '%', pas: 1 },
];

export function ChiffrageFiche(): JSX.Element {
  const prix = useProjectStore((s) => s.project.prix);
  const enveloppe = useProjectStore((s) => s.project.enveloppe);
  const ouvertures = useProjectStore((s) => s.project.ouvertures);
  const edit = useProjectStore((s) => s.edit);
  const [message, setMessage] = useState<string | null>(null);
  const [entreprise, setEntreprise] = useState(() => lireGrilleEntreprise());

  const remplacer = (libelle: string, g: GrillePrix): void =>
    edit(libelle, (d) => {
      d.prix = g;
    });
  const dire = (t: string): void => {
    setMessage(t);
    setTimeout(() => setMessage(null), 3500);
  };
  const champ = (c: Champ): JSX.Element => (
    <Ligne key={c.cle} libelle={c.libelle}>
      <ChampNombre
        valeur={prix[c.cle]}
        pas={c.pas}
        min={0}
        {...(c.unite === '%' ? { max: 100 } : {})}
        unite={c.unite}
        onChange={(v) => edit(`Grille de prix — ${c.libelle.toLowerCase()}`, (d) => void (d.prix[c.cle] = v))}
      />
    </Ligne>
  );

  // Seuls les systèmes retenus se chiffrent : dix lignes de prix inutilisées n'aident personne.
  const systemes = [
    ...new Set([
      ...(enveloppe.couverture.enabled ? [enveloppe.couverture.systeme] : []),
      ...(enveloppe.bardage.enabled ? [enveloppe.bardage.systeme] : []),
    ]),
  ];
  const poses = new Set(ouvertures.enabled ? ouvertures.items.map((o) => o.type) : []);

  return (
    <div className="fiche">
      <h3>Chiffrage</h3>
      <dl className="paires">
        {Object.keys(GRILLE_PAR_DEFAUT.acier).map((nuance) => (
          <Ligne key={nuance} libelle={`Acier ${nuance}`}>
            <ChampNombre
              valeur={prix.acier[nuance] ?? 0}
              pas={0.05}
              min={0}
              unite="€/kg"
              onChange={(v) => edit(`Prix de l’acier ${nuance}`, (d) => void (d.prix.acier = { ...d.prix.acier, [nuance]: v }))}
            />
          </Ligne>
        ))}
        {ATELIER.map(champ)}
        {systemes.map((id) => (
          <PrixDuSysteme key={id} id={id} />
        ))}
        {systemes.length > 0 && ENVELOPPE.map(champ)}
        {FERMETURES.filter((c) => poses.has(c.cle as 'portail' | 'porte' | 'chassis')).map(champ)}
        {VENTE.map(champ)}
      </dl>
      <div className="barre-outils">
        <button
          type="button"
          className="plat"
          onClick={() => {
            if (memoriserGrilleEntreprise(prix)) {
              setEntreprise(prix);
              dire('Grille mémorisée : les nouveaux projets la reprendront.');
            } else dire('Mémorisation impossible : le stockage de ce navigateur est indisponible.');
          }}
          title="Les nouveaux projets créés sur ce poste reprendront cette grille."
        >
          Mémoriser comme grille de l’entreprise
        </button>
        <button
          type="button"
          className="plat"
          disabled={!entreprise}
          onClick={() => entreprise && remplacer('Grille de l’entreprise', entreprise)}
        >
          Reprendre la grille de l’entreprise
        </button>
        <button type="button" className="plat" onClick={() => remplacer('Prix par défaut', GRILLE_PAR_DEFAUT)}>
          Prix par défaut
        </button>
      </div>
      <p className="note">
        {message ?? 'Un poste laissé à zéro reste hors du total, et le chiffrage le nomme parmi les postes non chiffrés.'}
      </p>
    </div>
  );
}

/** Fourniture et pose d'un système de couverture ou de bardage. */
function PrixDuSysteme({ id }: { id: SystemeEnveloppeId }): JSX.Element {
  const prix = useProjectStore((s) => s.project.prix);
  const edit = useProjectStore((s) => s.edit);
  const nom = systemeEnveloppe(id).court;
  const saisie = (table: 'enveloppe' | 'poseEnveloppe', quoi: string): JSX.Element => (
    <Ligne libelle={`${nom}, ${quoi}`}>
      <ChampNombre
        valeur={prix[table][id]}
        pas={0.5}
        min={0}
        unite="€/m²"
        onChange={(v) => edit(`${nom} — ${quoi}`, (d) => void (d.prix[table] = { ...d.prix[table], [id]: v }))}
      />
    </Ligne>
  );
  return (
    <>
      {saisie('enveloppe', 'fourniture')}
      {saisie('poseEnveloppe', 'pose')}
    </>
  );
}

function Ligne({ libelle, children }: { libelle: string; children: JSX.Element }): JSX.Element {
  return (
    <>
      <dt>{libelle}</dt>
      <dd>{children}</dd>
    </>
  );
}
