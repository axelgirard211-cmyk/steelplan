import { useRef, useState } from 'react';
import { ENTREPRISE_VIDE, tvaDuSiret, type Entreprise } from '../../core/model/entreprise';
import { ChampTexte, ChampTexteLong } from '../champs';
import { lireLogo } from './logo';

type Texte = Exclude<keyof Entreprise, 'logo' | 'adresse'>;

const CHAMPS: readonly { readonly cle: Texte; readonly libelle: string; readonly exemple: string }[] = [
  { cle: 'raisonSociale', libelle: 'Nom de l’entreprise', exemple: '' },
  { cle: 'formeJuridique', libelle: 'Forme juridique', exemple: 'SARL, SAS, EI…' },
  { cle: 'capital', libelle: 'Capital social', exemple: '20 000 €' },
  { cle: 'telephone', libelle: 'Téléphone', exemple: '' },
  { cle: 'email', libelle: 'E-mail', exemple: '' },
  { cle: 'siret', libelle: 'SIRET', exemple: '14 chiffres' },
  { cle: 'immatriculation', libelle: 'Immatriculation', exemple: 'RCS Lyon, RNE…' },
  { cle: 'tvaIntracom', libelle: 'TVA intracommunautaire', exemple: 'déduite du SIRET' },
  { cle: 'assureur', libelle: 'Assureur décennal', exemple: 'nom et adresse' },
  { cle: 'police', libelle: 'Contrat d’assurance', exemple: 'numéro de police' },
  { cle: 'zone', libelle: 'Zone couverte', exemple: ENTREPRISE_VIDE.zone },
];

/** L'en-tête de l'entreprise : saisi une fois, repris par tous les devis du poste. */
export function EntrepriseFiche({
  e,
  memorisee,
  onChange,
}: {
  e: Entreprise;
  memorisee: boolean;
  /** Une modification à appliquer à la dernière saisie, et non à celle qu'affichait la fiche. */
  onChange: (maj: (avant: Entreprise) => Entreprise) => void;
}): JSX.Element {
  const fichier = useRef<HTMLInputElement>(null);
  const [erreur, setErreur] = useState<string | null>(null);

  const changer = (cle: Texte | 'adresse', v: string): void =>
    onChange((avant) => {
      const suite = { ...avant, [cle]: v };
      // Le numéro de TVA français se calcule du SIRET : inutile de le demander deux fois.
      return cle === 'siret' && avant.tvaIntracom.trim() === '' ? { ...suite, tvaIntracom: tvaDuSiret(v) } : suite;
    });
  const choisirLogo = (f: File | undefined): void => {
    if (!f) return;
    setErreur(null);
    lireLogo(f)
      .then((logo) => onChange((avant) => ({ ...avant, logo })))
      .catch(() => setErreur('Image illisible : choisissez un fichier PNG ou JPEG.'));
  };

  return (
    <div className="fiche" id="devis-entreprise">
      <h3>Votre entreprise</h3>
      <dl className="paires">
        <dt>Logo</dt>
        <dd className="logo-entreprise">
          {e.logo && <img src={e.logo.src} alt="Logo de l’entreprise" />}
          <button type="button" className="plat" onClick={() => fichier.current?.click()}>
            {e.logo ? 'Remplacer' : 'Choisir une image'}
          </button>
          {e.logo && (
            <button type="button" className="plat" onClick={() => onChange((avant) => ({ ...avant, logo: null }))}>
              Retirer
            </button>
          )}
          <input
            ref={fichier}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            onChange={(ev) => {
              choisirLogo(ev.target.files?.[0]);
              ev.target.value = '';
            }}
          />
        </dd>
        {CHAMPS.slice(0, 3).map((c) => (
          <Ligne key={c.cle} champ={c} e={e} changer={changer} />
        ))}
        <dt>Adresse</dt>
        <dd>
          <ChampTexteLong valeur={e.adresse} lignes={2} onChange={(v) => changer('adresse', v)} />
        </dd>
        {CHAMPS.slice(3).map((c) => (
          <Ligne key={c.cle} champ={c} e={e} changer={changer} />
        ))}
      </dl>
      {erreur && <p className="note alerte">{erreur}</p>}
      <p className={memorisee ? 'note' : 'note alerte'}>
        {memorisee
          ? 'Mémorisé sur ce poste et repris par tous vos devis. Ces informations ne sont jamais écrites dans le fichier du projet.'
          : 'Ce navigateur refuse de mémoriser ces informations : elles seront perdues à la fermeture de la page.'}
      </p>
    </div>
  );
}

function Ligne({ champ, e, changer }: { champ: (typeof CHAMPS)[number]; e: Entreprise; changer: (cle: Texte, v: string) => void }): JSX.Element {
  return (
    <>
      <dt>{champ.libelle}</dt>
      <dd>
        <ChampTexte valeur={e[champ.cle]} placeholder={champ.exemple} onChange={(v) => changer(champ.cle, v)} />
      </dd>
    </>
  );
}
