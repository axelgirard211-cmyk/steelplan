import { lazy, Suspense, useMemo } from 'react';
import {
  boulonnerieToCsv,
  buildBom,
  chiffrageToCsv,
  colisageToCsv,
  debitToCsv,
  enveloppeToCsv,
  souduresToCsv,
  tolesToCsv,
  totauxToCsv,
} from '../../core/bom/index';
import { colisage, masseALivrer } from '../../core/bom/colisage';
import { valoriser } from '../../core/bom/valorisation';
import { archiveDstv, archiveDxfToles, lotDstvDuModele, reperesParRaison } from '../fichiersMachine';
import { SAISIE_INVALIDE, useEtatModele, useProjetEffectif, useStructuralModel } from '../../state/derived';
import { useNavigation, type VueFabriquer } from '../../state/navigation';
import { useProjectStore } from '../../state/store';
import { ChiffrageFiche } from './ChiffrageFiche';
import { ChiffrageTableau } from './ChiffrageTableau';
import { EnveloppeTableau } from './EnveloppeTableau';
import { Tableau } from './Tableau';
import { kg, mm, num } from '../format';

type Onglet = VueFabriquer;

const TITRES: Record<Onglet, string> = {
  debit: 'Liste de débit',
  toles: 'Tôles d’assemblage',
  boulons: 'Boulonnerie',
  soudures: 'Soudures',
  colisage: 'Colisage',
  changements: 'Ce qui change',
  enveloppe: 'Couverture et bardage',
  chiffrage: 'Chiffrage',
  devis: 'Devis client',
  synthese: 'Synthèse',
};

/** Le devis a son moteur de mise en page : il ne se charge que si on l'ouvre. */
const DevisOnglet = lazy(() => import('../devis/DevisOnglet').then((m) => ({ default: m.DevisOnglet })));
/** Comparer deux indices tire deux dossiers de plans : à la demande aussi. */
const ChangementsOnglet = lazy(() => import('../comparaison/ChangementsOnglet').then((m) => ({ default: m.ChangementsOnglet })));

/**
 * Consultation et export des nomenclatures.
 *
 * Comme les plans, elles sont recalculées depuis le modèle : il n'y a rien à
 * régénérer. Les mêmes chiffres alimentent l'écran, les planches du dossier PDF
 * et les fichiers CSV.
 */
