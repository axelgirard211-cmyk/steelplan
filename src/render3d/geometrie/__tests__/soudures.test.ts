import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../core/build/buildProject';
import { metalDeLaBarre, metalDeLaTole } from '../../../core/build/connections/enLAir';
import { plateFrame } from '../../../core/build/connections/geom';
import { piece } from '../../../core/build/retouches/__tests__/outils';
import type { StructuralModel } from '../../../core/build/types';
import { getProfile } from '../../../core/catalog/index';
import type { IProfile, LProfile } from '../../../core/catalog/types';
import { fibreAbscissa, memberFrame } from '../../../core/geometry/member';
import { volumeDepose } from '../../../core/geometry/weld';
import { dot, sub, type Vec3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { getTemplate, TEMPLATES } from '../../../core/model/templates';
import type { Pose } from '../forme';
import { volume } from '../solide';
import { cordonsDe, type Cordon } from '../soudures';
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

const sommets = ({ tailler, pose }: Cordon): Vec3[] => {
  const { positions: q } = tailler();
  return Array.from({ length: q.length / 3 }, (_, i) => poser(pose, q[3 * i] as number, q[3 * i + 1] as number, q[3 * i + 2] as number));
};
/** Tout le métal déposé autour d'une pièce, et la plus grande jambe de ses cordons. */
const depose = (m: StructuralModel, id: string): { readonly points: Vec3[]; readonly jambe: number } => ({
  points: cordonsDe(m)
    .filter((c) => c.entre[1] === id)
    .flatMap(sommets),
  jambe: Math.max(...m.welds.filter((w) => w.between[1] === id).map((w) => w.throat)) * Math.SQRT2,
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
     */
    for (const { m } of modeles) {
      const barres = new Map(m.members.map((b) => [b.id, b]));
      const toles = new Map(m.plates.map((pl) => [pl.id, pl]));
      const gorges = new Map(m.welds.map((w) => [w.id, w.throat]));
      for (const c of cordonsDe(m)) {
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

  it('sont deux au pied de chaque échantignolle, sur une traverse comme sur le plat d’un poteau', () => {
    for (const { m } of modeles) {
      const pieds = new Map(m.members.filter((x) => x.role === 'attache').map((x) => [x.id, 0]));
      for (const c of cordonsDe(m)) if (pieds.has(c.entre[1])) pieds.set(c.entre[1], (pieds.get(c.entre[1]) as number) + 1);
      expect([...pieds].filter(([, n]) => n !== 2)).toEqual([]);
    }
  });

  it('se déposent dans le poteau, sous le plat qui le ferme', () => {
    // ⚠ Un tour de profil les mettait dehors, où le plat ne déborde pas.
    const { m } = modeles[0] as (typeof modeles)[number];
    const poteau = piece(m.members, '1-PG');
    const { h, b, tf } = getProfile(poteau.profileId) as IProfile;
    const f = memberFrame(poteau);
    const { points, jambe } = depose(m, '1-PG-PF');
    const vus = points.map((p) => sub(p, poteau.start)).map((d) => ({ s: dot(d, f.ax), y: dot(d, f.ay), z: dot(d, f.az) }));
    for (const q of vus) {
      const sous = fibreAbscissa(f, poteau.start, poteau.cutEnd, q) - q.s;
      expect(sous > -0.1 && sous < 1.1 * jambe && Math.abs(q.z) < h / 2 - tf + 0.1 && Math.abs(q.y) < b / 2 + 0.1, JSON.stringify(q)).toBe(true);
    }
    // Aux quatre coins : sous les deux semelles, de chaque côté de l'âme.
    for (const y of [1, -1]) for (const z of [1, -1]) expect(vus.some((q) => q.y * y > b / 2 - 1 && q.z * z > h / 2 - tf - 0.1)).toBe(true);
  });

  it('tiennent un gousset soudé à plat par le bout de l’aile et par le fond', () => {
    const m = buildProject((getTemplate('ferme-treillis') as (typeof TEMPLATES)[number]).build());
    const c = piece(m.members, '0-MSGa');
    const { a2, t, cy, cz } = getProfile(c.profileId) as LProfile;
    const f = memberFrame(c);
    // Du dos de l'aile dressée, et du talon vers le bas.
    const vu = (q: Vec3): { x: number; d: number } => ({ x: dot(sub(q, c.start), f.ay) + cy, d: dot(sub(q, c.start), f.az) + cz });
    const g = m.plates.find((x) => x.kind === 'gousset-cv' && x.porteur === c.id && Math.abs(vu(x.origin).d - t - x.thickness / 2) < 0.01);
    if (!g) throw new Error('aucun gousset à plat sous l’aile');
    const { points, jambe } = depose(m, g.id);
    const vus = points.map(vu);
    const dans = (v: number, de: number, a: number): boolean => v >= de - 0.01 && v <= a + 0.01;
    const auBout = vus.filter((q) => dans(q.x, a2, a2 + jambe) && dans(q.d, t - jambe, t));
    const fond = vu(g.origin).x;
    const auFond = vus.filter((q) => dans(q.x, fond - jambe, fond) && dans(q.d, t, t + jambe));
    expect(auBout.length).toBeGreaterThan(0);
    expect(auFond.length).toBe(auBout.length);
    expect(auBout.length + auFond.length).toBe(vus.length);
  });

  it('tiennent le gousset d’un potelet au jarret sous lequel il monte', () => {
    // ⚠ Pris pour la racine du jarret, son cordon se voyait contre la platine du genou.
    const { frame, secondary } = DEFAULT_PROJECT;
    const m = buildProject({
      ...DEFAULT_PROJECT,
      frame: { ...frame, haunch: { ...frame.haunch, length: 2600 } },
      secondary: { ...secondary, gablePosts: { ...secondary.gablePosts, mode: 'nombre', count: 7 } },
    });
    const jarrets = new Set(m.haunches.map((h) => h.id));
    const goussets = m.plates.filter((pl) => pl.kind === 'gousset-tete' && m.welds.some((w) => w.between[1] === pl.id && jarrets.has(w.between[0])));
    expect(goussets.length).toBeGreaterThan(0);
    for (const g of goussets) {
      const { n } = plateFrame(g);
      const { points, jambe } = depose(m, g.id);
      expect(points.length).toBeGreaterThan(0);
      for (const q of points) expect(Math.abs(dot(sub(q, g.origin), n))).toBeLessThan(g.thickness / 2 + jambe + 0.01);
    }
  });

  it('ne rend rien quand il n’y a rien à souder', () => {
    const { m } = modeles[0] as (typeof modeles)[number];
    expect(cordonsDe({ ...m, plates: [], welds: [] })).toEqual([]);
  });
});
