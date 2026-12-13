import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { cutLengths, fibreAbscissa, memberFrame, memberMassKg, type Member } from '../../geometry/member';
import type { Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { FreeMember, ProjectParams } from '../../model/project';
import { buildProject } from '../buildProject';
import { JEU_GRUGEAGE } from '../grugeages';

/**
 * GRUGEAGES DES BARRES LIBRES.
 *
 * Poutre porteuse IPE 300 selon Y, dessus à 3150. Les solives arrivent selon X
 * et s'arrêtent sur son axe, comme l'utilisateur les trace.
 * IPE 300 : b 150, tw 7,1, tf 10,7, r 15 — zone des semelles à 150 − 25,7 = 124,3
 * de l'axe.
 */

const barre = (id: string, profile: string, start: Vec3, end: Vec3, rotation = 0): FreeMember => ({
  id,
  profile,
  grade: 'S275' as FreeMember['grade'],
  start,
  end,
  rotation,
  label: id,
});

const PORTEUSE = barre('P', 'IPE 300', { x: 1000, y: 0, z: 3000 }, { x: 1000, y: 6000, z: 3000 });

function modele(...libres: FreeMember[]): Map<string, Member> {
  const p: ProjectParams = { ...DEFAULT_PROJECT, freeMembers: [PORTEUSE, ...libres] };
  return new Map(buildProject(p).members.map((m) => [m.id, m]));
}

const debutDuMetal = (m: Member): number => fibreAbscissa(memberFrame(m), m.start, m.cutStart, { y: 0, z: 0 });
const finDuMetal = (m: Member): number => fibreAbscissa(memberFrame(m), m.start, m.cutEnd, { y: 0, z: 0 });

const FACE = 7.1 / 2 + JEU_GRUGEAGE;

describe('solive à fleur de dessus', () => {
  // IPE 200 dessus à 3150 : axe à 3050.
  const s = modele(barre('S', 'IPE 200', { x: 1000, y: 3000, z: 3050 }, { x: 5000, y: 3000, z: 3050 })).get('LIBRE-S') as Member;

  it('arrête l’about à la face de l’âme porteuse, jeu compris', () => {
    expect(debutDuMetal(s)).toBeCloseTo(FACE, 6);
    expect(cutLengths(s).axis).toBeCloseTo(4000 - FACE, 6);
  });

  it('grugue la semelle supérieure : profondeur semelle + congé, longueur jusqu’au-delà du bord de semelle', () => {
    expect(s.notches).toHaveLength(1);
    const n = s.notches[0]!;
    expect(n.side).toBe('sup');
    // Dépassement 150 − 124,3 = 25,7 → 30 au 5 mm.
    expect(n.depth).toBe(30);
    expect(n.s0).toBeCloseTo(FACE, 6);
    // Jusqu'à 75 + 10 de l'axe porteur : 85 − 13,55 = 71,45 → 75.
    expect(n.s1 - n.s0).toBe(75);
    expect(n.s0 + (n.s1 - n.s0)).toBeGreaterThanOrEqual(150 / 2 + JEU_GRUGEAGE);
    expect(n.reason).toMatch(/P/);
  });

  it('laisse l’about libre tel qu’il a été tracé', () => {
    expect(finDuMetal(s)).toBeCloseTo(4000, 6);
  });

  it('allège la pièce de la matière grugée', () => {
    const plein = { ...s, notches: [] };
    expect(memberMassKg(s)).toBeLessThan(memberMassKg(plein));
  });

  it('ne grugue pas la porteuse', () => {
    const m = modele(barre('S', 'IPE 200', { x: 1000, y: 3000, z: 3050 }, { x: 5000, y: 3000, z: 3050 }));
    expect(m.get('LIBRE-P')?.notches).toHaveLength(0);
  });
});

describe('cas de pose', () => {
  it('grugue les deux semelles d’une solive de même hauteur que la porteuse', () => {
    const s = modele(barre('S', 'IPE 300', { x: 1000, y: 3000, z: 3000 }, { x: 4000, y: 3000, z: 3000 })).get('LIBRE-S') as Member;
    expect(s.notches.map((n) => n.side).sort()).toEqual(['inf', 'sup']);
    for (const n of s.notches) expect(n.depth).toBe(30);
  });

  it('grugue au bon about quand la solive est tracée vers la porteuse', () => {
    const s = modele(barre('S', 'IPE 200', { x: 5000, y: 3000, z: 3050 }, { x: 1000, y: 3000, z: 3050 })).get('LIBRE-S') as Member;
    expect(finDuMetal(s)).toBeCloseTo(4000 - FACE, 6);
    expect(s.notches).toHaveLength(1);
    expect(s.notches[0]!.s1).toBeCloseTo(4000 - FACE, 6);
    expect(s.notches[0]!.side).toBe('sup');
  });

  it('suit le retournement du profil : une solive tournée de 180° est grugée sur sa fibre « inf »', () => {
    const s = modele(barre('S', 'IPE 200', { x: 1000, y: 3000, z: 3050 }, { x: 5000, y: 3000, z: 3050 }, 180)).get('LIBRE-S') as Member;
    expect(s.notches.map((n) => n.side)).toEqual(['inf']);
  });

  it('ne grugue rien quand la solive passe sous la zone des semelles, mais l’éboute', () => {
    // Dessus à 3110 : 110 < 124,3.
    const s = modele(barre('S', 'IPE 200', { x: 1000, y: 3000, z: 3010 }, { x: 5000, y: 3000, z: 3010 })).get('LIBRE-S') as Member;
    expect(s.notches).toHaveLength(0);
    expect(debutDuMetal(s)).toBeCloseTo(FACE, 6);
  });

  it('grugue le dessous d’une solive arrivant à fleur de la semelle inférieure', () => {
    const s = modele(barre('S', 'IPE 200', { x: 1000, y: 3000, z: 2950 }, { x: 5000, y: 3000, z: 2950 })).get('LIBRE-S') as Member;
    expect(s.notches.map((n) => n.side)).toEqual(['inf']);
  });

  it('ne rallonge pas une solive arrêtée sous la semelle porteuse, près de son bord', () => {
    const s = modele(barre('S', 'IPE 200', { x: 1070, y: 3000, z: 3050 }, { x: 5000, y: 3000, z: 3050 })).get('LIBRE-S') as Member;
    expect(debutDuMetal(s)).toBeCloseTo(0, 6);
    // Bord à 75, about à 70 : 5 mm sous la semelle et 10 de jeu à dégager.
    expect(s.notches[0]!.s1 - s.notches[0]!.s0).toBe(15);
  });

  it('ignore un about posé hors de la porteuse', () => {
    const s = modele(barre('S', 'IPE 200', { x: 1080, y: 3000, z: 3050 }, { x: 5000, y: 3000, z: 3050 })).get('LIBRE-S') as Member;
    expect(s.notches).toHaveLength(0);
    expect(debutDuMetal(s)).toBeCloseTo(0, 6);
  });

  it('laisse intacte une barre biaise, une porteuse en U ou une barre tubulaire', () => {
    const biaise = modele(barre('S', 'IPE 200', { x: 1000, y: 3000, z: 3050 }, { x: 5000, y: 4000, z: 3050 })).get('LIBRE-S') as Member;
    expect(biaise.notches).toHaveLength(0);
    expect(debutDuMetal(biaise)).toBeCloseTo(0, 6);

    const p: ProjectParams = {
      ...DEFAULT_PROJECT,
      freeMembers: [
        { ...PORTEUSE, profile: 'UPE 300' },
        barre('S', 'IPE 200', { x: 1000, y: 3000, z: 3050 }, { x: 5000, y: 3000, z: 3050 }),
      ],
    };
    const surU = buildProject(p).members.find((m) => m.id === 'LIBRE-S') as Member;
    expect(surU.notches).toHaveLength(0);

    const tube = modele(barre('S', 'CHS 114.3x5', { x: 1000, y: 3000, z: 3050 }, { x: 5000, y: 3000, z: 3050 })).get('LIBRE-S') as Member;
    expect(tube.notches).toHaveLength(0);
  });

  it('ne grugue jamais plus de la demi-hauteur de la solive', () => {
    for (const z of [2900, 2950, 3000, 3050, 3100, 3150]) {
      const s = modele(barre('S', 'IPE 200', { x: 1000, y: 3000, z }, { x: 5000, y: 3000, z })).get('LIBRE-S') as Member;
      for (const n of s.notches) expect(n.depth).toBeLessThan(getProfile('IPE 200').h / 2);
    }
  });
});

describe('repérage', () => {
  it('distingue une solive grugée d’une solive identique non grugée', () => {
    const m = modele(
      barre('S', 'IPE 200', { x: 1000, y: 3000, z: 3050 }, { x: 5000, y: 3000, z: 3050 }),
      // Même longueur de débit, posée à l'écart de toute porteuse.
      barre('T', 'IPE 200', { x: 20000, y: 3000, z: 9000 }, { x: 20000 + 4000 - FACE, y: 3000, z: 9000 }),
    );
    expect(Math.round(cutLengths(m.get('LIBRE-S')!).axis)).toBe(Math.round(cutLengths(m.get('LIBRE-T')!).axis));
    expect(m.get('LIBRE-T')!.notches).toHaveLength(0);
    expect(m.get('LIBRE-S')!.mark).not.toBe(m.get('LIBRE-T')!.mark);
  });
});
