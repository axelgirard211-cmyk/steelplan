import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { getProfile } from '../../catalog/index';
import type { ColdProfile } from '../../catalog/types';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { systemeEnveloppe, type SystemeEnveloppeId } from '../../model/enveloppe';
import type { ProjectParams } from '../../model/project';
import { runChecks } from '../index';
import {
  centreDeCisaillement,
  chargeLaterale,
  chiSemelle,
  longueurDeFlambement,
  maintienDeLaPeau,
  momentLateral,
  ressortLateral,
  sectionDeSemelle,
  verifierSemelleLibre,
} from '../semelleLibre';

const Z = getProfile('Z 200x2.0') as ColdProfile;
const C = getProfile('C 200x2.0') as ColdProfile;

describe('semelle libre — exemple publié', () => {
  /*
   * ⚠ RECOUPEMENT EXTÉRIEUR : panne KU80/40×3,0 de 3 m sous soulèvement, sans
   * lierne, S390, bac vissé au milieu de l'aile (SCIA Engineer, « Benchmark 43:
   * Purlin Design in Uplift »). Chaque valeur intermédiaire y est imprimée ; on
   * les retrouve une à une, si bien qu'une erreur dans un seul terme se verrait.
   */
  it('retrouve le ressort latéral K = 0,0619 N/mm²', () => {
    expect(ressortLateral(80, 3, 20, 406.4)).toBeCloseTo(0.061885, 5);
  });

  it('retrouve la longueur de flambement de 953 mm et χLT = 0,680', () => {
    expect(longueurDeFlambement(3000, 0, 10.179)).toBeCloseTo(952.9, 0);
    expect(chiSemelle(1.0317)).toBeCloseTo(0.68025, 4);
  });

  it('retrouve le taux de 3,61 de la formule (10.7) à 1 % près', () => {
    // Sollicitations et modules publiés ; χLT et Mfz viennent d'ici.
    const [my, weff, wfz, fy] = [8.44e6, 10433.19, 1017.5, 390];
    const mfz = momentLateral(3.06372, 3000, 0, 10.179);
    const taux = my / (chiSemelle(1.0317) * weff * fy) + mfz / (wfz * fy);
    expect(Math.abs(taux / 3.61 - 1)).toBeLessThan(0.01);
    // Sans le bac, le même moment latéral serait près de quinze fois plus fort.
    expect(momentLateral(3.06372, 3000, 0, 0) / mfz).toBeGreaterThan(14);
  });

  it('place le centre de cisaillement d’un U à 1 % près', () => {
    /*
     * f = 32,67 mm publiés, coins arrondis compris ; les nôtres sont vifs. Sans
     * lèvre, la ligne moyenne de l'aile va jusqu'au bord : d'où les 1,5 mm.
     */
    const u = { ...C, h: 80, aile: 41.5, aile2: 41.5, t: 3, c: 1.5 } as ColdProfile;
    const f = centreDeCisaillement(u) + 20;
    expect(Math.abs(f / 32.67 - 1)).toBeLessThan(0.01);
  });
});

describe('semelle libre — coefficients des tableaux', () => {
  /*
   * Valeurs de référence calculées HORS du logiciel, par éléments finis : barre
   * comprimée par un effort parabolique, sur appui élastique, liernes en appuis
   * latéraux. [liernes, R, lfz/La]. La formule de la norme doit les suivre à
   * 3 % près, ou s'en écarter du côté de la sécurité.
   */
  const FEM: readonly (readonly [number, number, number])[] = [
    [0, 0, 0.694], [0, 1, 0.502], [0, 10, 0.32], [0, 40, 0.234],
    [1, 0, 0.802], [1, 1, 0.583], [1, 10, 0.349], [1, 40, 0.256],
    [2, 0, 0.836], [2, 1, 0.613], [2, 10, 0.361], [2, 40, 0.258],
    [3, 0, 0.859], [3, 1, 0.632], [3, 10, 0.369], [3, 40, 0.266],
  ];
  it('lfz suit le calcul par éléments finis', () => {
    for (const [liernes, r, attendu] of FEM) {
      const ecart = longueurDeFlambement(1, liernes, r) / attendu - 1;
      expect(ecart, `${liernes} liernes, R = ${r}`).toBeGreaterThan(-0.03);
      expect(ecart, `${liernes} liernes, R = ${r}`).toBeLessThan(0.2);
    }
  });

  it('le moment latéral aussi : [liernes, R, M/(qh·La²)]', () => {
    const reference: readonly (readonly [number, number, number])[] = [
      [0, 1, 0.484 / 8], [0, 3, 0.227 / 8],
      [1, 0, 1 / 8], [1, 1, 0.739 / 8], [1, 3, 0.504 / 8],
      [2, 0, 1 / 12], [2, 3, 0.67 / 12], [2, 10, 0.406 / 12],
    ];
    for (const [liernes, r, attendu] of reference) {
      expect(Math.abs(momentLateral(1, 1, liernes, r) / attendu - 1), `${liernes}, ${r}`).toBeLessThan(0.02);
    }
  });
});

