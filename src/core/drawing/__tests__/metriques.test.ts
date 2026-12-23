import { jsPDF } from 'jspdf';
import { describe, expect, it } from 'vitest';
import { chasse, couperEnLignes, largeurTexte } from '../metriques';

describe('chasses d’Helvetica', () => {
  it('rejoignent celles de jsPDF pour tout ce que le devis écrit couramment', () => {
    // jsPDF arrondit les siennes : l'écart admis est celui de cet arrondi.
    const doc = new jsPDF({ unit: 'pt' });
    const courants = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,:;()/%+-éèêàçùôîÉÈÀ';
    for (const gras of [false, true]) {
      doc.setFont('helvetica', gras ? 'bold' : 'normal');
      for (const c of courants) {
        const attendu = doc.getStringUnitWidth(c) * 1000;
        expect(Math.abs(chasse(c, gras) - attendu), `« ${c} »${gras ? ' gras' : ''}`).toBeLessThan(8);
      }
    }
  });

  it('donne aux chiffres une chasse unique, sans quoi les colonnes de prix ondulent', () => {
    for (const gras of [false, true]) expect(new Set([...'0123456789'].map((c) => chasse(c, gras)))).toEqual(new Set([556]));
  });
});

describe('coupure en lignes', () => {
  const texte = 'Fourniture et pose, fixations comprises, avec faîtière double pente, rive de pignon et closoir';

  it('garde tous les mots, dans l’ordre, et tient dans la largeur', () => {
    const lignes = couperEnLignes(texte, 40, 2.35);
    expect(lignes.length).toBeGreaterThan(2);
    expect(lignes.join(' ')).toBe(texte);
    for (const l of lignes) expect(largeurTexte(l, 2.35)).toBeLessThanOrEqual(40);
  });

  it('ne sépare pas un nombre de son unité, et respecte les retours saisis', () => {
    expect(couperEnLignes('un prix de 20\u00a0000,00\u00a0€', 22, 2.35).at(-1)).toBe('20\u00a0000,00\u00a0€');
    expect(couperEnLignes('ligne 1\n\nligne 3', 80, 2.35)).toEqual(['ligne 1', '', 'ligne 3']);
  });

  it('ne commence pas une ligne par une ponctuation, ni n’isole un guillemet ouvrant', () => {
    // ⚠ Les notes d'une planche se coupaient en « … planches « Tôles à plat » puis « ». Ordre… ».
    const note = 'Tôles : planches « Tôles à plat ». Ordre : gamme PO1A ; plats de 200 × 190 × 15.';
    for (let l = 24; l < 90; l += 0.5) {
      const lignes = couperEnLignes(note, l, 2);
      expect(lignes.join(' ')).toBe(note);
      for (const x of lignes) expect(x, `${l} mm`).not.toMatch(/^[»:;?!%×]|[«×]$/);
    }
  });

  it('coupe un mot plus long que la ligne au lieu de déborder', () => {
    const mot = 'x'.repeat(200);
    const lignes = couperEnLignes(mot, 30, 2.35);
    expect(lignes.join('')).toBe(mot);
    for (const l of lignes) expect(largeurTexte(l, 2.35)).toBeLessThanOrEqual(30);
  });
});
