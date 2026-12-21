/**
 * L'ENTREPRISE — ce qu'un devis doit dire de celui qui l'émet.
 *
 * Les mêmes mentions reviennent sur chaque devis : on les saisit une fois, elles
 * restent sur le poste. Elles ne voyagent PAS avec le projet : un fichier
 * ouvert chez un confrère ne doit pas porter l'en-tête du premier.
 */

export interface Logo {
  /** Image PNG ou JPEG, en `data:` ; aucune adresse extérieure. */
  readonly src: string;
  readonly largeur: number;
  readonly hauteur: number;
}

export interface Entreprise {
  readonly raisonSociale: string;
  /** « SARL », « SAS », « EI »… */
  readonly formeJuridique: string;
  /** Capital social, tel qu'il s'écrit : « 10 000 € ». Vide pour un entrepreneur individuel. */
  readonly capital: string;
  readonly adresse: string;
  readonly telephone: string;
  readonly email: string;
  readonly siret: string;
  /** Immatriculation : « RCS Lyon », « RNE »… */
  readonly immatriculation: string;
  readonly tvaIntracom: string;
  /** Assurance décennale : assureur (nom et adresse), contrat, zone couverte. */
  readonly assureur: string;
  readonly police: string;
  readonly zone: string;
  readonly logo: Logo | null;
}

export const ENTREPRISE_VIDE: Entreprise = {
  raisonSociale: '',
  formeJuridique: '',
  capital: '',
  adresse: '',
  telephone: '',
  email: '',
  siret: '',
  immatriculation: '',
  tvaIntracom: '',
  assureur: '',
  police: '',
  zone: 'France métropolitaine',
  logo: null,
};

/** Un SIRET porte sa propre clé : une faute de frappe se voit sans interroger personne. */
export function siretValide(siret: string): boolean {
  const n = siret.replace(/\s/g, '');
  if (!/^\d{14}$/.test(n)) return false;
  const chiffres = [...n].map(Number);
  // Les établissements de La Poste ne suivent pas la clé de Luhn : leur somme est multiple de 5.
  if (n.startsWith('356000000') && chiffres.reduce((s, c) => s + c, 0) % 5 === 0) return true;
  const luhn = chiffres.reduce((s, c, i) => {
    const d = i % 2 === 0 ? c * 2 : c;
    return s + (d > 9 ? d - 9 : d);
  }, 0);
  return luhn % 10 === 0;
}

/** Numéro de TVA intracommunautaire que donne un SIRET français, ou une chaîne vide. */
export function tvaDuSiret(siret: string): string {
  if (!siretValide(siret)) return '';
  const siren = siret.replace(/\s/g, '').slice(0, 9);
  const cle = (12 + 3 * (Number(siren) % 97)) % 97;
  return `FR${String(cle).padStart(2, '0')} ${siren.replace(/(\d{3})(?=\d)/g, '$1 ')}`;
}

/** « 12345678900012 » → « 123 456 789 00012 ». */
export function siretLisible(siret: string): string {
  const n = siret.replace(/\s/g, '');
  return /^\d{14}$/.test(n) ? `${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6, 9)} ${n.slice(9)}` : siret.trim();
}
