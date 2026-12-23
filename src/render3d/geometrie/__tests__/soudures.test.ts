import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../core/build/buildProject';
import { metalDeLaBarre, metalDeLaTole } from '../../../core/build/connections/enLAir';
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

const modeles = [DEFAULT_PROJECT, ...TEMPLATES.map((t) => t.build())].map((p) => ({ m: buildProject(p) }));

/** Sommet d'une forme, posé dans le bâtiment. */
const poser = (o: Pose, x: number, y: number, z: number): Vec3 => ({
  x: o.o.x + o.x.x * x + o.y.x * y + o.z.x * z,
  y: o.o.y + o.x.y * x + o.y.y * y + o.z.y * z,
  z: o.o.z + o.x.z * x + o.y.z * y + o.z.z * z,
});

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

  it('sont posés dans un repère direct', () => {
    for (const { m } of modeles) {
      for (const { cle, pose } of cordonsDe(m)) {
        const { x, y, z } = pose;
        const det = x.x * (y.y * z.z - y.z * z.y) - x.y * (y.x * z.z - y.z * z.x) + x.z * (y.x * z.y - y.y * z.x);
        expect(det, cle).toBeCloseTo(1, 9);
      }
    }
  });

  it('touchent les deux pièces qu’ils assemblent', () => {
    /*
     * ⚠ Se tromper d'about pose le cordon à l'autre bout de la barre, et se tromper d'aile
     * au bout de la cornière qui n'est soudée à rien : la platine des consoles et les
     * équerres d'angle montraient ainsi leur soudure en l'air.
     *
     * Restent à part les échantignolles posées sur la tête ouverte d'un poteau, où il n'y a
     * que l'âme, et sur les deux ailes dressées d'un arbalétrier en cornières.
     */
    for (const { m } of modeles) {
      const barres = new Map(m.members.map((b) => [b.id, b]));
      const toles = new Map(m.plates.map((pl) => [pl.id, pl]));
      const gorges = new Map(m.welds.map((w) => [w.id, w.throat]));
      for (const c of cordonsDe(m)) {
        const [a, b] = c.entre.map((id) => barres.get(id));
        if (b?.role === 'attache' && (a?.role === 'poteau' || a?.role === 'membrure-sup')) continue;
        // Aucun point du bourrelet n'est plus loin du métal que la largeur du bourrelet lui-même.
        const jeu = 1.7 * (gorges.get(c.soudures[0] as string) as number) + 4;
        const { positions } = c.tailler();
        const pas = 3 * Math.max(1, Math.floor(positions.length / 36));
        for (const id of c.entre) {
          const [barre, tole] = [barres.get(id), toles.get(id)];
          const metal = barre ? metalDeLaBarre(barre, jeu) : tole ? metalDeLaTole(tole, jeu) : null;
          if (!metal) continue; // un jarret : son cordon le suit par construction
          for (let i = 0; i < positions.length; i += pas) {
            const q = poser(c.pose, positions[i] as number, positions[i + 1] as number, positions[i + 2] as number);
            if (!metal(q)) expect.fail(`${c.soudures[0]} loin de ${id} (${[q.x, q.y, q.z].map(Math.round).join(', ')})`);
          }
        }
      }
    }
  });

  it('ne rend rien quand il n’y a rien à souder', () => {
    const { m } = modeles[0] as (typeof modeles)[number];
    expect(cordonsDe({ ...m, plates: [], welds: [] })).toEqual([]);
  });
});
