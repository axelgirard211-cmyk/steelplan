import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import type { Plate } from '../../build/types';
import { TEMPLATES } from '../../model/templates';
import { emprise } from '../geometrie2d';
import { fenetreDe } from '../layout';
import { ECHELLES } from '../scale';
import type { DrawEntity } from '../scene';
import type { Sheet } from '../sheet';
import { sheetsTolesAPlat } from '../sheets/tolesAPlat';
import { textesSuperposes } from './textesSuperposes';

/**
 * TÔLES À PLAT — ce que lit celui qui découpe. Chaque vue doit se mesurer à la
 * règle, se lire sans loupe et suffire à tracer le contour.
 */

const DOSSIERS = TEMPLATES.map((t) => {
  const p = t.build();
  const model = buildProject(p);
  return { id: t.id, model, planches: sheetsTolesAPlat(model, { page: 1, total: 99, meta: p.meta, finition: p.finition }) };
});
const VIERGE = DOSSIERS.find((d) => d.id === 'vierge')!;

type Texte = Extract<DrawEntity, { kind: 'texte' }>;
const textes = (s: Sheet): Texte[] => s.scene.entities.filter((e): e is Texte => e.kind === 'texte' && e.layer !== 'cartouche');
/** Une tôle par repère : celle qui se dessine, la première. */
const tolesDe = (model: { readonly plates: readonly Plate[] }): Plate[] => [...new Map([...model.plates].reverse().map((x) => [x.mark, x])).values()];
const largeurDe = (l: readonly number[]): number => Math.max(...l) - Math.min(...l);
const cotesDe = (pl: Plate) => ({ w: largeurDe(pl.outline.map((q) => q.y)), h: largeurDe(pl.outline.map((q) => q.z)) });

/** La vue d'une tôle sur sa planche : sa légende, son échelle et son contour, le plus proche au-dessus. */
function vueDe(planches: readonly Sheet[], mark: string) {
  for (const s of planches) {
    const titre = textes(s).find((t) => t.texte.startsWith(`${mark} — `));
    if (!titre) continue;
    const legende = textes(s).find((t) => /éch\. 1:\d+$/.test(t.texte) && Math.abs(t.at.x - titre.at.x) < 0.01 && t.at.y < titre.at.y && titre.at.y - t.at.y < 6);
    const contours = s.scene.entities.filter((e): e is Extract<DrawEntity, { kind: 'polyligne' }> => e.kind === 'polyligne' && e.layer === 'contour' && e.fermee);
    const contour = contours
      .map((e) => emprise([e]))
      .filter((b) => b.min.y > titre.at.y && Math.abs((b.min.x + b.max.x) / 2 - titre.at.x) < 0.01)
      .sort((a, b) => a.min.y - b.min.y)[0];
    return { s, titre, legende, echelle: Number(/1:(\d+)$/.exec(legende?.texte ?? '')?.[1]), contour };
  }
  return undefined;
}

describe('tôles à plat, lisibles et mesurables', () => {
  it('écrit sous chaque tôle son échelle, normalisée, et la respecte', () => {
    for (const { id, model, planches } of DOSSIERS) {
      for (const pl of tolesDe(model)) {
        const v = vueDe(planches, pl.mark);
        expect(ECHELLES, `${id} ${pl.mark}`).toContain(v?.echelle);
        const { w, h } = cotesDe(pl);
        expect(v!.contour!.max.x - v!.contour!.min.x, `${id} ${pl.mark}`).toBeCloseTo(w / v!.echelle, 3);
        expect(v!.contour!.max.y - v!.contour!.min.y, `${id} ${pl.mark}`).toBeCloseTo(h / v!.echelle, 3);
      }
    }
  });

  it('laisse distinguer deux trous voisins', () => {
    // La platine d'about de 742 mm tombait au 1:20 : ses douze trous tenaient dans 13 mm sur 34.
    for (const { id, model, planches } of DOSSIERS) {
      for (const pl of tolesDe(model)) {
        const { echelle } = vueDe(planches, pl.mark)!;
        const pas = pl.holes.flatMap((a, i) => pl.holes.slice(0, i).map((b) => Math.hypot(a.at.y - b.at.y, a.at.z - b.at.z)));
        if (pas.length > 0) expect(Math.min(...pas) / echelle, `${id} ${pl.mark}`).toBeGreaterThan(5);
      }
    }
  });

  it('cote chaque sommet d’un contour qui n’est pas un rectangle', () => {
    /*
     * ⚠ Un gousset aux coins abattus ne portait que sa largeur et sa hauteur : le
     * contour ne pouvait pas être tracé depuis ce qu'on appelait son plan de découpe.
     */
    for (const { id, model, planches } of DOSSIERS) {
      for (const pl of tolesDe(model)) {
        if (pl.outline.length <= 4) continue;
        const { s, titre, contour, echelle } = vueDe(planches, pl.mark)!;
        const proches = textes(s).filter((t) => t.at.x > contour!.min.x - 30 && t.at.x < contour!.max.x + 30 && t.at.y > titre.at.y && t.at.y < contour!.max.y + 30);
        const ecrits = new Set(proches.map((t) => t.texte));
        for (const axe of ['y', 'z'] as const) {
          const min = Math.min(...pl.outline.map((q) => q[axe]));
          for (const q of pl.outline) {
            const v = Math.round(q[axe] - min);
            if (v > 0) expect(ecrits, `${id} ${pl.mark} (1:${echelle}) ${axe} = ${v}`).toContain(String(v));
          }
        }
      }
    }
  });

  it('écrit toutes ses cotes à la même hauteur', () => {
    for (const s of VIERGE.planches) {
      const cotes = textes(s).filter((t) => /^\d+( × \d+ = \d+)?$/.test(t.texte));
      expect(cotes.length).toBeGreaterThan(20);
      expect(new Set(cotes.map((t) => t.hauteur)).size, s.titre).toBe(1);
    }
  });

  it('ne superpose rien et reste dans la fenêtre', () => {
    for (const { id, planches } of DOSSIERS) {
      for (const s of planches) {
        expect(textesSuperposes(s, 0.3), `${id} ${s.titre}`).toEqual([]);
        const f = fenetreDe(s.format);
        const b = emprise(s.scene.entities.filter((e) => e.layer !== 'cadre' && e.layer !== 'cartouche'));
        expect(b.min.x, id).toBeGreaterThanOrEqual(f.min.x);
        expect(b.min.y, id).toBeGreaterThanOrEqual(f.min.y);
        expect(b.max.x, id).toBeLessThanOrEqual(f.max.x);
        expect(b.max.y, id).toBeLessThanOrEqual(f.max.y);
      }
    }
  });
});
