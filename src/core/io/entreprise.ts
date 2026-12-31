import { ENTREPRISE_VIDE, type Entreprise, type Logo } from '../model/entreprise';
import { stockageDisponible } from './storage';

/**
 * L'en-tête de l'entreprise, mémorisé sur le poste et relu avec la même méfiance
 * que la grille de prix : le stockage a pu être écrit par une autre version, ou
 * modifié à la main. Un champ illisible reprend sa valeur vide, et le devis le
 * réclame ; il n'en invente pas.
 */

const CLE = 'steelplan.entreprise.v1';

/** Un logo réduit à la taille d'un en-tête pèse quelques dizaines de Ko ; au-delà, ce n'en est plus un. */
export const LOGO_MAX = 600_000;
const CHAMP_MAX = 500;

export function lireEntreprise(store: Storage | null = stockageDisponible()): Entreprise {
  if (!store) return ENTREPRISE_VIDE;
  try {
    const brut = store.getItem(CLE);
    return brut === null ? ENTREPRISE_VIDE : verifierEntreprise(JSON.parse(brut));
  } catch {
    return ENTREPRISE_VIDE;
  }
}

/** Mémorise l'en-tête ; `false` si le stockage refuse. */
export function memoriserEntreprise(e: Entreprise, store: Storage | null = stockageDisponible()): boolean {
  if (!store) return false;
  try {
    store.setItem(CLE, JSON.stringify(e));
    return true;
  } catch {
    return false;
  }
}

export function verifierEntreprise(brut: unknown): Entreprise {
  if (brut === null || typeof brut !== 'object' || Array.isArray(brut)) return ENTREPRISE_VIDE;
  const r = brut as Record<string, unknown>;
  const out: Record<string, unknown> = { ...ENTREPRISE_VIDE };
  for (const k of Object.keys(ENTREPRISE_VIDE) as (keyof Entreprise)[]) {
    if (k === 'logo') continue;
    const v = Object.hasOwn(r, k) ? r[k] : undefined;
    if (typeof v === 'string') out[k] = v.slice(0, CHAMP_MAX);
  }
  out['logo'] = verifierLogo(r['logo']);
  return out as unknown as Entreprise;
}

/** Une image PNG ou JPEG embarquée, de dimensions sensées, ou rien. */
export function verifierLogo(brut: unknown): Logo | null {
  if (brut === null || typeof brut !== 'object') return null;
  const { src, largeur, hauteur } = brut as Record<string, unknown>;
  const dimension = (v: unknown): v is number => typeof v === 'number' && v >= 1 && v <= 10_000;
  if (typeof src !== 'string' || src.length > LOGO_MAX || !dimension(largeur) || !dimension(hauteur)) return null;
  if (!/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(src)) return null;
  return { src, largeur, hauteur };
}
