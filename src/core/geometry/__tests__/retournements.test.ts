import { describe, expect, it } from 'vitest';
import { getProfile, PROFILES } from '../../catalog/index';
import type { Profile } from '../../catalog/types';
import { add, cross, dot, normalize, scale, v3, type Vec3 } from '../../math/vec3';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../member';
import { notch } from '../notches';
import { aLEndroit, retournementsDe, type Retournement } from '../retournements';
import { sectionOutline, type Pt2 } from '../section';

/**
 * Une barre se retourne sur l'établi. Deux pièces qui se superposent une fois
 * retournées sont la même ; deux pièces dont l'une est le reflet de l'autre ne le
 * sont pas. Tout le repérage tient à cette différence.
 */

const image = (r: Retournement, q: Pt2): Pt2 => ({ y: r.ky * (r.echange ? q.z : q.y), z: r.kz * (r.echange ? q.y : q.z) });

/** Déterminant de la transformation (s, y, z) : +1 pour un mouvement, −1 pour un reflet. */
const chiralite = (r: Retournement): number => r.sens * r.ky * r.kz * (r.echange ? -1 : 1);

function laisseEnPlace(p: Profile, r: Retournement): boolean {
  const contour = sectionOutline(p, 1).outer;
  return contour.every((q) => {
    const i = image(r, q);
    return contour.some((x) => Math.hypot(x.y - i.y, x.z - i.z) < 1e-6);
  });
}

const TOUS: Retournement[] = ([1, -1] as const).flatMap((sens) =>
  [false, true].flatMap((echange) => ([1, -1] as const).flatMap((ky) => ([1, -1] as const).map((kz) => ({ sens, echange, ky, kz })))),
);
const cle = (r: Retournement): string => `${r.sens} ${r.echange} ${r.ky} ${r.kz}`;

describe('retournements d’une barre', () => {
  it('sont exactement les mouvements qui remettent le profil dans son gabarit', () => {
    /*
     * Cherchés ici à l'aveugle sur le contour même : seize candidats, dont on
     * garde ceux qui sont des mouvements et qui laissent la section en place. Un
     * de trop réunirait la cornière gauche et la droite ; un de moins donnerait
     * deux repères à une seule pièce.
     */
    for (const p of PROFILES) {
      const attendus = TOUS.filter((r) => chiralite(r) === 1 && laisseEnPlace(p, r));
      expect(retournementsDe(p).map(cle).sort(), p.id).toEqual(attendus.map(cle).sort());
    }
  });

  it('comptent quatre pour un I, deux pour un U, un pour une cornière à ailes inégales', () => {
    expect(retournementsDe(getProfile('IPE 240'))).toHaveLength(4);
    expect(retournementsDe(getProfile('UPE 160'))).toHaveLength(2);
    expect(retournementsDe(getProfile('L 100x50x8'))).toHaveLength(1);
    // Ailes égales : bout pour bout, en échangeant les ailes.
    expect(retournementsDe(getProfile('L 80x80x8'))).toHaveLength(2);
    expect(retournementsDe(getProfile('SHS 100x100x5'))).toHaveLength(8);
  });
});

/** Barre inclinée quelconque, biaise aux deux bouts, percée, grugée et fendue d'un seul côté. */
function barreEnMiroir(profileId: string): Member {
  const start = v3(1000, 2000, 3000);
  const end = v3(1800, 2900, 4700);
  const ax = normalize(v3(800, 900, 1700));
  return {
    id: 'b',
    role: 'diagonale',
    profileId,
    grade: 'S235',
    start,
    end,
    up: v3(0, 0, 1),
    mirrored: true,
    cutStart: { point: add(start, scale(ax, 12)), normal: normalize(add(scale(ax, -1), v3(0.1, 0.25, 0))) },
    cutEnd: { point: add(end, scale(ax, -30)), normal: normalize(add(ax, v3(0, -0.2, 0.3))) },
    holes: [
      { s: 60, at: { y: -10, z: 22 }, d: 18, through: 'y', part: 'aile', from: 'a' },
      { s: 400, at: { y: 20, z: -14 }, d: 14, through: 'z', part: 'aile', from: 'b' },
    ],
    notches: [notch(0, 80, 15, 'sup', 'essai')],
    fentes: [{ about: 'origine', longueur: 90, largeur: 12 }],
    porteur: null,
    mark: '',
    assemblage: '',
    position: '',
  };
}

const abouts = (m: Member): Vec3[] => {
  const f = memberFrame(m);
  return sectionOutline(getProfile(m.profileId), 1).outer.flatMap((q) =>
    [m.cutStart, m.cutEnd].map((c) => sectionPointAt(f, m.start, fibreAbscissa(f, m.start, c, q), q)),
  );
};
const ecrire = (l: readonly Vec3[]): string[] => l.map((q) => `${q.x.toFixed(6)} ${q.y.toFixed(6)} ${q.z.toFixed(6)}`).sort();
const droite = (m: Member): number => {
  const f = memberFrame(m);
  return dot(cross(f.ax, f.ay), f.az);
};

describe('une barre décrite en miroir, remise à l’endroit', () => {
  const m = barreEnMiroir('L 100x50x8');
  const e = aLEndroit(m);
  const f = memberFrame(m);
  const g = memberFrame(e);

  it('se lit dans un repère direct', () => {
    expect(droite(m)).toBeCloseTo(-1, 9);
    expect(droite(e)).toBeCloseTo(1, 9);
    expect(e.mirrored).toBe(false);
  });

  it('reste la même pièce d’acier, au même endroit', () => {
    expect(ecrire(abouts(e))).toEqual(ecrire(abouts(m)));
  });

  it('garde ses trous à leur place', () => {
    const trous = (x: Member, r: typeof f): Vec3[] => x.holes.map((h) => sectionPointAt(r, x.start, h.s, h.at));
    expect(ecrire(trous(e, g))).toEqual(ecrire(trous(m, f)));
    // Le perçage traverse toujours la même aile.
    expect(e.holes.map((h) => `${h.d} ${h.through}`).sort()).toEqual(m.holes.map((h) => `${h.d} ${h.through}`).sort());
  });

  it('garde ses grugeages et ses fentes au bon bout', () => {
    const n = m.notches[0]!;
    const k = e.notches[0]!;
    const sur = (x: Member, r: typeof f, s: number): Vec3 => sectionPointAt(r, x.start, s, { y: 0, z: 0 });
    expect(ecrire([sur(e, g, k.s0), sur(e, g, k.s1)])).toEqual(ecrire([sur(m, f, n.s0), sur(m, f, n.s1)]));
    expect(k.s0).toBeLessThan(k.s1);
    expect([k.side, k.depth]).toEqual([n.side, n.depth]);
    expect(e.fentes).toEqual([{ about: 'extremite', longueur: 90, largeur: 12 }]);
  });

  it('ne touche pas une barre déjà à l’endroit', () => {
    const droit = { ...m, mirrored: false };
    expect(aLEndroit(droit)).toBe(droit);
  });
});
