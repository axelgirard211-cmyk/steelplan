import { create } from 'zustand';
import fr from './fr.json';
import en from './en.json';

/**
 * TRADUCTION DE L'INTERFACE.
 *
 * Un fichier JSON par langue, à plat : une clé, un texte. `fr.json` est la
 * RÉFÉRENCE — l'application est écrite en français, et toute clé y est d'abord
 * déclarée. Les autres langues en reprennent les clés ; un test vérifie qu'il
 * n'en manque aucune et que les paramètres `{n}`, `{nom}`… sont les mêmes.
 *
 * ⚠ Seule l'INTERFACE se traduit ici. Les planches, nomenclatures et exports
 * (PDF, DXF, IFC, DSTV, CSV) gardent leur langue : ce sont des documents
 * d'exécution, qui ne doivent pas changer selon le navigateur qui les produit.
 *
 * Pour ajouter une langue : copier `fr.json` sous `<code>.json`, en traduire les
 * valeurs, puis l'inscrire dans `DICTIONNAIRES` et `LANGUES` ci-dessous.
 */

export type Cle = keyof typeof fr;
type Dictionnaire = Readonly<Record<Cle, string>>;

const DICTIONNAIRES = {
  fr: fr as Dictionnaire,
  en: en as Partial<Dictionnaire>,
} as const;

export type Langue = keyof typeof DICTIONNAIRES;

/** Les langues proposées, chacune nommée dans sa propre langue. */
export const LANGUES: readonly { readonly code: Langue; readonly nom: string }[] = [
  { code: 'fr', nom: 'Français' },
  { code: 'en', nom: 'English' },
];

export type Parametres = Readonly<Record<string, string | number>>;

/**
 * Le texte d'une clé dans une langue, paramètres remplacés.
 *
 * Une clé absente d'une traduction retombe sur le français : mieux vaut un mot
 * dans la langue d'origine qu'un bouton vide ou un nom de clé.
 */
export function traduire(langue: Langue, cle: Cle, parametres?: Parametres): string {
  const modele = DICTIONNAIRES[langue][cle] ?? DICTIONNAIRES.fr[cle] ?? cle;
  if (!parametres) return modele;
  return modele.replace(/\{(\w+)\}/g, (tout, nom: string) => {
    const v = parametres[nom];
    return v === undefined ? tout : String(v);
  });
}

const CLE_LANGUE = 'steelplan.langue';

function estLangue(v: unknown): v is Langue {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(DICTIONNAIRES, v);
}

/**
 * La langue retenue par ce navigateur, sinon le français.
 *
 * Préférence d'affichage, jamais une donnée du projet ; le stockage peut être
 * refusé (navigation privée) : on retombe alors sur le français.
 */
export function langueMemorisee(): Langue {
  try {
    const v = typeof localStorage === 'undefined' ? null : localStorage.getItem(CLE_LANGUE);
    return estLangue(v) ? v : 'fr';
  } catch {
    return 'fr';
  }
}

function appliquerAuDocument(langue: Langue): void {
  if (typeof document !== 'undefined') document.documentElement.lang = langue;
}

interface EtatLangue {
  readonly langue: Langue;
  choisir(langue: Langue): void;
}

export const useLangue = create<EtatLangue>((set) => ({
  langue: langueMemorisee(),
  choisir: (langue) => {
    try {
      localStorage.setItem(CLE_LANGUE, langue);
    } catch {
      /* stockage indisponible : le choix vaut pour la session */
    }
    appliquerAuDocument(langue);
    set({ langue });
  },
}));

appliquerAuDocument(useLangue.getState().langue);

/** Traduit dans la langue courante, hors composant (messages, confirmations). */
export function t(cle: Cle, parametres?: Parametres): string {
  return traduire(useLangue.getState().langue, cle, parametres);
}

/**
 * Traduit dans la langue courante, dans un composant : celui-ci se redessine
 * quand la langue change.
 */
export function useT(): (cle: Cle, parametres?: Parametres) => string {
  const langue = useLangue((s) => s.langue);
  return (cle, parametres) => traduire(langue, cle, parametres);
}
