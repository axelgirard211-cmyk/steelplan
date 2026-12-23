import { describe, expect, it } from 'vitest';
import { DrawScene, pt } from '../../core/drawing/scene';
import type { Sheet } from '../../core/drawing/sheet';
import { sheetToSvg } from '../svgString';

const feuille = (scene: DrawScene): Sheet => ({ id: 't', kind: 'coupe', titre: 'Essai', format: 'A4', echelle: 1, scene });

describe('ordre de tracé à l’écran', () => {
  const barre = (): DrawScene => new DrawScene().texte(pt(50, 60), '36000').ligne(pt(54, 40), pt(54, 80), 'axe');

  it('interrompt un trait au passage d’un nombre, dans la couleur du papier', () => {
    for (const papier of ['#ffffff', '#1b1f26']) {
      const svg = sheetToSvg(feuille(barre()), { papier }).split('<g ')[1]!;
      expect(svg.match(/<(line|path|text)\b/g)).toEqual(['<line', '<path', '<text']);
      expect(svg).toContain(`fill="${papier}"`);
    }
  });

  it('ne pose pas de fond sur une feuille transparente', () => {
    expect(sheetToSvg(feuille(barre()), { papier: null })).not.toContain('<path');
  });
});
