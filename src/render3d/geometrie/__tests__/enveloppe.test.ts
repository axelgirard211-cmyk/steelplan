import { describe, expect, it } from 'vitest';
import { buildEnveloppe, type PanneauEnveloppe } from '../../../core/build/enveloppe';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { systemeEnveloppe, SYSTEMES_ENVELOPPE, type SystemeEnveloppeId } from '../../../core/model/enveloppe';
import type { ProjectParams } from '../../../core/model/project';
import { TEMPLATES } from '../../../core/model/templates';
import { formeDePan } from '../enveloppe';
import { volume, type Solide } from '../solide';
import { aretesOuvertes } from './fermeture';

const PERCE: ProjectParams = {
  ...DEFAULT_PROJECT,
  ouvertures: {
    enabled: true,
    profile: 'UPE 160',
    grade: 'S235',
    items: [
      { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 },
      { id: 'P2', face: 'long-pan-droit', type: 'porte', position: 1500, largeur: 1000, hauteur: 2100, allege: 0 },
      { id: 'F1', face: 'pignon-ouest', type: 'chassis', position: 6000, largeur: 2000, hauteur: 1500, allege: 2000 },
      { id: 'F2', face: 'pignon-ouest', type: 'chassis', position: 9000, largeur: 2000, hauteur: 1000, allege: 3000 },
    ],
  },
};
const CAS: [string, ProjectParams][] = [...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]), ['percé', PERCE]];

const systeme = (p: ProjectParams, pan: PanneauEnveloppe): SystemeEnveloppeId =>
  pan.nature === 'couverture' ? p.enveloppe.couverture.systeme : p.enveloppe.bardage.systeme;
/** Épaisseur moyenne du solide sur la surface nette du pan (mm). */
const epaisseur = (s: Solide, pan: PanneauEnveloppe): number => volume(s) / (pan.surfaceNette * 1e6);

describe('pans de couverture et de bardage', () => {
  it.each(CAS)('%s : fermés, faces dehors, à la surface nette du pan', (_nom, p) => {
    for (const pan of buildEnveloppe(p)) {
      const s = formeDePan(pan, systemeEnveloppe(systeme(p, pan))).tailler();
      expect(aretesOuvertes(s), pan.id).toBe(0);
      // Tous les gabarits sont livrés en bac simple peau, sauf un : jamais moins qu'une tôle.
      expect(epaisseur(s, pan), pan.id).toBeGreaterThan(1.45);
    }
  });

  it('a l’épaisseur de son système, nervures comprises', () => {
    // Part d'un mètre à hauteur de crête : deux demi-flancs et la crête, trois fois.
    const crete = (3 * (38 + 39)) / 1000;
    const joint = (15 / 1000) * 7;
    const attendue: Partial<Record<SystemeEnveloppeId, readonly [couverture: number | null, bardage: number | null]>> = {
      'bac-63': [1.5, 1.5],
      'sandwich-80': [80 + 35 * crete, 80 - joint],
      'double-peau': [null, 105 + 1.5 + 43.5 * crete],
      etancheite: [150 - 43.5 * crete, null],
    };
    const pans = buildEnveloppe(PERCE);
    for (const sys of SYSTEMES_ENVELOPPE) {
      for (const nature of sys.emplois) {
        for (const pan of pans.filter((x) => x.nature === nature)) {
          const s = formeDePan(pan, sys).tailler();
          expect(aretesOuvertes(s), `${sys.id} ${pan.id}`).toBe(0);
          const e = attendue[sys.id]?.[nature === 'couverture' ? 0 : 1];
          if (e) expect(epaisseur(s, pan) / e, `${sys.id} ${pan.id}`).toBeCloseTo(1, 2);
        }
      }
    }
  });
});
