import { useMemo } from 'react';
import { enveloppeBom, type LotEnveloppe } from '../../core/bom/enveloppe';
import {
  couleurDeTeinte,
  systemesPour,
  TEINTES_ENVELOPPE,
  type BardageParams,
  type EmploiEnveloppe,
  type SystemeEnveloppeId,
  type TeinteRal,
} from '../../core/model/enveloppe';
import { useProjetEffectif, useStructuralModel } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import { Bascule, ChampChoix, ChampNombre } from '../champs';
import { mm, num } from '../format';
import { ReglagesFins } from '../ReglagesFins';

/**
 * COUVERTURE ET BARDAGE.
 *
 * Trois choix par lot — le système, la teinte, les façades fermées. Les
 * surfaces, les longueurs à commander, les façonnés et les fixations se
 * déduisent de la géométrie : les demander ici serait les laisser se
 * contredire avec les plans.
 */

type Facade = 'longPanGauche' | 'longPanDroit' | 'pignonOuest' | 'pignonEst';
const FACADES: readonly (readonly [Facade, string])[] = [
  ['longPanGauche', 'long pan gauche'],
  ['longPanDroit', 'long pan droit'],
  ['pignonOuest', 'pignon ouest'],
  ['pignonEst', 'pignon est'],
];

const systemes = (emploi: EmploiEnveloppe): readonly (readonly [SystemeEnveloppeId, string])[] =>
  systemesPour(emploi).map((s) => [s.id, s.nom]);
const TEINTES: readonly (readonly [TeinteRal, string])[] = TEINTES_ENVELOPPE.map((t) => [t.ral, `${t.ral} — ${t.nom}`]);

export function EnveloppeFiche(): JSX.Element {
  const e = useProjectStore((s) => s.project.enveloppe);
  const edit = useProjectStore((s) => s.edit);
  const projet = useProjetEffectif();
  const model = useStructuralModel();
  const lots = useMemo(() => enveloppeBom(projet, model).lots, [projet, model]);
  const lot = (n: EmploiEnveloppe): LotEnveloppe | undefined => lots.find((l) => l.nature === n);

  return (
    <div className="fiche">
      <h3>Couverture et bardage</h3>
      <dl className="paires">
        <dt>Couverture</dt>
        <dd>
          <Bascule valeur={e.couverture.enabled} onChange={(v) => edit('Couverture', (d) => void (d.enveloppe.couverture.enabled = v))} />
        </dd>
        {e.couverture.enabled && (
          <>
            <dt>— système</dt>
            <dd>
              <ChampChoix<SystemeEnveloppeId>
                valeur={e.couverture.systeme}
                options={systemes('couverture')}
                onChange={(v) => edit('Système de couverture', (d) => void (d.enveloppe.couverture.systeme = v))}
              />
            </dd>
            <dt>— teinte</dt>
            <dd>
              <Pastille ral={e.couverture.teinte} />
              <ChampChoix<TeinteRal>
                valeur={e.couverture.teinte}
                options={TEINTES}
                onChange={(v) => edit('Teinte de couverture', (d) => void (d.enveloppe.couverture.teinte = v))}
              />
            </dd>
            <ReglagesFins quoi="saillie d’égout, gouttières">
              <dt>— saillie à l’égout</dt>
              <dd>
                <ChampNombre
                  valeur={e.couverture.saillieEgout}
                  pas={10}
                  min={0}
                  unite="mm"
                  onChange={(v) => edit('Saillie à l’égout', (d) => void (d.enveloppe.couverture.saillieEgout = v))}
                />
              </dd>
              <dt>— gouttières</dt>
              <dd>
                <Bascule
                  valeur={e.couverture.gouttieres}
                  onChange={(v) => edit('Gouttières', (d) => void (d.enveloppe.couverture.gouttieres = v))}
                />
              </dd>
            </ReglagesFins>
            <Quantites lot={lot('couverture')} />
          </>
        )}

        <dt>Bardage</dt>
        <dd>
          <Bascule valeur={e.bardage.enabled} onChange={(v) => edit('Bardage', (d) => void (d.enveloppe.bardage.enabled = v))} />
        </dd>
        {e.bardage.enabled && (
          <>
            <dt>— système</dt>
            <dd>
              <ChampChoix<SystemeEnveloppeId>
                valeur={e.bardage.systeme}
                options={systemes('bardage')}
                onChange={(v) => edit('Système de bardage', (d) => void (d.enveloppe.bardage.systeme = v))}
              />
            </dd>
            <dt>— teinte</dt>
            <dd>
              <Pastille ral={e.bardage.teinte} />
              <ChampChoix<TeinteRal>
                valeur={e.bardage.teinte}
                options={TEINTES}
                onChange={(v) => edit('Teinte de bardage', (d) => void (d.enveloppe.bardage.teinte = v))}
              />
            </dd>
            {FACADES.map(([cle, libelle]) => (
              <FacadeBardee key={cle} cle={cle} libelle={libelle} bardage={e.bardage} />
            ))}
            <Quantites lot={lot('bardage')} />
          </>
        )}
      </dl>
      <p className="note">
        Surfaces, éléments et façonnés se lisent dans Fabriquer → Nomenclatures. La portée qu’admet un élément dépend du
        fabricant : comparer celle de sa fiche à la plus grande portée donnée ci-dessus.
      </p>
    </div>
  );
}

function FacadeBardee({ cle, libelle, bardage }: { cle: Facade; libelle: string; bardage: BardageParams }): JSX.Element {
  const edit = useProjectStore((s) => s.edit);
  return (
    <>
      <dt>— {libelle}</dt>
      <dd>
        <Bascule valeur={bardage[cle]} onChange={(v) => edit(`Bardage — ${libelle}`, (d) => void (d.enveloppe.bardage[cle] = v))} />
      </dd>
    </>
  );
}

/** Ce que la géométrie donne : surface posée, surface commandée, masse, portée entre deux rangs de vis. */
function Quantites({ lot }: { lot: LotEnveloppe | undefined }): JSX.Element {
  if (!lot) {
    return (
      <>
        <dt>— surface posée</dt>
        <dd className="derive">aucune façade à barder</dd>
      </>
    );
  }
  return (
    <>
      <dt>— surface posée</dt>
      <dd className="derive">{num(lot.surfacePosee, 0)} m²</dd>
      <dt>— surface commandée</dt>
      <dd className="derive">
        {num(lot.surfaceCommandee, 0)} m², {num(lot.masse, 0)} kg
      </dd>
      <dt>— plus grande portée</dt>
      <dd className="derive">{mm(lot.portee)} mm</dd>
    </>
  );
}

/** Aperçu de la teinte ; le nuancier RAL fait foi. */
function Pastille({ ral }: { ral: string }): JSX.Element {
  return <span className="pastille-teinte" style={{ background: couleurDeTeinte(ral) }} title="Aperçu approché : se reporter au nuancier RAL" aria-hidden="true" />;
}
