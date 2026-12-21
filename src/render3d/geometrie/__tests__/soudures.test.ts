import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../core/build/buildProject';
import { contourJarret } from '../../../core/build/jarret';
import { volumeDepose } from '../../../core/geometry/weld';
import type { Vec3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { TEMPLATES } from '../../../core/model/templates';
import type { Pose } from '../forme';
import { volume } from '../solide';
import { cordonsDe } from '../soudures';
import { aretesOuvertes } from './fermeture';

/**
 * CORDONS DE SOUDURE — reconstruits depuis les soudures du modèle, sans donnée
 * ajoutée : ils doivent toutes les montrer, à leur place et à leur gorge.
 */

const modeles = [DEFAULT_PROJECT, ...TEMPLATES.map((t) => t.build())].map((p) => ({ p, m: buildProject(p) }));

/** Sommet d'une forme, posé dans le bâtiment. */
const poser = (o: Pose, x: number, y: number, z: number): Vec3 => ({
  x: o.o.x + o.x.x * x + o.y.x * y + o.z.x * z,
  y: o.o.y + o.x.y * x + o.y.y * y + o.z.y * z,
  z: o.o.z + o.x.z * x + o.y.z * y + o.z.z * z,
});
const ecart = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

describe('cordons de soudure', () => {
  it('montrent chaque soudure du modèle, treillis compris', () => {
    // Un cordon que nulle règle ne saurait placer se voit ici, au lieu de manquer à l'écran.
    for (const { m } of modeles) {
      expect(new Set(cordonsDe(m).flatMap((c) => c.soudures))).toEqual(new Set(m.welds.map((w) => w.id)));
    }
  });

  it('sont fermés, faces dehors', () => {
    for (const { m } of modeles) {
      const vues = new Set<string>();
      for (const c of cordonsDe(m)) {
        if (vues.has(c.cle)) continue;
        vues.add(c.cle);
        const s = c.tailler();
        expect(aretesOuvertes(s), c.cle).toBe(0);
        expect(volume(s), c.cle).toBeGreaterThan(0);
        expect(s.positions.every(Number.isFinite), c.cle).toBe(true);
      }
      // Six cents cordons, une vingtaine de formes.
      expect(vues.size).toBeLessThan(40);
    }
  });

  it('déposent le métal que compte la nomenclature, au bombé près', () => {
    for (const { m } of modeles) {
      const formes = new Map<string, number>();
      let v = 0;
      for (const c of cordonsDe(m)) {
        let x = formes.get(c.cle);
        if (x === undefined) formes.set(c.cle, (x = volume(c.tailler())));
        v += x;
      }
      const depose = m.welds.reduce((s, w) => s + volumeDepose(w), 0);
      expect(v / depose).toBeGreaterThan(0.9);
      expect(v / depose).toBeLessThan(1.4);
    }
  });

  it('se posent au contact des pièces assemblées, dans un repère direct', () => {
    /*
     * ⚠ Le cordon d'une tôle fait le tour de la section À L'ABOUT où elle se
     * trouve : se tromper d'about le poserait six mètres plus loin.
     */
    for (const { p, m } of modeles) {
      const pres = [
        ...m.plates.map((pl) => ({ o: pl.origin, r: 900 })),
        ...m.members
          .filter((b) => b.role === 'attache' || b.role === 'equerre')
          .map((b) => ({ o: { x: (b.start.x + b.end.x) / 2, y: (b.start.y + b.end.y) / 2, z: (b.start.z + b.end.z) / 2 }, r: 150 })),
        ...m.haunches.flatMap((h) => {
          const c = contourJarret(h);
          return Array.from({ length: 21 }, (_, k) => ({
            o: {
              x: c.haut.x + ((c.pointe.x - c.haut.x) * k) / 20,
              y: c.haut.y + ((c.pointe.y - c.haut.y) * k) / 20,
              z: c.haut.z + ((c.pointe.z - c.haut.z) * k) / 20,
            },
            r: 120,
          }));
        }),
      ];
      for (const c of cordonsDe(m)) {
        const { x, y, z } = c.pose;
        const det = x.x * (y.y * z.z - y.z * z.y) - x.y * (y.x * z.z - y.z * z.x) + x.z * (y.x * z.y - y.y * z.x);
        expect(det, c.cle).toBeCloseTo(1, 9);
        const s = c.tailler();
        for (const i of [0, Math.floor(s.positions.length / 6) * 3]) {
          const q = poser(c.pose, s.positions[i] as number, s.positions[i + 1] as number, s.positions[i + 2] as number);
          expect(pres.some((r) => ecart(r.o, q) < r.r), `${c.soudures[0]} (${q.x.toFixed(0)}, ${q.y.toFixed(0)}, ${q.z.toFixed(0)})`).toBe(true);
          expect(q.z).toBeLessThan(p.grid.eaveHeight + 4000);
        }
      }
    }
  });

  it('ne rend rien quand il n’y a rien à souder', () => {
    const { m } = modeles[0] as (typeof modeles)[number];
    expect(cordonsDe({ ...m, plates: [], welds: [] })).toEqual([]);
  });
});