export function NomenclaturesPanel(): JSX.Element {
  const project = useProjetEffectif();
  const model = useStructuralModel();
  // Saisie invalide : on consulte le dernier état valide, on ne l'exporte pas.
  const { aJour } = useEtatModele();
  const bom = useMemo(() => buildBom(project, model), [project, model]);
  const col = useMemo(() => colisage(model), [model]);
  // Les prix de la saisie, même quand le modèle affiché est le dernier valide :
  // une grille corrigée doit se voir tout de suite.
  const prix = useProjectStore((s) => s.project.prix);
  const val = useMemo(() => valoriser(bom, project.finition, prix), [bom, project.finition, prix]);
  const onglet = useNavigation((s) => s.vueFabriquer);
  const setOnglet = useNavigation((s) => s.choisirVueFabriquer);

  const compte: Record<Onglet, number> = {
    debit: bom.debit.length,
    toles: bom.toles.length,
    boulons: bom.bolts.length,
    soudures: bom.welds.length,
    colisage: col.colis.length,
    changements: 0,
    enveloppe: bom.enveloppe.elements.length,
    chiffrage: 0,
    devis: 0,
    synthese: 0,
  };

  const projet = (project.meta.nom || 'projet').replace(/[^\w-]+/g, '-');

  const enregistrer = (blob: Blob, nom: string): void => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nom;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exporter = (): void => {
    if (onglet === 'devis' || onglet === 'changements') return;
    const contenus: Record<Exclude<Onglet, 'devis' | 'changements'>, () => string> = {
      debit: () => debitToCsv(bom.debit),
      toles: () => tolesToCsv(bom.toles),
      boulons: () => boulonnerieToCsv(bom.bolts),
      soudures: () => souduresToCsv(bom.welds),
      colisage: () => colisageToCsv(col),
      enveloppe: () => enveloppeToCsv(bom.enveloppe),
      chiffrage: () => chiffrageToCsv(val),
      synthese: () => totauxToCsv(bom.totals),
    };
    enregistrer(
      new Blob([contenus[onglet]()], { type: 'text/csv;charset=utf-8' }),
      `${projet}-${onglet}.csv`,
    );
  };

  /*
   * ⚠ Le lot DSTV part en ARCHIVE, pas en fichier unique : la commande numérique
   * lit un fichier par pièce. Les concaténer donnerait un texte qu'aucune
   * machine ne sait découper.
   */
  const lot = useMemo(() => lotDstvDuModele(model, project.meta), [model, project.meta]);
  const exporterDstv = (): void => {
    const a = archiveDstv(lot, projet);
    enregistrer(a.blob, a.nom);
  };
  const exporterDxf = (): void => {
    const a = archiveDxfToles(model, projet);
    enregistrer(a.blob, a.nom);
  };

  const navigation = (
    <nav className="laterale">
      <ul className="familles">
        {(Object.keys(TITRES) as Onglet[]).map((k) => (
          <li key={k}>
            <button type="button" aria-current={k === onglet} onClick={() => setOnglet(k)}>
              <span>{TITRES[k]}</span>
              {compte[k] > 0 && <span className="compte">{compte[k]}</span>}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );

  // Le devis a sa propre barre d'outils : ni CSV ni DSTV n'ont de sens pour lui.
  if (onglet === 'devis') {
    return (
      <>
        {navigation}
        <section className="principal">
          <Suspense fallback={<p className="note">Ouverture du devis…</p>}>
            <DevisOnglet bom={bom} val={val} model={model} enregistrer={enregistrer} ouvrirChiffrage={() => setOnglet('chiffrage')} />
          </Suspense>
        </section>
      </>
    );
  }

  if (onglet === 'changements') {
    return (
      <>
        {navigation}
        <section className="principal">
          <Suspense fallback={<p className="note">Ouverture de la comparaison…</p>}>
            <ChangementsOnglet enregistrer={enregistrer} prefixe={projet} />
          </Suspense>
        </section>
      </>
    );
  }

  return (
    <>
      {navigation}

      <section className="principal">
        <div className="barre-outils">
          <span className="compte">
            {bom.totals.pieceCount} pièces · {bom.totals.markCount} repères ·{' '}
            {num(bom.totals.massTotal, 0)} kg à livrer · {num(bom.totals.kgPerM2, 1)} kg/m²
          </span>
          <span className="separateur" />
          <button type="button" className="plat" onClick={exporter} disabled={!aJour} title={aJour ? undefined : SAISIE_INVALIDE}>
            Exporter en CSV
          </button>
          <button
            type="button"
            className="plat"
            onClick={exporterDstv}
            disabled={lot.fichiers.length === 0 || !aJour}
            title={!aJour ? SAISIE_INVALIDE : `${lot.fichiers.length} fichiers NC1 pour perceuse-scie à commande numérique`}
          >
            Lot DSTV ({lot.fichiers.length})
          </button>
          <button
            type="button"
            className="plat"
            onClick={exporterDxf}
            disabled={model.plates.length === 0 || !aJour}
            title={!aJour ? SAISIE_INVALIDE : "Un fichier DXF de découpe par repère de tôle, pour table d’oxycoupage ou plasma"}
          >
            Lot DXF tôles
          </button>
        </div>

        {onglet === 'debit' && (
          <Tableau
            entetes={['Rep.', 'Désignation', 'Profil', 'Nuance', 'Qté', 'Long.', 'Maxi', 'Coupes', 'Perç.', 'Grug.', 'kg/u', 'kg total']}
            lignes={bom.debit.map((l) => [
              l.mark,
              l.designation,
              l.profileId,
              l.grade,
              String(l.quantity),
              mm(l.length),
              mm(l.lengthMax),
              `${num(l.angleStart, 1)} / ${num(l.angleEnd, 1)}`,
              l.holes > 0 ? String(l.holes) : '—',
              l.notches > 0 ? String(l.notches) : '—',
              kg(l.massUnit),
              kg(l.massTotal),
            ])}
            total={['', '', '', '', '', '', '', '', '', '', '', kg(bom.totals.massMembers)]}
          />
        )}

        {onglet === 'toles' && (
          <Tableau
            entetes={['Rep.', 'Désignation', 'Nuance', 'Dimensions', 'Perçages', 'Qté', 'kg/u', 'kg total']}
            lignes={bom.toles.map((l) => [
              l.mark,
              l.designation,
              l.grade,
              `${mm(l.width)} × ${mm(l.height)} × ${num(l.thickness, 0)}`,
              l.holes > 0 ? `${l.holes} × Ø${num(l.holeDiameter, 0)}` : '—',
              String(l.quantity),
              num(l.massUnit, 2),
              kg(l.massTotal),
            ])}
            total={['', '', '', '', '', '', '', kg(bom.totals.massPlates)]}
          />
        )}

        {onglet === 'boulons' && (
          <Tableau
            entetes={['Désignation', 'Classe', 'Serrage', 'Qté', 'Emploi', 'kg/u', 'kg total']}
            lignes={bom.bolts.map((l) => [
              l.designation,
              l.cls,
              `${num(l.grip, 1)} mm`,
              String(l.count),
              l.usage,
              num(l.massUnit, 3),
              kg(l.massTotal),
            ])}
            total={['', '', '', String(bom.totals.boltCount), '', '', kg(bom.totals.massBolts)]}
          />
        )}

        {onglet === 'soudures' && (
          <Tableau
            entetes={['Désignation', 'Cordons', 'Longueur (m)', 'Emploi']}
            lignes={bom.welds.map((l) => [l.designation, String(l.count), num(l.metres, 2), l.note])}
            total={['', '', num(bom.totals.weldMetres, 1), '']}
          />
        )}

        {onglet === 'colisage' && (
          <>
            <Tableau
              entetes={['Colis', 'Phase de montage', 'Repères', 'Pièces', 'Long. maxi', 'Pièce la + lourde', 'Masse']}
              lignes={col.colis.map((c) => [
                String(c.numero),
                c.phase,
                c.lignes.map((l) => l.mark).join(', '),
                String(c.lignes.reduce((s, l) => s + l.nombre, 0)),
                mm(c.longueurMax),
                `${kg(c.masseUnitaireMax)} kg`,
                `${kg(c.masse)} kg`,
              ])}
              total={['', '', '', '', '', '', `${kg(col.masseTotale)} kg`]}
            />
            {col.horsGabarit.length > 0 && (
              <p className="note alerte">
                <strong>Hors gabarit — à transporter à part :</strong>{' '}
                {col.horsGabarit
                  .map((h) => `${h.mark} (${mm(h.longueur)}, ${kg(h.masse)} kg)`)
                  .join(' · ')}
                . Le {col.transport.libelle.toLowerCase()} ne les reçoit pas : convoi
                exceptionnel, ou éclissage à prévoir au bureau d’études.
              </p>
            )}
            <p className="note">
              {col.transport.libelle} — {mm(col.transport.longueurUtile)} mm utiles,{' '}
              {num(col.transport.chargeUtile / 1000, 1)} t de charge.{' '}
              <strong>Acier de charpente {kg(masseALivrer(col))} kg</strong>, hors gabarit
              compris. La boulonnerie ({kg(bom.totals.massBolts)} kg) voyage en caisses et
              n’entre dans aucun colis : le camion emporte {kg(bom.totals.massTotal)} kg, chiffre
              repris en synthèse. Les colis suivent l’ordre de montage : un camion qui arrive
              avec les pannes avant les poteaux fait attendre la grue.
            </p>
          </>
        )}

        {onglet === 'enveloppe' && <EnveloppeTableau e={bom.enveloppe} />}

        {onglet === 'chiffrage' && (
          <>
            <ChiffrageTableau val={val} />
            <ChiffrageFiche />
          </>
        )}

        {onglet === 'synthese' && <Synthese bom={bom} />}

        {lot.ecartes.length > 0 && onglet === 'debit' && (
          <p className="note alerte">
            <strong>Écartés du lot DSTV :</strong> {reperesParRaison(lot.ecartes)}. Ces repères sont à
            débiter d’après les plans.
          </p>
        )}
        {lot.aFinir.length > 0 && onglet === 'debit' && (
          <p className="note">
            <strong>À finir après la machine :</strong> {reperesParRaison(lot.aFinir)}. Le format DSTV ne
            décrit pas ces opérations : elles sont rappelées dans l’en-tête du fichier et cotées sur le
            plan de la pièce.
          </p>
        )}

        <p className="note">
          Aucune valeur n’est recalculée ici : longueurs, angles et masses sont relus du modèle, qui
          les tient des mêmes fonctions que les plans de débit. Le CSV est au format français —
          séparateur point-virgule et virgule décimale — pour s’ouvrir directement dans un tableur.
        </p>
      </section>
    </>
  );
}

function Synthese({ bom }: { bom: ReturnType<typeof buildBom> }): JSX.Element {
  const t = bom.totals;
  const blocs: [string, [string, string][]][] = [
    [
      'Masses',
      [
        ['Barres', `${kg(t.massMembers)} kg`],
        ['Tôles d’assemblage', `${kg(t.massPlates)} kg`],
        ['Acier de charpente', `${kg(t.massSteel)} kg`],
        ['Boulonnerie', `${kg(t.massBolts)} kg`],
        ['Total à livrer', `${kg(t.massTotal)} kg`],
        ...Object.entries(t.massByGrade).map(
          ([n, m]) => [`dont ${n}`, `${kg(m ?? 0)} kg`] as [string, string],
        ),
      ],
    ],
    [
      'Quantités',
      [
        ['Pièces', String(t.pieceCount)],
        ['Repères distincts', String(t.markCount)],
        ['Boulons', String(t.boltCount)],
        ['Cordons de soudure', `${num(t.weldMetres, 1)} m`],
        ['Métal d’apport', `${num(t.weldMassKg, 2)} kg`],
      ],
    ],
    [
      'Surfaces',
      [
        ['Emprise au sol', `${num(t.footprintM2, 1)} m²`],
        ['Toiture développée', `${num(t.roofM2, 1)} m²`],
        ['À peindre ou galvaniser', `${num(t.paintM2, 1)} m²`],
        ...bom.enveloppe.lots.map(
          (l) => [l.nature === 'couverture' ? 'Couverture posée' : 'Bardage posé', `${num(l.surfacePosee, 1)} m²`] as [string, string],
        ),
        ['Ratio de charpente', `${num(t.kgPerM2, 1)} kg/m²`],
      ],
    ],
  ];

  return (
    <div className="grille-fiches">
      {blocs.map(([titre, valeurs]) => (
        <div className="fiche" key={titre}>
          <h3>{titre}</h3>
          <dl className="paires">
            {valeurs.map(([k, v]) => (
              <div key={k} style={{ display: 'contents' }}>
                <dt>{k}</dt>
                <dd className="derive">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}
