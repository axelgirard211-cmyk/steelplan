import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { verifierElement } from '../element';
import {
  CM_UNIFORME,
  cmDepuisDiagramme,
  cmTableauB3,
  interactionAnnexeB,
  type TronconMoment,
} from '../interaction';

/**
 * Interaction N + M, EN 1993-1-1 § 6.3.3 et annexe B. Les valeurs attendues
 * sont recalculées à la main à partir des tableaux B.1 à B.3.
 */

describe('Cm, tableau B.3', () => {
  it('diagramme linéaire : 0,6 + 0,4ψ, borné à 0,4', () => {
    expect(cmTableauB3(100, 100, null)).toBeCloseTo(1, 10);
    expect(cmTableauB3(100, 0, null)).toBeCloseTo(0.6, 10);
    expect(cmTableauB3(0, -100, null)).toBeCloseTo(0.6, 10);
    expect(cmTableauB3(100, -50, null)).toBeCloseTo(0.4, 10);
    expect(cmTableauB3(100, -100, null)).toBeCloseTo(0.4, 10);
  });

  it('poutre sur deux appuis sous charge répartie : 0,95', () => {
    expect(cmTableauB3(0, 0, 100)).toBeCloseTo(0.95, 10);
  });

  it('poutre bi-encastrée sous charge répartie : αs = −0,5, Cm = 0,5', () => {
    // Mh = −qL²/12, Ms = +qL²/24.
    expect(cmTableauB3(-2, -2, 1)).toBeCloseTo(0.1 + 0.8 * 0.5, 10);
  });

  it('moments d’extrémité de signes opposés et charge : formule en ψ < 0', () => {
    // Mh = 100, ψ = −0,5, Ms = −40 → αs = −0,4 : 0,1·1,5 + 0,32 = 0,47.
    expect(cmTableauB3(100, -50, -40)).toBeCloseTo(0.47, 10);
    // |Ms| > |Mh| : ligne αh. Mh = 50, ψ = −0,4, Ms = −100 → αh = −0,5.
    expect(cmTableauB3(50, -20, -100)).toBeCloseTo(0.95 - 0.025 * (1 - 0.8), 10);
  });

  it('ne dépasse jamais 1 et ne descend jamais sous 0,4', () => {
    for (const a of [-1, -0.5, 0, 0.5, 1]) {
      for (const b of [-1, -0.3, 0, 0.7, 1]) {
        for (const s of [null, -2, -0.5, 0.2, 1, 3]) {
          const cm = cmTableauB3(a, b, s);
          expect(cm).toBeGreaterThanOrEqual(0.4 - 1e-12);
          expect(cm).toBeLessThanOrEqual(1 + 1e-12);
        }
      }
    }
  });
});

describe('Cm lu sur le diagramme de la barre', () => {
  /** Poutre isostatique de portée L sous q = 1, découpée en n tronçons. */
  function isostatique(L: number, n: number): TronconMoment[] {
    return Array.from({ length: n }, (_, i) => {
      const x0 = (i * L) / n;
      return { M1: (x0 * (L - x0)) / 2, V1: L / 2 - x0, q: -1, L: L / n };
    });
  }

  it('retrouve 0,95 quel que soit le découpage', () => {
    for (const n of [1, 2, 3, 5]) expect(cmDepuisDiagramme(isostatique(6000, n))).toBeCloseTo(0.95, 10);
  });

  it('diagramme linéaire sans charge : première ligne du tableau', () => {
    // Poteau articulé en pied, moment en tête : ψ = 0.
    const t: TronconMoment[] = [
      { M1: 0, V1: 10, q: 0, L: 3000 },
      { M1: 30000, V1: 10, q: 0, L: 3000 },
    ];
    expect(cmDepuisDiagramme(t)).toBeCloseTo(0.6, 10);
  });
});

