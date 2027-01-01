import { describe, expect, it } from 'vitest';
import { cross, distance, dot, EX, EY, EZ, normalize, v3 } from '../../math/vec3';
import { dansPlan, planDeFace, planDuBatiment, planQuiFaitFace, projeterSurPlan } from '../plan';
import { auCompteRond, pasDe, surLaDroite, surLePlan } from '../visee';

const O = v3(0, 0, 0);

describe('plan de travail', () => {
  it('est toujours un repère direct', () => {
    for (const p of [planDuBatiment('horizontal', O), planDuBatiment('portique', O), planDuBatiment('longpan', O), planDeFace(O, v3(0.3, -0.8, 0.5)), planDeFace(O, v3(0, 0, -1)), planDeFace(O, v3(0, 0, 1), EY), planDeFace(O, EX, v3(0, 0.6, 0.8))]) {
      expect(distance(cross(p.u, p.v), p.n)).toBeLessThan(1e-9);
      expect(dot(p.u, p.v)).toBeCloseTo(0, 9);
    }
  });

  it('est celui que l’on regarde le plus de face', () => {
    expect(planQuiFaitFace(v3(0.9, 0.2, 0.3), O).sorte).toBe('portique');
    expect(planQuiFaitFace(v3(0.2, -0.9, 0.3), O).sorte).toBe('longpan');
    expect(planQuiFaitFace(v3(0.3, -0.3, 0.9), O).sorte).toBe('horizontal');
  });

  it('suit l’axe de la pièce si la face le contient, l’horizontale sinon ; et monte', () => {
    const pente = normalize(v3(0, 1, 0.2));
    const p = planDeFace(O, EX, pente);
    expect(Math.abs(dot(p.u, pente))).toBeCloseTo(1, 9);
    expect(p.v.z).toBeGreaterThan(0);
    const q = planDeFace(O, EX, EX);
    expect(Math.abs(q.u.z)).toBeLessThan(1e-9);
    expect(q.v.z).toBeCloseTo(1, 9);
  });

  it('lit un déplacement dans ses deux axes, et y ramène un point', () => {
    const p = planDuBatiment('portique', v3(5000, 0, 0));
    expect(dansPlan(p, 100, 250)).toEqual(v3(0, 100, 250));
    expect(projeterSurPlan(p, v3(1234, 10, 20))).toEqual(v3(5000, 10, 20));
  });
});

describe('visée', () => {
  it('donne le point d’une droite le plus proche du regard', () => {
    // On regarde vers −Z depuis (300, 40, 1000) : sur l'axe X, c'est x = 300.
    const q = surLaDroite({ o: v3(300, 40, 1000), d: v3(0, 0, -1) }, O, EX);
    expect(q && distance(q, v3(300, 0, 0))).toBeLessThan(1e-9);
    // Dans l'axe du regard, la droite n'est qu'un point : on n'y lit rien.
    expect(surLaDroite({ o: v3(300, 40, 1000), d: v3(0, 0, -1) }, O, EZ)).toBeNull();
  });

  it('perce un plan devant soi, jamais derrière ni de profil', () => {
    const r = { o: v3(0, 0, 1000), d: normalize(v3(1, 0, -1)) };
    const q = surLePlan(r, O, EZ);
    expect(q && distance(q, v3(1000, 0, 0))).toBeLessThan(1e-9);
    expect(surLePlan(r, v3(0, 0, 2000), EZ)).toBeNull();
    expect(surLePlan({ o: v3(0, 0, 1000), d: EX }, O, EZ)).toBeNull();
  });

  it('arrondit une longueur à ce que l’écran sait montrer', () => {
    expect([0.02, 0.3, 0.7, 3, 7, 40, 80, 300, 700, 5000].map(pasDe)).toEqual([0.1, 0.5, 1, 5, 10, 50, 100, 500, 1000, 1000]);
    const q = auCompteRond(O, v3(0, 1234, 0), 50);
    expect(q.y).toBeCloseTo(1250, 9);
    expect(auCompteRond(v3(10, 0, 0), v3(12, 0, 0), 50)).toEqual(v3(10, 0, 0));
  });
});
