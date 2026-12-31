import type { Devis, LotDuDevis } from '../../core/devis/devis';
import { argent } from '../../core/devis/ecriture';
import type { DevisParams, Lot, RegimeTva, StatutLot } from '../../core/model/devis';
import { useProjectStore } from '../../state/store';
import { Bascule, ChampChoix, ChampNombre, ChampTexte, ChampTexteLong } from '../champs';

const STATUTS: readonly (readonly [StatutLot, string])[] = [
  ['compris', 'compris'],
  ['option', 'en option'],
  ['exclu', 'non compris'],
];
const REGIMES: readonly (readonly [RegimeTva, string])[] = [
  ['normal', 'facturée au client'],
  ['autoliquidation', 'due par le client (sous-traitance)'],
  ['franchise', 'non applicable (franchise en base)'],
];

/** Modifie un champ du devis ; chaque saisie est une étape d'annulation. */
function useEditionDevis(): <K extends keyof DevisParams>(cle: K, libelle: string, v: DevisParams[K]) => void {
  const edit = useProjectStore((s) => s.edit);
  return (cle, libelle, v) =>
    edit(`Devis : ${libelle}`, (d) => {
      (d.devis as Record<string, unknown>)[cle] = v;
    });
}

/** À qui, quand, pour quoi. */
export function DestinataireFiche({ devis }: { devis: Devis }): JSX.Element {
  const d = useProjectStore((s) => s.project.devis);
  const meta = useProjectStore((s) => s.project.meta);
  const edit = useProjectStore((s) => s.edit);
  const changer = useEditionDevis();
  return (
    <div className="fiche" id="devis-devis">
      <h3>Devis</h3>
      <dl className="paires">
        <dt>Numéro</dt>
        <dd>
          <ChampTexte valeur={d.numero} placeholder="D-2026-001" onChange={(v) => changer('numero', 'numéro', v)} />
        </dd>
        <dt>Date</dt>
        <dd>
          <input type="date" aria-label="Date" value={devis.date} onChange={(e) => changer('date', 'date', e.target.value)} />
        </dd>
        <dt>Validité</dt>
        <dd>
          <ChampNombre valeur={d.validite} min={1} pas={15} unite="jours" onChange={(v) => changer('validite', 'validité', Math.max(1, Math.round(v)))} />
        </dd>
        <dt>Client</dt>
        <dd>
          <ChampTexte valeur={meta.client} onChange={(v) => edit('Client', (x) => void (x.meta.client = v))} />
        </dd>
        <dt>Adresse du client</dt>
        <dd>
          <ChampTexteLong valeur={d.adresseClient} lignes={2} onChange={(v) => changer('adresseClient', 'adresse du client', v)} />
        </dd>
        <dt>Chantier</dt>
        <dd>
          <ChampTexte valeur={meta.chantier} onChange={(v) => edit('Chantier', (x) => void (x.meta.chantier = v))} />
        </dd>
        <dt>Adresse du chantier</dt>
        <dd>
          <ChampTexteLong valeur={d.adresseChantier} lignes={2} placeholder="celle du client" onChange={(v) => changer('adresseChantier', 'adresse du chantier', v)} />
        </dd>
        <dt>Objet</dt>
        <dd>
          <ChampTexteLong valeur={d.objet} lignes={2} placeholder={devis.objet} onChange={(v) => changer('objet', 'objet', v)} />
        </dd>
        <dt>Délai</dt>
        <dd>
          <ChampTexteLong valeur={d.delai} lignes={2} placeholder="à convenir à la commande" onChange={(v) => changer('delai', 'délai', v)} />
        </dd>
      </dl>
    </div>
  );
}