describe('charge latérale équivalente', () => {
  it('centre de cisaillement du C à lèvres : la formule vaut l’intégrale du flux', () => {
    /*
     * Recalcul par intégration du flux de cisaillement le long de la ligne
     * moyenne : lèvre, aile, puis moment par rapport à l'âme.
     */
    const a = C.h - C.t;
    const b = C.aile - C.t;
    const c = C.c - C.t / 2;
    const n = 4000;
    let s = 0; // moment statique cumulé / t
    let moment = 0;
    let iy = 0;
    for (let i = 0; i < n; i++) {
      const dz = c / n;
      const z = a / 2 - c + (i + 0.5) * dz; // de la pointe de la lèvre vers l'aile
      s += z * dz;
      iy += 2 * z * z * dz;
      // Bras de la lèvre par rapport à l'âme : b. Son flux monte vers l'aile.
      moment += 2 * (s - (z * dz) / 2) * dz * b;
    }
    for (let i = 0; i < n; i++) {
      const dy = b / n;
      s += (a / 2) * dy;
      iy += 2 * (a / 2) ** 2 * dy;
      moment += 2 * (s - ((a / 2) * dy) / 2) * dy * (a / 2);
    }
    iy += a ** 3 / 12;
    expect(centreDeCisaillement(C) + C.t / 2).toBeCloseTo(moment / iy, 1);
  });

  it('un Z se compense presque, un C cumule', () => {
    const z = chargeLaterale(Z, 'basse');
    const c = chargeLaterale(C, 'basse');
    expect(Math.abs(z)).toBeLessThan(0.05);
    expect(c).toBeLessThan(-0.25);
    expect(c).toBeGreaterThan(-0.45);
  });

  it('kh0 du Z vaut l’expression de la figure 10.3', () => {
    const b = (Z.aile + Z.aile2) / 2 - Z.t / 2;
    const h = Z.h - Z.t;
    const c = Z.c - Z.t / 2;
    const kh0 = (h * Z.t * (b * b + 2 * c * b - (2 * c * c * b) / h)) / (4 * Z.Iy);
    expect(Math.abs(Z.Iyz) / (2 * Z.Iy) / kh0).toBeCloseTo(1, 1);
  });
});

describe('section et vérification', () => {
  it('semelle, lèvre et cinquième d’âme du Z 200×2,0, recalculés à la main', () => {
    // Semelle 71×2, lèvre 18×2, âme 40×2 : A = 258 mm², I = 198 200 mm⁴.
    const s = sectionDeSemelle(Z, 'basse');
    expect(s.aire).toBeCloseTo(258, 0);
    expect(s.ifz).toBeCloseTo(27.7, 1);
    // Fibre extrême : la lèvre, à 42 mm du centre de gravité.
    expect(s.module).toBeCloseTo(198_200 / 42, -2);
  });

  const verifier = (profil: ColdProfile, liernes: number, cd: number) =>
    verifierSemelleLibre({ profil, fy: 350, libre: 'basse', portee: 6000, liernes, q: 1, my: 4.5e6, cd });

  it('chaque maintien soulage : le bac, puis les liernes', () => {
    for (const p of [Z, C]) {
      expect(verifier(p, 0, 390).ratio).toBeLessThan(verifier(p, 0, 0).ratio / 1.5);
      expect(verifier(p, 1, 0).ratio).toBeLessThan(verifier(p, 0, 0).ratio);
      expect(verifier(p, 2, 0).ratio).toBeLessThan(verifier(p, 1, 0).ratio);
      expect(verifier(p, 0, 1500).ratio).toBeLessThan(verifier(p, 0, 390).ratio);
    }
  });

  it('à tôle égale, un C sans maintien paie sa torsion bien plus cher qu’un Z', () => {
    expect(verifier(C, 0, 0).partLaterale).toBeGreaterThan(5 * verifier(Z, 0, 0).partLaterale);
    expect(verifier(C, 0, 0).ratio).toBeGreaterThan(verifier(Z, 0, 0).ratio);
  });

  it('le taux est la somme des deux termes de la formule (10.7)', () => {
    const v = verifier(C, 1, 0);
    // qh = |kh|·1 N/mm sur La = 3 m : 1/8 au droit de la lierne.
    expect(v.la).toBe(3000);
    expect(v.mfz).toBeCloseTo((Math.abs(v.kh) * 9e6) / 8, 3);
    expect(v.partLaterale).toBeCloseTo(v.mfz / (sectionDeSemelle(C, 'basse').module * 350), 6);
    expect(v.ratio).toBeGreaterThan(v.partLaterale);
  });
});

