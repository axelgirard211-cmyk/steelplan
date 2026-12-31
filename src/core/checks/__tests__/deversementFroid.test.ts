import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import type { ColdProfile } from '../../catalog/types';
import { chiLTFroid, sectorielles } from '../deversementFroid';
import { centreDeCisaillement } from '../semelleLibre';

/**
 * DÉVERSEMENT D'UN C QUE RIEN NE TIENT : montant, linteau ou traverse basse d'une ouverture.
 *
 * ⚠ Une panne et une lisse à froid sont vissées au bac, et leur semelle libre se vérifie
 * à part. Un chevêtre du même profil n'a pas de bac : le calcul de barre, qui réservait le
 * déversement aux laminés, le déclarait stable quelle que soit sa longueur.
 */

const C = getProfile('C 200x2.0') as ColdProfile;

describe('caractéristiques sectorielles (EN 1993-1-3 annexe C)', () => {
  it('U sans lèvre : la formule fermée du gauchissement et du centre de cisaillement', () => {
    const [h, b, t] = [200, 70, 2];
    const s = sectorielles([{ y: b, z: h / 2 }, { y: 0, z: h / 2 }, { y: 0, z: -h / 2 }, { y: b, z: -h / 2 }], t);
    expect(s.iw / (((h * h * b ** 3 * t) / 12) * ((2 * h + 3 * b) / (h + 6 * b)))).toBeCloseTo(1, 9);
    // Derrière l'âme, à 3b²/(h + 6b).
    expect(s.centre.y).toBeCloseTo((-3 * b * b) / (h + 6 * b), 9);
    expect(s.centre.z).toBeCloseTo(0, 9);
    expect(s.it).toBeCloseTo(((h + 2 * b) * t ** 3) / 3, 9);
  });

  it('C à lèvres : le centre de cisaillement est celui de la semelle libre', () => {
    const { h, aile: b, c, t } = C;
    const [z, y, l] = [(h - t) / 2, b - t, c - t / 2];
    const s = sectorielles([{ y, z: z - l }, { y, z }, { y: 0, z }, { y: 0, z: -z }, { y, z: -z }, { y, z: l - z }], t);
    // L'une mesure depuis l'axe de l'âme, l'autre depuis son dos.
    expect(-s.centre.y - t / 2).toBeCloseTo(centreDeCisaillement(C), 6);
  });

  it('un Z a son centre de cisaillement dans l’âme', () => {
    const [h, b, t] = [200, 70, 2];
    const s = sectorielles([{ y: b, z: h / 2 }, { y: 0, z: h / 2 }, { y: 0, z: -h / 2 }, { y: -b, z: -h / 2 }], t);
    expect(s.centre.y).toBeCloseTo(0, 9);
    expect(s.iw / (((h * h * b ** 3 * t) / 12) * ((2 * h + b) / (h + 2 * b)))).toBeCloseTo(1, 9);
  });
});

describe('χLT d’un C libre entre ses appuis (EN 1993-1-3 § 6.2.4, courbe b)', () => {
  it('vaut 1 court, décroît avec la longueur, et rejoint le moment critique', () => {
    expect(chiLTFroid(C, 235, 200).chiLT).toBe(1);
    const [x2, x4, x8] = [2000, 4000, 8000].map((l) => chiLTFroid(C, 235, l)) as [ReturnType<typeof chiLTFroid>, ReturnType<typeof chiLTFroid>, ReturnType<typeof chiLTFroid>];
    expect(x2.chiLT).toBeGreaterThan(x4.chiLT);
    expect(x4.chiLT).toBeGreaterThan(x8.chiLT);
    // Très élancé, χLT tend vers 1/λ² par en dessous.
    expect(x8.chiLT * x8.lambdaLT ** 2).toBeGreaterThan(0.7);
    expect(x8.chiLT * x8.lambdaLT ** 2).toBeLessThan(1);
  });

  it('compte le gauchissement, qui fait l’essentiel de la raideur d’une tôle de 2 mm', () => {
    const { iw, it: inertie } = chiLTFroid(C, 235, 4000);
    const saintVenant = 81_000 * inertie;
    expect((Math.PI ** 2 * 210_000 * iw) / 4000 ** 2 / saintVenant).toBeGreaterThan(5);
  });
});
