import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../defaults';
import { rafterLength, ridgeY, type GridParams } from '../grid';
import type { ProjectParams } from '../project';
import type { PurlinParams } from '../secondary';
import { panneFaitiere, versantsDePannes } from '../versants';

/**
 * CE QUE CHAQUE PANNE PORTE DE COUVERTURE.
 *
 * ⚠ Une panne porte du milieu d'un intervalle au milieu du suivant. Aucun mètre carré de
 * toiture ne doit rester à personne : c'est le contrôle qui revient dans chaque cas.
 */

const projet = (grid: Partial<GridParams>, pannes: Partial<PurlinParams> = {}): ProjectParams => ({
  ...DEFAULT_PROJECT,
  grid: { ...DEFAULT_PROJECT.grid, ...grid },
  secondary: { ...DEFAULT_PROJECT.secondary, purlins: { ...DEFAULT_PROJECT.secondary.purlins, ...pannes } },
});

describe('versants et pannes', () => {
  it('toit symétrique : deux versants pareils, une panne tous les entraxes', () => {
    const p = projet({});
    const [g, d] = versantsDePannes(p);
    expect(g?.cote).toBe('gauche');
    expect(d?.cote).toBe('droite');
    expect(g?.intervalles).toBe(6);
    expect(g?.entraxe).toBeCloseTo(rafterLength(p.grid, 'gauche') / 6, 9);
    expect(g?.pannes).toHaveLength(7);
    expect(g?.bande).toBeCloseTo(g?.entraxe as number, 9);
    expect(d?.bande).toBeCloseTo(g?.bande as number, 9);
    expect(d?.alpha).toBeCloseTo(g?.alpha as number, 12);
  });

  it('toit dissymétrique : chaque versant a sa pente, sa longueur et son entraxe', () => {
    const p = projet({ asymmetric: true, slope: 10, slopeRight: 30 }, { mode: 'nombre', count: 6 });
    const [g, d] = versantsDePannes(p);
    expect(g?.alpha).toBeCloseTo(Math.atan(0.1), 9);
    expect(d?.alpha).toBeCloseTo(Math.atan(0.3), 9);
    // Faîtage aux trois quarts de la portée : 15 m d'un côté, 5 m de l'autre, six intervalles de chaque.
    expect(ridgeY(p.grid)).toBeCloseTo(15_000, 6);
    expect(g?.entraxe).toBeCloseTo(15_000 / Math.cos(Math.atan(0.1)) / 6, 6);
    expect(d?.entraxe).toBeCloseTo(5000 / Math.cos(Math.atan(0.3)) / 6, 6);
  });

  it('toit à une pente : un seul versant, du bas au haut', () => {
    const p = projet({ roofType: 'monopente' });
    const l = versantsDePannes(p);
    expect(l).toHaveLength(1);
    expect(l[0]?.intervalles).toBe(12);
    // En haut, rien ne suit : la dernière panne porte un demi-intervalle, comme la première.
    const pannes = l[0]?.pannes ?? [];
    expect(pannes[0]?.largeur).toBeCloseTo((l[0]?.entraxe as number) / 2, 6);
    expect(pannes[12]?.largeur).toBeCloseTo((l[0]?.entraxe as number) / 2, 6);
  });

  it('chaque mètre carré de couverture est porté par une panne, sablière et faîtière posées ou non', () => {
    for (const roofType of ['bipente', 'monopente'] as const) {
      for (const eavePurlin of [true, false]) {
        for (const ridgePurlin of [true, false]) {
          const p = projet({ roofType, asymmetric: true, slope: 8, slopeRight: 20 }, { eavePurlin, ridgePurlin });
          for (const v of versantsDePannes(p)) {
            expect(v.pannes.reduce((t, x) => t + x.largeur, 0), `${roofType} ${v.cote}`).toBeCloseTo(rafterLength(p.grid, v.cote), 6);
          }
        }
      }
    }
  });

  it('sans faîtière, la dernière panne de chaque versant porte jusqu’au faîtage', () => {
    const [g] = versantsDePannes(projet({}, { ridgePurlin: false }));
    expect(g?.pannes).toHaveLength(6);
    expect(g?.bande).toBeCloseTo(1.5 * (g?.entraxe as number), 6);
  });

  it('la faîtière est à cheval : un demi-entraxe de chaque versant, droite sous un toit symétrique', () => {
    const p = projet({});
    const [g] = versantsDePannes(p);
    const f = panneFaitiere(p);
    expect(f?.alpha).toBeCloseTo(0, 12);
    expect(f?.versants.map((v) => v.largeur)).toEqual([expect.closeTo((g?.entraxe as number) / 2, 6), expect.closeTo((g?.entraxe as number) / 2, 6)]);
  });

  it('sous un toit dissymétrique, elle penche de la demi-différence des pentes', () => {
    const p = projet({ asymmetric: true, slope: 10, slopeRight: 30 }, { mode: 'nombre', count: 6 });
    const f = panneFaitiere(p);
    expect(f?.alpha).toBeCloseTo((Math.atan(0.3) - Math.atan(0.1)) / 2, 12);
    // Faîtage à 15 m : du milieu du dernier intervalle de gauche, 2,50 m, au milieu du premier de droite, 0,83 m.
    expect(f?.versants.map((v) => [Math.round(v.de), Math.round(v.a)])).toEqual([[13_750, 15_000], [15_000, 15_833 - 416]]);
    expect(f?.versants.map((v) => v.alpha)).toEqual([expect.closeTo(Math.atan(0.1), 12), expect.closeTo(Math.atan(0.3), 12)]);
  });

  it('un toit à une pente, ou sans panne au faîtage, n’en a pas', () => {
    expect(panneFaitiere(projet({ roofType: 'monopente' }))).toBeNull();
    expect(panneFaitiere(projet({}, { ridgePurlin: false }))).toBeNull();
  });
});
