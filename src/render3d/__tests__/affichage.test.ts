import { describe, expect, it } from 'vitest';
import { estUnPan, etatDe, etatDePiece, idDePan, TOUT_VOIR, type Affichage } from '../affichage';
import { ETAT } from '../gpu/table';

const PAN = idDePan('versant-gauche');
const voir = (a: Partial<Affichage>): Affichage => ({ ...TOUT_VOIR, ...a });
/** Une pièce du modèle ne suit qu'elle-même ; un cordon, une fixation ou un façonné en suit d'autres. */
const seule = (id: string): { id: string; suit: string[] } => ({ id, suit: [] });
const suit = (...ids: string[]): { id: string; suit: string[] } => ({ id: '', suit: ids });

describe('affichage', () => {
  it('montre tout en plein par défaut', () => {
    for (const p of [seule('P1'), seule(PAN), suit('P1', 'T1'), suit(PAN)]) expect(etatDePiece(p, TOUT_VOIR)).toBe(ETAT.opaque);
    expect(estUnPan(PAN)).toBe(true);
    expect(estUnPan('1-P-G')).toBe(false);
  });

  it('estompe la charpente autour d’un repère isolé, et efface l’enveloppe', () => {
    const a = voir({ isole: new Set(['P1']) });
    expect(etatDe('P1', a)).toBe(ETAT.opaque);
    expect(etatDe('T1', a)).toBe(ETAT.fantome);
    expect(etatDe(PAN, a)).toBe(ETAT.cache);
    // Transparente ou non : on cherche une pièce, l'enveloppe est devant.
    expect(etatDe(PAN, { ...a, transparent: true })).toBe(ETAT.cache);
  });

  it('rend l’enveloppe transparente sans toucher à la charpente', () => {
    const a = voir({ transparent: true });
    expect(etatDe('P1', a)).toBe(ETAT.opaque);
    expect(etatDe(PAN, a)).toBe(ETAT.fantome);
    // Faîtière et gouttières suivent leur versant.
    expect(etatDePiece(suit(PAN), a)).toBe(ETAT.fantome);
  });

  it('garde un cordon tant qu’une de ses pièces est en plein, et ne l’estompe jamais', () => {
    const cordon = suit('P1', 'T1');
    expect(etatDePiece(cordon, voir({ masques: new Set(['P1']) }))).toBe(ETAT.opaque);
    expect(etatDePiece(cordon, voir({ masques: new Set(['P1', 'T1']) }))).toBe(ETAT.cache);
    expect(etatDePiece(cordon, voir({ isole: new Set(['T1']) }))).toBe(ETAT.opaque);
    expect(etatDePiece(cordon, voir({ isole: new Set(['X9']) }))).toBe(ETAT.cache);
  });

  it('cache un façonné quand tous ses pans le sont', () => {
    const angle = suit(PAN, idDePan('pignon-est'));
    expect(etatDePiece(angle, voir({ masques: new Set([PAN]) }))).toBe(ETAT.opaque);
    expect(etatDePiece(angle, voir({ masques: new Set([PAN]), transparent: true }))).toBe(ETAT.fantome);
    expect(etatDePiece(angle, voir({ masques: new Set(angle.suit) }))).toBe(ETAT.cache);
    // Masquer prime sur isoler.
    expect(etatDe('P1', voir({ masques: new Set(['P1']), isole: new Set(['P1']) }))).toBe(ETAT.cache);
  });
});