describe('maintien par la peau', () => {
  it('ne l’accorde que sur ce que la norme permet de connaître', () => {
    const cd = (id: SystemeEnveloppeId, aile = 69): number => maintienDeLaPeau(0, systemeEnveloppe(id), aile).cd;
    expect(cd('bac-75')).toBe(390); // 130 N·m/rad par vis, trois vis au mètre
    expect(cd('etancheite')).toBe(390);
    expect(cd('bac-63')).toBe(0); // moins de 0,66 mm
    expect(cd('sandwich-80')).toBe(0);
    expect(cd('bac-75', 46)).toBe(0); // vis à moins de 25 mm du bord
    expect(maintienDeLaPeau(0, null, 69).cd).toBe(0);
  });

  it('la valeur saisie prime sur la règle', () => {
    expect(maintienDeLaPeau(1200, systemeEnveloppe('sandwich-80'), 69)).toEqual({ cd: 1200, origine: 'valeur saisie' });
  });
});

describe('pannes et lisses formées à froid dans un ouvrage', () => {
  type Reglage = { profile: string; rows?: number; systeme?: SystemeEnveloppeId; raideurPeau?: number };
  const projet = ({ profile, rows = 0, systeme = 'bac-63', raideurPeau = 0 }: Reglage): ProjectParams => {
    const { purlins, rails } = DEFAULT_PROJECT.secondary;
    const { couverture } = DEFAULT_PROJECT.enveloppe;
    return {
      ...DEFAULT_PROJECT,
      enveloppe: { ...DEFAULT_PROJECT.enveloppe, couverture: { ...couverture, systeme } },
      secondary: {
        ...DEFAULT_PROJECT.secondary,
        purlins: {
          ...purlins,
          profile,
          raideurPeau,
          sagBars: { ...purlins.sagBars, enabled: rows > 0, rows: Math.max(1, rows) },
        },
        rails: { ...rails, profile },
      },
    };
  };
  const lignes = (r: Reglage, role: 'panne' | 'lisse') => {
    const p = projet(r);
    return runChecks(p, buildProject(p)).lines.filter((x) => x.role === role);
  };
  const taux = (r: Reglage, role: 'panne' | 'lisse' = 'panne'): number => Math.max(...lignes(r, role).map((x) => x.ratio));
  const texte = (r: Reglage, role: 'panne' | 'lisse' = 'panne'): string =>
    lignes(r, role).flatMap((l) => l.avertissements).filter((a) => /Semelle libre/.test(a)).join('\n');

  it('un Z 200×2,0 que rien ne tient ne passe pas la dépression sur 6 m, et le rapport dit pourquoi', () => {
    /*
     * ⚠ Le défaut d'origine : un Z n'était « pas sujet au déversement », son
     * aile basse n'était jamais regardée, et la panne sortait à 0,88 sous vent
     * ascendant.
     */
    expect(taux({ profile: 'Z 200x2.0' })).toBeGreaterThan(1.5);
    expect(texte({ profile: 'Z 200x2.0' })).toMatch(/aucun maintien attribué à la peau/);
  });

  it('un bac de 75/100 vissé à chaque nervure la rend justifiable, comme sur le marché', () => {
    expect(taux({ profile: 'Z 200x2.0', systeme: 'bac-75' })).toBeLessThan(1.3);
    expect(texte({ profile: 'Z 200x2.0', systeme: 'bac-75' })).toMatch(/390 N·m\/m\/rad/);
  });

  it('la valeur du fabricant se saisit : un panneau sandwich peut alors compter', () => {
    const nu = taux({ profile: 'Z 200x2.0', systeme: 'sandwich-80' });
    const saisi = taux({ profile: 'Z 200x2.0', systeme: 'sandwich-80', raideurPeau: 1500 });
    expect(saisi).toBeLessThan(nu / 1.5);
  });

  it('une seconde file de liernes soulage la panne, comme sur chantier', () => {
    const stab = (rows: number): number =>
      Math.max(...lignes({ profile: 'Z 200x2.0', rows }, 'panne').map((x) => x.ratios.stabilite));
    expect(stab(2)).toBeLessThan(stab(1));
  });

  it('ne s’applique PAS sous la gravité : le bac tient l’aile haute', () => {
    for (const l of lignes({ profile: 'Z 250x2.5', rows: 1 }, 'panne').filter((x) => x.myEd > 0)) {
      expect(l.ratios.stabilite, l.combinaison).toBeLessThan(1);
    }
  });

  it('s’applique aux lisses, et laisse les profils laminés hors de ce contrôle', () => {
    expect(texte({ profile: 'Z 200x2.0' }, 'lisse')).toMatch(/6,00 m entre maintiens/);
    expect(texte({ profile: 'IPE 160' })).toBe('');
  });
});
