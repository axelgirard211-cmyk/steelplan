import { describe, expect, it } from 'vitest';
import { ENTREPRISE_VIDE, siretLisible, siretValide, tvaDuSiret, type Entreprise } from '../../model/entreprise';
import { LOGO_MAX, lireEntreprise, memoriserEntreprise, verifierEntreprise, verifierLogo } from '../entreprise';

/** Stockage en mémoire. */
function faux(plein = false): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (k: string) => data.get(k) ?? null,
    removeItem: (k: string) => void data.delete(k),
    setItem: (k: string, v: string) => {
      if (plein) throw new Error('QuotaExceededError');
      data.set(k, v);
    },
  } as Storage;
}

const LOGO = { src: 'data:image/png;base64,iVBORw0KGgo=', largeur: 400, hauteur: 120 };
const MAISON: Entreprise = { ...ENTREPRISE_VIDE, raisonSociale: 'Métallerie de l’Essai', siret: '40483304800006', logo: LOGO };

describe('en-tête de l’entreprise', () => {
  it('se mémorise sur le poste et se relit à l’identique', () => {
    const s = faux();
    expect(lireEntreprise(s)).toEqual(ENTREPRISE_VIDE);
    expect(memoriserEntreprise(MAISON, s)).toBe(true);
    expect(lireEntreprise(s)).toEqual(MAISON);
  });

  it('dit quand le stockage refuse, au lieu de laisser croire que c’est gardé', () => {
    expect(memoriserEntreprise(MAISON, faux(true))).toBe(false);
    expect(memoriserEntreprise(MAISON, null)).toBe(false);
    expect(lireEntreprise(null)).toEqual(ENTREPRISE_VIDE);
  });

  it('écarte ce qui n’est pas du texte et borne ce qui est démesuré', () => {
    const relue = verifierEntreprise({ raisonSociale: 'A'.repeat(5000), siret: 404833048, adresse: null, inconnu: 'x', __proto__: { zone: 'pirate' } });
    expect(relue.raisonSociale).toHaveLength(500);
    expect(relue.siret).toBe('');
    expect(relue.adresse).toBe('');
    expect(relue.zone).toBe(ENTREPRISE_VIDE.zone);
    expect(relue).not.toHaveProperty('inconnu');
    for (const x of [null, 3, 'texte', [MAISON]]) expect(verifierEntreprise(x)).toEqual(ENTREPRISE_VIDE);
    const s = faux();
    s.setItem('steelplan.entreprise.v1', '{"raisonSociale":');
    expect(lireEntreprise(s)).toEqual(ENTREPRISE_VIDE);
  });

  it('n’accepte comme logo qu’une image embarquée : ni adresse, ni SVG, ni guillemet', () => {
    expect(verifierLogo(LOGO)).toEqual(LOGO);
    for (const src of [
      'https://exemple.fr/logo.png',
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      'data:image/png;base64,AAAA" onload="alert(1)',
      'data:text/html;base64,AAAA',
      `data:image/png;base64,${'A'.repeat(LOGO_MAX)}`,
    ]) {
      expect(verifierLogo({ ...LOGO, src }), src.slice(0, 40)).toBeNull();
    }
    expect(verifierLogo({ ...LOGO, largeur: 0 })).toBeNull();
    expect(verifierLogo({ ...LOGO, hauteur: '120' })).toBeNull();
  });
});

describe('SIRET et TVA', () => {
  it('reconnaît la clé d’un SIRET, espaces compris', () => {
    expect(siretValide('404 833 048 00006')).toBe(true);
    expect(siretValide('40483304800007')).toBe(false);
    expect(siretValide('4048330480000')).toBe(false);
    // Les établissements de La Poste ont leur propre règle.
    expect(siretValide('35600000000048')).toBe(true);
    expect(siretValide('35600000049837')).toBe(true);
  });

  it('en déduit le numéro de TVA, sur deux exemples publiés', () => {
    expect(tvaDuSiret('40483304800006')).toBe('FR83 404 833 048');
    expect(tvaDuSiret('73282932000009')).toBe('FR44 732 829 320');
    expect(tvaDuSiret('40483304800007')).toBe('');
  });

  it('écrit un SIRET par groupes, et laisse tel quel ce qui n’en est pas un', () => {
    expect(siretLisible('40483304800006')).toBe('404 833 048 00006');
    expect(siretLisible(' en cours ')).toBe('en cours');
  });
});
