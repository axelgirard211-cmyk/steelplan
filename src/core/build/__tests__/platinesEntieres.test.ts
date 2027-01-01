import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT as P } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { buildProject } from '../buildProject';
import { dimensionsPlatineDeFaitage } from '../connections/platines';

/**
 * UNE PLATINE SE TRACE AU MILLIMÈTRE — le traceur reporte des millimètres entiers
 * depuis le bord. Une rangée à 122,36 mm de la précédente se lisait « 5 × 122 =
 * 612 » sur le plan, ce qui est faux, et ses trous tombaient à un demi-millimètre
 * de ceux du poteau.
 */

/** Leurs trous suivent des barres obliques : ils ne tombent pas à des millimètres entiers. */
const OBLIQUES = new Set(['gousset', 'gousset-cv']);

const CAS: readonly (readonly [string, () => ProjectParams])[] = [
  ...TEMPLATES.map((g) => [g.id, g.build] as const),
  [
    'façades percées',
    () => ({
      ...P,
      ouvertures: {
        enabled: true,
        profile: 'UPE 160',
        grade: 'S235',
        items: [
          { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 },
          { id: 'P2', face: 'pignon-est', type: 'porte', position: 6500, largeur: 1000, hauteur: 2200, allege: 0 },
        ],
      },
    }),
  ],
];
const entier = (v: number): boolean => Math.abs(v - Math.round(v)) < 1e-6;

describe('platines au millimètre', () => {
  for (const [nom, projet] of CAS) {
    it(`${nom} : bords et trous à des millimètres entiers`, () => {
      const model = buildProject(projet());
      const fausses = new Set<string>();
      let vues = 0;
      for (const pl of model.plates.filter((x) => !OBLIQUES.has(x.kind))) {
        vues++;
        const [ys, zs] = [pl.outline.map((q) => q.y), pl.outline.map((q) => q.z)];
        const [y0, z1] = [Math.min(...ys), Math.max(...zs)];
        const cotes = [Math.max(...ys) - y0, z1 - Math.min(...zs), ...pl.holes.flatMap((h) => [h.at.y - y0, z1 - h.at.z])];
        const faux = cotes.filter((v) => !entier(v));
        if (faux.length > 0) fausses.add(`${pl.mark} (${pl.kind}) : ${[...new Set(faux.map((v) => v.toFixed(2)))].join(', ')}`);
      }
      expect(vues).toBeGreaterThan(0);
      expect([...fausses]).toEqual([]);
    });
  }
});

describe('platine de faîtage', () => {
  // Le potelet sous le faîtage s'arrête d'après ces cotes, sans avoir la platine sous les yeux.
  it.each([
    [10, 10, false],
    [10, 10, true],
    [10, 16, false],
    [25, 8, true],
  ])('est posée aux cotes annoncées : pentes de %i et %i %%, jarret %s', (gauche, droite, jarret) => {
    const p: ProjectParams = {
      ...P,
      grid: { ...P.grid, slope: gauche, slopeRight: droite, asymmetric: gauche !== droite },
      frame: { ...P.frame, ridgeHaunch: { ...P.frame.ridgeHaunch, enabled: jarret } },
    };
    const annonce = dimensionsPlatineDeFaitage(p, p.frame.rafterProfile);
    const posees = buildProject(p).plates.filter((pl) => pl.id.endsWith('-PLF'));
    expect(posees).toHaveLength(2 * (p.grid.nBays + 1));
    for (const pl of posees) {
      const [ys, zs] = [pl.outline.map((q) => q.y), pl.outline.map((q) => q.z)];
      expect(Math.max(...ys) - Math.min(...ys)).toBe(annonce.largeur);
      expect(Math.max(...zs) - Math.min(...zs)).toBe(annonce.hauteur);
    }
  });
});
