import { describe, expect, it } from 'vitest';
import { calepiner } from '../../bom/calepinage';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import type { Haunch } from '../../build/types';
import { contourJarret } from '../../geometry/jarret';
import { decimal } from '../../math/nombre';
import { distance, dot, length, sub, type Vec3 } from '../../math/vec3';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';
import { destinataires } from '../postes';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';

/**
 * PLAN DE DÉCOUPE DES JARRETS.
 *
 * ⚠ Il n'existait pas : la liste de débit donnait douze jarrets de 1 588 mm, et
 * aucune planche ne disait comment les tracer dans leur profil.
 */

type Texte = Extract<DrawEntity, { kind: 'texte' }>;
type Polyligne = Extract<DrawEntity, { kind: 'polyligne' }>;

const textes = (s: Sheet): Texte[] => s.scene.entities.filter((e): e is Texte => e.kind === 'texte');
const ecrits = (s: Sheet): string[] => textes(s).map((t) => t.texte.replace(/\s/g, ' '));
/** Triangles tracés au trait fort : le jarret coté, puis les deux jarrets tête-bêche. */
const triangles = (s: Sheet): (readonly Pt[])[] =>
  s.scene.entities.filter((e): e is Polyligne => e.kind === 'polyligne' && e.fermee && e.layer === 'contour' && e.points.length === 3).map((e) => e.points);
/** Valeur écrite en face d'une rubrique de la fiche. */
const rubrique = (s: Sheet, nom: string): string | undefined => {
  const titre = textes(s).find((t) => t.texte === `${nom} :`);
  return titre && textes(s).find((t) => t !== titre && Math.abs(t.at.y - titre.at.y) < 0.1 && t.at.x > titre.at.x)?.texte;
};
/** Angle au sommet `a`, vers `b` et `c` (degrés), mesuré dans l'espace. */
const angle = (a: Vec3, b: Vec3, c: Vec3): number =>
  (Math.acos(dot(sub(b, a), sub(c, a)) / (length(sub(b, a)) * length(sub(c, a)))) * 180) / Math.PI;
const cotes = (t: readonly Pt[]): number[] =>
  t.map((p, i) => Math.hypot((t[(i + 1) % 3] as Pt).x - p.x, (t[(i + 1) % 3] as Pt).y - p.y)).sort((a, b) => a - b);

describe('plan de découpe des jarrets', () => {
  let avecJarrets = 0;
  for (const g of TEMPLATES) {
    const p = g.build();
    const model = buildProject(p);
    const lots = new Map<string, Haunch[]>();
    for (const h of model.haunches) lots.set(h.mark, [...(lots.get(h.mark) ?? []), h]);
    if (lots.size === 0) continue;
    avecJarrets += 1;

    describe(g.id, () => {
      const dossier = buildSheets(model, p, buildBom(p, model));
      const planche = (mark: string): Sheet => dossier.find((s) => s.id === `debit-${mark}`) as Sheet;

      it('donne une planche à chaque repère, et le nombre à découper', () => {
        const debits = dossier.filter((s) => /^debit-JA/.test(s.id));
        expect(debits.map((s) => s.id)).toEqual([...lots.keys()].map((m) => `debit-${m}`));
        for (const [mark, jarrets] of lots) {
          expect(planche(mark).kind, mark).toBe('debit');
          // Sans trou ni fichier machine : la perceuse n'a rien à en faire.
          expect(destinataires(planche(mark)), mark).toEqual(['debit']);
          expect(rubrique(planche(mark), 'Quantité'), mark).toBe(`${jarrets.length}`);
        }
      });

      it('écrit les longueurs et les angles du jarret posé', () => {
        for (const [mark, [h]] of lots) {
          const { haut, bas, pointe } = contourJarret(h as Haunch);
          const mm = (a: Vec3, b: Vec3): string => String(Math.round(distance(a, b)));
          const t = ecrits(planche(mark));
          expect(t, `${mark} semelle`).toContain(mm(bas, pointe));
          expect(t, `${mark} rive`).toContain(mm(haut, pointe));
          expect(rubrique(planche(mark), 'Racine'), mark).toBe(`${mm(haut, bas)} mm, à ${decimal(angle(bas, haut, pointe), 1)}° de la semelle`);
          expect(t, `${mark} racine`).toContain(`${decimal(angle(bas, haut, pointe), 1)}°`);
          expect(t, `${mark} pointe`).toContain(`${decimal(angle(pointe, haut, bas), 1)}°`);
        }
      });

      it('trace le jarret à l’échelle du cartouche', () => {
        for (const [mark, [h]] of lots) {
          const s = planche(mark);
          const { haut, bas, pointe } = contourJarret(h as Haunch);
          const vrais = [distance(haut, bas), distance(bas, pointe), distance(pointe, haut)].sort((a, b) => a - b);
          const traces = cotes(triangles(s)[0] as readonly Pt[]).map((c) => c * s.echelle);
          for (const [i, v] of vrais.entries()) expect(traces[i], mark).toBeCloseTo(v, 3);
        }
      });

      it('montre comment le découper dans la longueur commandée', () => {
        const coupes = calepiner(model, p.atelier).flatMap((c) => [...c.schemas.flatMap((x) => x.coupes), ...c.aLongueur]);
        for (const mark of lots.keys()) {
          const paire = coupes.find((c) => c.mark === mark && c.jarrets === 2);
          const [, A, B] = triangles(planche(mark));
          expect(paire && A && B, mark).toBeTruthy();
          const longueur = Math.round(paire?.longueur ?? 0);
          expect(ecrits(planche(mark)).some((t) => new RegExp(`^DEUX JARRETS TÊTE-BÊCHE DANS ${longueur} mm — 1:\\d+$`).test(t)), mark).toBe(true);
          // Deux fois la même pièce, l'une tournée d'un demi-tour.
          const [a, b] = [A as readonly Pt[], B as readonly Pt[]];
          expect(cotes(b).map((c) => c.toFixed(6)), mark).toEqual(cotes(a).map((c) => c.toFixed(6)));
          const centre = (t: readonly Pt[]) => ({ x: (Math.min(...t.map((q) => q.x)) + Math.max(...t.map((q) => q.x))) / 2, y: (Math.min(...t.map((q) => q.y)) + Math.max(...t.map((q) => q.y))) / 2 });
          expect(centre(b).y, mark).toBeGreaterThan(centre(a).y);
        }
      });
    });
  }

  it('a regardé des exemples à jarrets', () => {
    expect(avecJarrets).toBeGreaterThanOrEqual(4);
  });
});
