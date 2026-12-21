import { describe, expect, it } from 'vitest';
import { getProfile } from '../../../core/catalog/index';
import { sectionOutline } from '../../../core/geometry/section';
import { aireDe, areteVive, cycleDe, rogner, trianguler, type Region } from '../region';

const profil = (id: string): Region => {
  const s = sectionOutline(getProfile(id), 5);
  return { exterieur: cycleDe(s.outer), vides: s.holes.map((h) => cycleDe(h)) };
};
const carre = (c: number): Region => ({
  exterieur: cycleDe([
    { y: -c, z: -c },
    { y: c, z: -c },
    { y: c, z: c },
    { y: -c, z: c },
  ]),
  vides: [],
});

describe('région plane', () => {
  it('coupe un carré en deux moitiés, de l’aire attendue', () => {
    const [bas, ...rien] = rogner(carre(10), { y: 0, z: 1 }, 4);
    expect(rien).toHaveLength(0);
    expect(aireDe(bas as Region)).toBeCloseTo(20 * 14, 6);
  });

  it('partage l’aire entre les deux côtés d’une même droite, sur tout profil et sous tout angle', () => {
    for (const id of ['IPE 400', 'UPN 200', 'L 60x60x6', 'CHS 60.3x4', 'SHS 50x50x3']) {
      const r = profil(id);
      const total = aireDe(r);
      for (let k = 0; k < 12; k++) {
        const a = (k * Math.PI) / 6 + 0.13;
        const n = { y: Math.cos(a), z: Math.sin(a) };
        for (const d of [-25, 0, 11]) {
          const avant = rogner(r, n, d).reduce((s, x) => s + aireDe(x), 0);
          const apres = rogner(r, { y: -n.y, z: -n.z }, -d).reduce((s, x) => s + aireDe(x), 0);
          expect(avant + apres, `${id}, ${k}, ${d}`).toBeCloseTo(total, 4);
        }
      }
    }
  });

  it('sépare un tube fendu en deux joues', () => {
    const joues = rogner(profil('CHS 60.3x4'), { y: 1, z: 0 }, -5);
    expect(joues).toHaveLength(1);
    expect(joues[0]?.vides).toHaveLength(0);
  });

  it('coupe un I au ras de l’âme en laissant deux semelles', () => {
    // À y = 20 mm, au-delà de l'âme et du congé : il ne reste que les ailes.
    const ailes = rogner(profil('IPE 400'), { y: -1, z: 0 }, -40);
    expect(ailes).toHaveLength(2);
  });

  it('triangule sans perdre d’aire et tourne ses faces dans le même sens', () => {
    for (const id of ['IPE 300', 'CHS 60.3x4', 'SHS 50x50x3']) {
      const r = profil(id);
      const { points, faces } = trianguler(r);
      let s = 0;
      for (const f of faces) {
        const [a, b, c] = f.map((i) => points[i]) as [{ y: number; z: number }, { y: number; z: number }, { y: number; z: number }];
        const t = ((b.y - a.y) * (c.z - a.z) - (c.y - a.y) * (b.z - a.z)) / 2;
        expect(t).toBeGreaterThanOrEqual(0);
        s += t;
      }
      expect(s).toBeCloseTo(aireDe(r), 4);
    }
  });

  it('garde les plats plats : la normale du congé ne déborde pas sur l’âme', () => {
    const ame = profil('IPE 400').exterieur.filter((c) => Math.abs(c.b.z - c.a.z) > 200);
    expect(ame).toHaveLength(2);
    for (const c of ame) {
      expect(Math.abs(c.na.y)).toBeCloseTo(1, 9);
      expect(Math.abs(c.nb.y)).toBeCloseTo(1, 9);
    }
  });

  it('ne voit d’arêtes vives qu’aux huit angles des semelles d’un I', () => {
    const c = profil('IPE 400').exterieur;
    const vives = c.filter((x, i) => areteVive(c[(i + c.length - 1) % c.length] as (typeof c)[number], x));
    expect(vives).toHaveLength(8);
  });
});
