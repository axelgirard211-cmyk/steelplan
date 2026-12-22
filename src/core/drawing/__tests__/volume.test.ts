import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { buildEnveloppe } from '../../build/enveloppe';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { FaceOuverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { DrawScene, pt, type DrawEntity, type Pt } from '../scene';
import { dessinerVolume } from '../volume';

const ZONE = { min: pt(100, 50), max: pt(180, 95) };

function vue(p: ProjectParams): readonly DrawEntity[] {
  const s = new DrawScene();
  dessinerVolume(s, p.grid, buildProject(p), buildEnveloppe(p), ZONE);
  return s.entities;
}

function points(e: DrawEntity): readonly Pt[] {
  if (e.kind === 'ligne') return [e.a, e.b];
  if (e.kind === 'polyligne') return e.points;
  if (e.kind === 'remplissage') return [...e.contour, ...e.trous.flat()];
  throw new Error(`entité inattendue : ${e.kind}`);
}

describe('vue du bâtiment', () => {
  it('tient dans la zone qu’on lui donne, pour tous les gabarits', () => {
    for (const t of TEMPLATES) {
      const q = vue(t.build()).flatMap(points);
      expect(q.length, t.id).toBeGreaterThan(50);
      for (const { x, y } of q) {
        expect(x, t.id).toBeGreaterThanOrEqual(ZONE.min.x - 0.1);
        expect(x, t.id).toBeLessThanOrEqual(ZONE.max.x + 0.1);
        expect(y, t.id).toBeGreaterThanOrEqual(ZONE.min.y - 0.1);
        expect(y, t.id).toBeLessThanOrEqual(ZONE.max.y + 0.1);
      }
    }
  });

  it('montre l’ossature quand rien ne l’habille', () => {
    const e = DEFAULT_PROJECT.enveloppe;
    const nu = { ...DEFAULT_PROJECT, enveloppe: { couverture: { ...e.couverture, enabled: false }, bardage: { ...e.bardage, enabled: false } } };
    const barres = vue(nu).filter((x) => x.kind === 'ligne');
    // Liernes, échantignolles et équerres, trop fines à cette échelle, n'y sont pas.
    const visibles = new Set(['poteau', 'traverse', 'console', 'panne', 'lisse', 'potelet', 'contreventement']);
    expect(barres.length).toBe(buildProject(nu).members.filter((m) => visibles.has(m.role)).length);
  });

  it('se tourne du côté des ouvertures', () => {
    // Quatre façades fermées, une seule percée : la vue doit la montrer.
    for (const face of ['long-pan-gauche', 'long-pan-droit', 'pignon-ouest', 'pignon-est'] satisfies FaceOuverture[]) {
      const p: ProjectParams = {
        ...DEFAULT_PROJECT,
        ouvertures: {
          ...DEFAULT_PROJECT.ouvertures,
          enabled: true,
          items: [{ id: 'P1', face, type: 'portail', position: 6500, largeur: 3000, hauteur: 4000, allege: 0 }],
        },
      };
      // Le vantail d'un portail se remplit plus sombre que tout le reste.
      const vantaux = vue(p).filter((x) => x.kind === 'remplissage' && x.gris === 0.62);
      expect(vantaux, face).toHaveLength(1);
    }
  });
});
