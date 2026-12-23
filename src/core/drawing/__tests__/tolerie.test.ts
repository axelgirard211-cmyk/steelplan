import { describe, expect, it } from 'vitest';
import { imbriquer, type Placement } from '../../bom/imbrication';
import { buildProject } from '../../build/buildProject';
import { TEMPLATES } from '../../model/templates';
import { segmentCoupeBoite } from '../encombrement';
import { emprise } from '../geometrie2d';
import { fenetreDe } from '../layout';
import type { DrawEntity } from '../scene';
import type { Sheet } from '../sheet';
import { sheetsTolerie } from '../sheets/tolerie';
import { textesSuperposes } from './textesSuperposes';

/**
 * PLANCHES DE TÔLERIE — la feuille posée à côté de la table de découpe.
 *
 * ⚠ Les petites pièces y étaient des rectangles sans repère : la moitié d'une
 * tôle d'un hangar courant ne disait pas ce qu'on y découpait.
 */

const CAS = TEMPLATES.map((t) => {
  const p = t.build();
  const model = buildProject(p);
  const imbrication = imbriquer(model, p.atelier);
  return { id: t.id, model, imbrication, planches: sheetsTolerie(imbrication, model.plates, p.meta) };
});

type Texte = Extract<DrawEntity, { kind: 'texte' }>;
type Polyligne = Extract<DrawEntity, { kind: 'polyligne' }>;
const textes = (s: Sheet): Texte[] => s.scene.entities.filter((e): e is Texte => e.kind === 'texte' && e.layer !== 'cartouche');

describe('planches de tôlerie', () => {
  it('nomme chaque pièce de chaque disposition, dans son contour', () => {
    for (const { id, imbrication, planches } of CAS) {
      const placees = new Map<string, number>();
      for (const q of imbrication.flatMap((e) => e.dispositions.flatMap((d) => d.placements as readonly Placement[]))) placees.set(q.mark, (placees.get(q.mark) ?? 0) + 1);
      const nommees = new Map<string, number>();
      for (const s of planches) {
        const pieces = s.scene.entities.filter((e): e is Polyligne => e.kind === 'polyligne' && e.fermee && e.layer === 'contour-fin');
        for (const t of textes(s).filter((x) => placees.has(x.texte) && x.ancrage === 'centre')) {
          const b = emprise([t]);
          const dedans = pieces.some((c) => {
            const e = emprise([c]);
            return b.min.x >= e.min.x && b.max.x <= e.max.x && b.min.y >= e.min.y && b.max.y <= e.max.y;
          });
          expect(dedans, `${id} : ${t.texte} déborde de sa pièce`).toBe(true);
          const boite = { x0: b.min.x, y0: b.min.y, x1: b.max.x, y1: b.max.y };
          const barre = pieces.some((c) => c.points.some((q, i) => segmentCoupeBoite(q, c.points[(i + 1) % c.points.length]!, boite)));
          expect(barre, `${id} : ${t.texte} écrit sur le contour de sa pièce`).toBe(false);
          expect(t.hauteur, `${id} : ${t.texte} illisible`).toBeGreaterThanOrEqual(1.2);
          nommees.set(t.texte, (nommees.get(t.texte) ?? 0) + 1);
        }
      }
      expect(Object.fromEntries(nommees), id).toEqual(Object.fromEntries(placees));
    }
  });

  it('dessine chaque pièce à sa forme, à une échelle normalisée', () => {
    const { model, imbrication, planches } = CAS.find((c) => c.id === 'vierge')!;
    const gousset = model.plates.find((pl) => pl.mark === 'GC1')!;
    expect(gousset.outline.length).toBeGreaterThan(4);
    const attendus = imbrication.flatMap((e) => e.dispositions.flatMap((d) => d.placements)).filter((q) => q.mark === 'GC1').length;
    const [w, h] = (['y', 'z'] as const).map((k) => Math.max(...gousset.outline.map((q) => q[k])) - Math.min(...gousset.outline.map((q) => q[k]))) as [number, number];
    const formes = planches.flatMap((s) => s.scene.entities).filter((e): e is Polyligne => {
      if (e.kind !== 'polyligne' || !e.fermee || e.points.length !== gousset.outline.length) return false;
      const b = emprise([e]);
      return Math.abs(b.max.x - b.min.x - Math.max(w, h) / 20) < 0.01 && Math.abs(b.max.y - b.min.y - Math.min(w, h) / 20) < 0.01;
    });
    expect(formes.length).toBeGreaterThanOrEqual(attendus);
    expect(planches.flatMap(textes).some((t) => /^Disposition 1 × \d+ — \d+ % — éch\. 1:20$/.test(t.texte))).toBe(true);
  });

  it('donne de chaque repère ses dimensions, ses trous, son nombre et son fichier', () => {
    for (const { id, model, planches } of CAS) {
      const l = planches.flatMap(textes).map((t) => t.texte);
      for (const mark of new Set(model.plates.map((x) => x.mark))) {
        const n = model.plates.filter((x) => x.mark === mark).length;
        expect(l.filter((x) => x.startsWith(`${mark}-ep`) && x.endsWith(`-x${n}.dxf`)), `${id} ${mark}`).toHaveLength(1);
      }
    }
  });

  it('ne superpose rien et reste dans la fenêtre', () => {
    for (const { id, planches } of CAS) {
      for (const s of planches) {
        expect(textesSuperposes(s), `${id} ${s.titre}`).toEqual([]);
        const f = fenetreDe(s.format);
        const b = emprise(s.scene.entities.filter((e) => e.layer !== 'cadre' && e.layer !== 'cartouche'));
        expect(b.min.x, id).toBeGreaterThanOrEqual(f.min.x - 0.01);
        expect(b.min.y, id).toBeGreaterThanOrEqual(f.min.y - 0.01);
        expect(b.max.x, id).toBeLessThanOrEqual(f.max.x + 0.01);
        expect(b.max.y, id).toBeLessThanOrEqual(f.max.y + 0.01);
      }
    }
  });
});