/** Le sort de chaque lot : dans le prix, à part, ou à la charge d'un autre. */
export function LotsFiche({ lots }: { lots: readonly LotDuDevis[] }): JSX.Element {
  const statuts = useProjectStore((s) => s.project.devis.lots);
  const changer = useEditionDevis();
  const statut = (lot: Lot, titre: string, v: StatutLot): void => changer('lots', titre.toLowerCase(), { ...statuts, [lot]: v });
  return (
    <div className="fiche">
      <h3>Lots</h3>
      <dl className="paires">
        {lots.map((l) => (
          <div key={l.lot} style={{ display: 'contents' }}>
            <dt>
              {l.titre}
              <span className="montant-lot">{argent(l.montant)}</span>
            </dt>
            <dd>
              <ChampChoix<StatutLot> valeur={statuts[l.lot]} options={STATUTS} onChange={(v) => statut(l.lot, l.titre, v)} />
            </dd>
          </div>
        ))}
      </dl>
      <p className="note">
        Prix de vente tirés du chiffrage. Un poste sans prix, comme un transport resté à zéro, s’écrit de lui-même dans
        « Non compris ».
      </p>
    </div>
  );
}

export function ReglementFiche(): JSX.Element {
  const d = useProjectStore((s) => s.project.devis);
  const changer = useEditionDevis();
  const pourcent = (v: number): number => Math.min(100, Math.max(0, v));
  return (
    <div className="fiche">
      <h3>Prix et règlement</h3>
      <dl className="paires">
        <dt>Quantités et prix unitaires</dt>
        <dd>
          <Bascule valeur={d.prixUnitaires} onChange={(v) => changer('prixUnitaires', 'prix unitaires', v)} />
        </dd>
        <dt>Remise</dt>
        <dd>
          <ChampNombre valeur={d.remise} min={0} max={100} pas={0.5} unite="%" onChange={(v) => changer('remise', 'remise', pourcent(v))} />
        </dd>
        <dt>TVA</dt>
        <dd>
          <ChampChoix<RegimeTva> valeur={d.regimeTva} options={REGIMES} onChange={(v) => changer('regimeTva', 'régime de TVA', v)} />
        </dd>
        {d.regimeTva === 'normal' && (
          <>
            <dt>Taux de TVA</dt>
            <dd>
              <ChampNombre valeur={d.tva} min={0} max={100} pas={0.5} unite="%" onChange={(v) => changer('tva', 'taux de TVA', pourcent(v))} />
            </dd>
          </>
        )}
        <dt>Acompte à la commande</dt>
        <dd>
          <ChampNombre valeur={d.acompte} min={0} max={100} pas={5} unite="%" onChange={(v) => changer('acompte', 'acompte', pourcent(v))} />
        </dd>
        <dt>Solde</dt>
        <dd>
          <ChampTexteLong valeur={d.reglement} lignes={3} onChange={(v) => changer('reglement', 'solde', v)} />
        </dd>
      </dl>
    </div>
  );
}

export function TextesFiche(): JSX.Element {
  const d = useProjectStore((s) => s.project.devis);
  const changer = useEditionDevis();
  return (
    <div className="fiche">
      <h3>Textes du devis</h3>
      <dl className="paires pleines">
        <dt>Non compris, un par ligne</dt>
        <dd>
          <ChampTexteLong valeur={d.nonCompris} lignes={5} onChange={(v) => changer('nonCompris', 'non compris', v)} />
        </dd>
        <dt>Précisions au client, une par ligne</dt>
        <dd>
          <ChampTexteLong valeur={d.precisions} lignes={3} placeholder="accès du chantier, aire de levage, alimentation électrique…" onChange={(v) => changer('precisions', 'précisions', v)} />
        </dd>
        <dt>Études</dt>
        <dd>
          <ChampTexteLong valeur={d.etudes} lignes={3} onChange={(v) => changer('etudes', 'études', v)} />
        </dd>
        <dt>Déchets de chantier</dt>
        <dd>
          <ChampTexteLong
            valeur={d.dechets}
            lignes={4}
            placeholder="Quantité estimée, tri sur place, nom et adresse du lieu de dépôt, coût. Mention obligatoire pour des travaux."
            onChange={(v) => changer('dechets', 'déchets de chantier', v)}
          />
        </dd>
      </dl>
    </div>
  );
}