describe('facteurs kij, annexe B', () => {
  const hea = getProfile('HEA 200');

  it('classe 1, barre qui déverse : kyy du tableau B.1, kzy du tableau B.2', () => {
    const r = interactionAnnexeB({
      p: hea,
      cls: 1,
      nEd: -500_000,
      myEd: 40e6,
      mzEd: 0,
      nbRdY: 1_000_000, // ny = 0,5
      nbRdZ: 1_000_000 / 1.2, // nz = 0,6
      lambdaY: 0.5,
      lambdaZ: 0.8,
      mbRd: 100e6,
      mzRk: 50e6,
      torsion: true,
      cm: CM_UNIFORME,
    });
    expect(r.kyy).toBeCloseTo(1 + 0.3 * 0.5, 10);
    // 1 − 0,1·0,8·0,6/0,75 = 0,936, au-dessus de la borne 0,92.
    expect(r.kzy).toBeCloseTo(0.936, 10);
    expect(r.eq661).toBeCloseTo(0.5 + 1.15 * 0.4, 10);
    expect(r.eq662).toBeCloseTo(0.6 + 0.936 * 0.4, 10);
  });

  it('kyy plafonné à Cmy(1 + 0,8 ny) en classe 1, Cmy(1 + 0,6 ny) en classe 3', () => {
    const base = {
      p: hea,
      nEd: -500_000,
      myEd: 0,
      mzEd: 0,
      nbRdY: 1_000_000,
      nbRdZ: 1_000_000,
      lambdaY: 2,
      lambdaZ: 2,
      mbRd: 1,
      mzRk: 1,
      torsion: false,
      cm: { cmy: 0.6, cmz: 1, cmLT: 1 },
    };
    expect(interactionAnnexeB({ ...base, cls: 1 }).kyy).toBeCloseTo(0.6 * 1.4, 10);
    expect(interactionAnnexeB({ ...base, cls: 3 }).kyy).toBeCloseTo(0.6 * 1.3, 10);
    // Sans déversement : kzy = 0,6 kyy (classe 1), 0,8 kyy (classe 3).
    expect(interactionAnnexeB({ ...base, cls: 1 }).kzy).toBeCloseTo(0.6 * 0.84, 10);
    expect(interactionAnnexeB({ ...base, cls: 3 }).kzy).toBeCloseTo(0.8 * 0.78, 10);
  });

  it('kzz : forme des profils en I plus sévère que celle des profils creux', () => {
    const base = {
      cls: 1 as const,
      nEd: -300_000,
      myEd: 0,
      mzEd: 1e6,
      nbRdY: 1_000_000,
      nbRdZ: 1_000_000,
      lambdaY: 1,
      lambdaZ: 1,
      mbRd: 1,
      mzRk: 1,
      torsion: false,
      cm: CM_UNIFORME,
    };
    expect(interactionAnnexeB({ ...base, p: hea }).kzz).toBeCloseTo(1 + 1.4 * 0.3, 10);
    expect(interactionAnnexeB({ ...base, p: getProfile('CHS 168.3x5') }).kzz).toBeCloseTo(
      1 + 0.8 * 0.3,
      10,
    );
  });
});

describe('vérification d’élément', () => {
  const effort = { nEd: -400_000, myEd: 30e6, mzEd: 0, vEd: 10_000 };
  const longueurs = { lcrY: 6000, lcrZ: 3000, lLT: 3000 };

  it('Cm < 1 allège la stabilité, sans descendre sous le déversement seul', () => {
    const uniforme = verifierElement('HEA 200', 'S235', 'poteau', effort, longueurs);
    const triangle = verifierElement(
      'HEA 200',
      'S235',
      'poteau',
      { ...effort, cm: { cmy: 0.6, cmz: 1, cmLT: 1 } },
      longueurs,
    );
    expect(triangle.ratios.stabilite).toBeLessThan(uniforme.ratios.stabilite);
    expect(triangle.ratios.stabilite).toBeGreaterThanOrEqual(triangle.ratios.flambement);
  });

  it('kyy > 1 sous compression forte : plus sévère que l’ancienne somme linéaire', () => {
    const c = verifierElement(
      'HEA 200',
      'S235',
      'poteau',
      { nEd: -600_000, myEd: 20e6, mzEd: 0, vEd: 0 },
      { lcrY: 8000, lcrZ: 2000, lLT: 2000 },
    );
    expect(c.interaction.kyy).toBeGreaterThan(1);
    expect(c.ratios.stabilite).toBeCloseTo(
      Math.max(c.interaction.eq661, c.interaction.eq662),
      10,
    );
  });

  it('le moment d’axe faible entre dans la stabilité, même sans effort normal', () => {
    const l = { lcrY: 5000, lcrZ: 2500, lLT: 2500 };
    const sans = verifierElement('IPE 160', 'S235', 'panne', { nEd: 0, myEd: 10e6, mzEd: 0, vEd: 0 }, l);
    const avec = verifierElement('IPE 160', 'S235', 'panne', { nEd: 0, myEd: 10e6, mzEd: 1e6, vEd: 0 }, l);
    expect(avec.ratios.stabilite).toBeGreaterThan(sans.ratios.stabilite);
  });
});
