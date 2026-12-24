import { useMemo, useRef, useState } from 'react';
import type { Bom } from '../../core/bom/index';
import type { Valorisation } from '../../core/bom/valorisation';
import { gabaritLibre } from '../../core/build/gabarit';
import type { StructuralModel } from '../../core/build/types';
import { resumerVerifications } from '../../core/checks/types';
import type { Manque } from '../../core/devis/controle';
import { etablirDevis, lotsDuDevis, type Devis, type SourcesDevis } from '../../core/devis/devis';
import { pagesDevis } from '../../core/devis/miseEnPage';
import { dessinerVolume } from '../../core/drawing/volume';
import { surSesFiles } from '../../core/edition3d/bloc';
import { lireEntreprise, memoriserEntreprise } from '../../core/io/entreprise';
import type { Entreprise } from '../../core/model/entreprise';
import { pageDevisToSvg } from '../../render2d/svgString';
import { SAISIE_INVALIDE, useChecksReport, useEtatModele, useProjetEffectif } from '../../state/derived';
import { jourLocal } from '../format';
import { DestinataireFiche, LotsFiche, ReglementFiche, TextesFiche } from './DevisFiches';
import { EntrepriseFiche } from './EntrepriseFiche';
import '../theme/devis.css';

interface Props {
  readonly bom: Bom;
  readonly val: Valorisation;
  readonly model: StructuralModel;
  readonly enregistrer: (blob: Blob, nom: string) => void;
  readonly ouvrirChiffrage: () => void;
}

/**
 * DEVIS CLIENT — la saisie à gauche, le document à droite.
 *
 * L'aperçu est le document lui-même, page par page : on relit ce que le client
 * recevra, pas un résumé. Le PDF sort des mêmes pages.
 */
export function DevisOnglet({ bom, val, model, enregistrer, ouvrirChiffrage }: Props): JSX.Element {
  const projet = useProjetEffectif();
  const rapport = useChecksReport();
  const { aJour } = useEtatModele();
  const [entreprise, setEntreprise] = useState(lireEntreprise);
  const [memorisee, setMemorisee] = useState(true);
  const [enCours, setEnCours] = useState(false);
  const [echec, setEchec] = useState<string | null>(null);

  const { modele: charpente } = useMemo(() => surSesFiles(projet, model), [projet, model]);
  const gabarit = useMemo(() => gabaritLibre(charpente), [charpente]);
  const sources = useMemo<SourcesDevis>(
    () => ({
      projet,
      bom,
      charpente,
      gabarit,
      valorisation: val,
      entreprise,
      aujourdhui: jourLocal(),
      verification: resumerVerifications(rapport),
    }),
    [projet, bom, charpente, gabarit, val, entreprise, rapport],
  );
  const devis = useMemo(() => etablirDevis(sources), [sources]);
  const pages = useMemo(
    () => pagesDevis(devis, (s, zone) => dessinerVolume(s, projet.grid, model, bom.enveloppe.pans, zone)),
    [devis, projet.grid, model, bom],
  );

  /*
   * ⚠ Chaque modification s'applique à la DERNIÈRE saisie. Un logo se lit en une
   * fraction de seconde pendant laquelle on remplit le champ suivant : appliqué
   * à la fiche d'avant, l'un effaçait l'autre.
   */
  const derniere = useRef(entreprise);
  const changerEntreprise = (maj: (avant: Entreprise) => Entreprise): void => {
    const e = maj(derniere.current);
    derniere.current = e;
    setEntreprise(e);
    setMemorisee(memoriserEntreprise(e));
  };

  const sortir = async (): Promise<void> => {
    setEnCours(true);
    setEchec(null);
    try {
      const { devisToPdf } = await import('../../export/pdf');
      const nom = [devis.intitule === 'DEVIS' ? 'devis' : 'projet-de-devis', devis.numero, projet.meta.nom]
        .map((x) => x.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, ''))
        .filter((x) => x !== '')
        .join('-');
      enregistrer(devisToPdf(pages, entreprise.logo?.src ?? null, { titre: `${devis.intitule} ${devis.numero}`.trim(), auteur: entreprise.raisonSociale }), `${nom}.pdf`);
    } catch (e) {
      setEchec(e instanceof Error ? e.message : String(e));
    } finally {
      setEnCours(false);
    }
  };

  return (
    <>
      <div className="barre-outils">
        <span className="compte">
          {devis.totaux.tva ? 'Total TTC' : 'Total HT à payer'} : <strong>{devis.totaux.aPayer.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' })}</strong>
        </span>
        <span className="separateur" />
        <button type="button" className="primaire" onClick={() => void sortir()} disabled={!aJour || enCours} title={aJour ? undefined : SAISIE_INVALIDE}>
          {enCours ? 'Préparation…' : 'Télécharger le devis en PDF'}
        </button>
      </div>
      {echec && <p className="avertissement">Le PDF n’a pas pu être produit : {echec}.</p>}
      <div className="devis">
        <div className="devis-saisie">
          <Controle devis={devis} ouvrirChiffrage={ouvrirChiffrage} />
          <DestinataireFiche devis={devis} />
          <LotsFiche lots={lotsDuDevis(sources)} />
          <ReglementFiche />
          <TextesFiche />
          <EntrepriseFiche e={entreprise} memorisee={memorisee} onChange={changerEntreprise} />
        </div>
        <div className="devis-apercu" aria-label="Aperçu du devis">
          {pages.map((p, i) => (
            <div
              key={i}
              className="feuille-devis"
              dangerouslySetInnerHTML={{ __html: pageDevisToSvg(p, `Devis, page ${i + 1} sur ${pages.length}`, entreprise.logo?.src ?? null) }}
            />
          ))}
        </div>
      </div>
    </>
  );
}

const OU: readonly (readonly [Manque['ou'], string])[] = [
  ['entreprise', 'Votre entreprise'],
  ['devis', 'Devis'],
  ['chiffrage', 'Chiffrage'],
];

/** Ce qui manque avant d'envoyer, et ce qui mérite un second regard. */
function Controle({ devis, ouvrirChiffrage }: { devis: Devis; ouvrirChiffrage: () => void }): JSX.Element {
  const { manquantes, alertes } = devis.controle;
  const aller = (ou: Manque['ou']): void => {
    if (ou === 'chiffrage') ouvrirChiffrage();
    else document.getElementById(`devis-${ou}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  return (
    <div className="fiche controle-devis" role="status">
      <h3>Avant d’envoyer</h3>
      {manquantes.length === 0 ? (
        <p className="note">Toutes les mentions attendues d’un devis de travaux sont renseignées.</p>
      ) : (
        <>
          <p className="note">Le document s’intitule « Projet de devis » tant que ces mentions manquent :</p>
          <ul>
            {OU.map(([ou, titre]) => {
              const ici = manquantes.filter((m) => m.ou === ou).map((m) => m.quoi);
              if (ici.length === 0) return null;
              return (
                <li key={ou}>
                  <button type="button" className="lien" onClick={() => aller(ou)}>
                    {titre}
                  </button>{' '}
                  : {ici.join(', ')}.
                </li>
              );
            })}
          </ul>
        </>
      )}
      {alertes.map((a) => (
        <p key={a} className="note alerte">
          {a}
        </p>
      ))}
    </div>
  );
}
