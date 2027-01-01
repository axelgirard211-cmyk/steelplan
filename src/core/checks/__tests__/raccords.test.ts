import { describe, expect, it } from 'vitest';
import { solveFrame2d, type Frame2dResult } from '../../analysis/frame2d';
import { buildFrameModel, chargerModele, type FrameAnalysisModel } from '../../analysis/frameModel';
import { combinations, intensities, type Combination } from '../../analysis/loadCases';
import { poidsMort } from '../../analysis/poidsMort';
import { buildProject } from '../../build/buildProject';
import { tronconsBoulonnes } from '../../build/connections/raccords';
import { positionDuRaccord } from '../../build/raccord';
import { getGrade, getProfile } from '../../catalog/index';
import { modeleDeCharges } from '../../climat/index';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { getTemplate, TEMPLATES } from '../../model/templates';
import { effortsAuxNoeuds, type AssemblageCheck } from '../assemblages/index';
import { runChecks } from '../index';
import type { CheckLine, ChecksReport } from '../types';

/**
 * TRAVERSE EN DEUX TRONÇONS — le joint est vérifié, et la barre reste une barre.
 *
 * ⚠ Ni le rapport ni le plan ne disaient rien du joint, et chaque tronçon flambait sur sa
 * seule longueur : la même traverse, coupée en deux, paraissait deux fois plus raide.
 */
const D = DEFAULT_PROJECT;
type Raccord = ProjectParams['connections']['splice'];
const enDeux = (p: ProjectParams, r: Partial<Raccord> = {}): ProjectParams => ({
  ...p,
  connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true, ...r } },
});
const rapport = (p: ProjectParams): ChecksReport => runChecks(p, buildProject(p));
const joint = (p: ProjectParams): AssemblageCheck => rapport(p).assemblages.find((a) => a.id === 'raccord') as AssemblageCheck;
const auvent = (): ProjectParams => getTemplate('auvent-monopente')!.build();
const taux = (a: AssemblageCheck, nom: string): number => a.verifs.find((v) => v.nom.startsWith(nom))?.ratio ?? NaN;

const P = enDeux(D);
const R = rapport(P);

describe('joint de continuité — au rapport', () => {
  it('y figure quand la traverse est en deux tronçons, et seulement alors', () => {
    expect(R.assemblages.map((a) => a.id)).toContain('raccord');
    expect(rapport(D).assemblages.map((a) => a.id)).not.toContain('raccord');
    const a = joint(P);
    expect(a.libelle).toBe('Joint de continuité de la traverse');
    expect(a.boulon).toBe('4 × 2 M20 10.9');
    expect(a.sollicitations).toMatch(/portique (courant|de rive), versant (gauche|droit)/);
    expect(a.nonCouvert.join(' ')).toMatch(/rigidité/);
    for (const v of a.verifs) expect(Number.isFinite(v.ratio), v.nom).toBe(true);
  });

  it('ne se prend pas pour un faîtage : un toit à une pente n’en a toujours pas', () => {
    const ids = rapport(enDeux(auvent())).assemblages.map((a) => a.id);
    expect(ids).toContain('raccord');
    expect(ids).not.toContain('faitage');
  });

  it('ne prend pas non plus le faîtage d’un toit presque plat pour un joint', () => {
    const plat = { ...D, grid: { ...D.grid, slope: 0.3 } };
    const ids = (p: ProjectParams): string[] => rapport(p).assemblages.map((a) => a.id).filter((id) => id === 'faitage' || id === 'raccord').sort();
    expect(ids(plat)).toEqual(['faitage']);
    expect(ids(enDeux(plat))).toEqual(['faitage', 'raccord']);
  });

  it('laisse le genou et le faîtage comme ils étaient', () => {
    // Aux platines du joint près, que le bâtiment porte en plus : elles pèsent sur l'un, et retiennent l'autre quand le vent le soulève.
    const avant = new Map(rapport(D).assemblages.map((a) => [a.id, a.ratio]));
    for (const id of ['genou', 'faitage']) {
      const apres = R.assemblages.find((a) => a.id === id)!.ratio;
      expect(apres / avant.get(id)!, id).toBeGreaterThan(0.99);
      expect(apres / avant.get(id)!, id).toBeLessThan(1.01);
    }
  });

  it('se vérifie aussi sur le portique de rive, quand le pignon a ses profils', () => {
    // Le même détail sur une traverse plus forte : le quart de ce qu'elle tient est plus lourd à passer.
    const p = enDeux({ ...D, frame: { ...D.frame, distinctGableFrame: true, gableRafterProfile: 'IPE 550' } });
    expect(joint(P).sollicitations).toContain('portique courant');
    expect(joint(p).sollicitations).toContain('portique de rive');
    expect(joint(p).ratio).toBeGreaterThan(joint(P).ratio);
  });

  it('tient, ou dit de combien il ne tient pas, sur tous les gabarits à traverses', () => {
    for (const t of TEMPLATES.map((x) => x.build()).filter((x) => x.frame.enabled)) {
      const a = joint(enDeux(t));
      expect(a, t.frame.rafterProfile).toBeDefined();
      expect(a.ratio).toBe(Math.max(...a.verifs.map((v) => v.ratio)));
      expect(a.ratio).toBeGreaterThan(0);
      expect(a.ratio).toBeLessThan(1);
    }
  });
});

describe('joint de continuité — efforts', () => {
  /** Le portique courant de `p`, chargé comme le bâtiment d'une pièce, sous chaque combinaison ultime. */
  const analyses = (p: ProjectParams, d: ProjectParams): { fm: FrameAnalysisModel; res: Frame2dResult; comb: Combination; boulonnes: ReadonlyMap<string, string> }[] => {
    const charges = modeleDeCharges(d);
    const q = intensities(charges, poidsMort(d, buildProject(d)));
    const m = buildProject(p);
    const [fm, boulonnes] = [buildFrameModel(p, m), tronconsBoulonnes(m.plates)];
    return combinations(charges)
      .filter((c) => c.kind === 'ELU')
      .map((comb) => ({ fm, res: solveFrame2d(chargerModele(fm, p, q, comb)), comb, boulonnes }));
  };
  /** Moment, tranchant et effort normal de la barre `id` à l'abscisse `s` depuis son origine. */
  const effortsA = (fm: FrameAnalysisModel, res: Frame2dResult, id: RegExp, s: number): { m: number; v: number; n: number } => {
    let debut = 0;
    for (const [i, seg] of fm.segments.entries()) {
      if (!id.test(seg.memberId)) continue;
      if (s <= debut + seg.L + 1e-6) {
        const f = res.endForces[i]!;
        const k = (s - debut) / seg.L;
        const courbure = f.M2 - f.M1 - f.V1 * seg.L;
        // Le repère local d'une barre dessinée vers la gauche a son z vers le bas.
        return {
          m: -(f.M1 + f.V1 * k * seg.L + courbure * k * k) * Math.sign(seg.c),
          v: Math.abs(f.V1 + (2 * courbure * k) / seg.L),
          n: f.N1 + (f.N2 - f.N1) * k,
        };
      }
      debut += seg.L;
    }
    throw new Error('abscisse hors de la barre');
  };

  it.each([
    ['deux versants', D],
    ['une pente', auvent()],
  ])('sont ceux de la traverse d’une pièce à cet endroit — %s', (_, d) => {
    const p = enDeux(d);
    const s = positionDuRaccord(p, 'gauche');
    const entiere = analyses(d, d);
    for (const [i, { fm, res, comb, boulonnes }] of analyses(p, d).entries()) {
      const [r, ...autres] = effortsAuxNoeuds(fm, res, comb, { amplification: 1, portique: 'portique courant', boulonnes }).raccords;
      expect(autres).toHaveLength(d.grid.roofType === 'monopente' ? 0 : 1);
      const { fm: fm0, res: res0 } = entiere[i]!;
      const ref = effortsA(fm0, res0, d.grid.roofType === 'monopente' ? /-T/ : /-TG/, s);
      expect(r!.m / 1e6, comb.label).toBeCloseTo(ref.m / 1e6, 3);
      expect(r!.v / 1e3, comb.label).toBeCloseTo(ref.v / 1e3, 3);
      expect(r!.n / 1e3, comb.label).toBeCloseTo(ref.n / 1e3, 3);
    }
  });

  it('suivent l’amplification du second ordre, comme au genou', () => {
    const [{ fm, res, comb, boulonnes }] = analyses(P, D) as [ReturnType<typeof analyses>[number]];
    const a = effortsAuxNoeuds(fm, res, comb, { amplification: 1, portique: '', boulonnes }).raccords[0]!;
    const b = effortsAuxNoeuds(fm, res, comb, { amplification: 1.2, portique: '', boulonnes }).raccords[0]!;
    expect([b.m / a.m, b.v / a.v, b.n / a.n].map((x) => Math.round(x * 1e6) / 1e6)).toEqual([1.2, 1.2, 1.2]);
  });
});

describe('joint de continuité — minimum de l’EN 1993-1-8 § 6.2.7.1 (13)', () => {
  const { Wply, Wplz, A, b } = getProfile(D.frame.rafterProfile);
  const { fy } = getGrade(D.frame.grade);

  it('se calcule au moins sous le quart du moment que tient la traverse, et 2,5 % de son effort normal', () => {
    /*
     * Une traverse que rien ne charge ou presque : le calcul y donne quelques kN·m. Le joint
     * doit quand même rester un joint de continuité.
     */
    const leger = enDeux({
      ...D,
      grid: { ...D.grid, baySpacing: 2000 },
      loads: { ...D.loads, loads: { ...D.loads.loads, neige: 0, exploitation: 0, ventPression: 0, ventDepression: 0 } },
    });
    const a = joint(leger);
    const mMin = (0.25 * Wply * fy) / 1e6;
    const vMin = (0.025 * A * fy) / 1e3;
    // IPE 360 S235 : 0,25 × 1019 cm³ × 235 = 59,9 kN·m ; 0,025 × 7273 mm² × 235 = 42,7 kN.
    expect(mMin).toBeCloseTo(59.9, 1);
    expect(vMin).toBeCloseTo(42.7, 1);
    expect(a.sollicitations).toMatch(/^M = 59,9 kN·m(?: \(fibre basse tendue\))?, minimum de la norme \(calculé : \d+,\d\) · V = 42,7 kN, minimum de la norme \(calculé : \d+,\d\) · N = /);
    expect(a.verifs.find((v) => v.nom.startsWith('cisaillement des boulons'))!.ed).toBeCloseTo(vMin, 6);
  });

  it('ne dit rien du minimum là où le calcul demande davantage', () => {
    // Au quart du rampant, à la pointe du jarret, la traverse est bien plus fléchie qu'au milieu.
    const charge = enDeux({ ...D, frame: { ...D.frame, haunch: { ...D.frame.haunch, enabled: false } } }, { position: 15 });
    const a = joint(charge);
    const m = Number(/^M = ([\d,]+)/.exec(a.sollicitations)![1]!.replace(',', '.'));
    expect(m).toBeGreaterThan((0.25 * Wply * fy) / 1e6);
    expect(a.sollicitations.split(' · ')[0]).not.toMatch(/minimum/);
  });

  it('vaut aussi autour de l’axe faible, où seule une file de boulons tire', () => {
    const a = joint(P);
    const ligne = a.verifs.find((v) => v.nom.startsWith('moment d’axe faible'))!;
    // IPE 360 : 0,25 × 191,1 cm³ × 235 = 11,2 kN·m.
    expect(ligne.ed).toBeCloseTo((0.25 * Wplz * fy) / 1e6, 6);
    expect(ligne.ed).toBeCloseTo(11.2, 1);
    // Borne haute : deux boulons à leur pleine traction, au bout du plus grand bras possible.
    const ft = (0.9 * 1000 * 245) / 1.25;
    expect(ligne.rd).toBeLessThan((2 * ft * (P.connections.splice.gauge / 2 + b / 2)) / 1e6);
    // Borne basse : la moitié de cela — au-delà, la platine ne tiendrait plus le quart demandé.
    expect(ligne.rd).toBeGreaterThan((ft * (P.connections.splice.gauge / 2 + b / 4)) / 1e6);
    expect(ligne.ratio).toBeLessThan(0.6);
    expect(taux(a, 'cordon de semelle')).toBeGreaterThan(0);
  });

  it('condamne une platine trop mince pour assurer la continuité', () => {
    const [mince, moyenne, courante] = [8, 12, 20].map((thickness) => taux(joint(enDeux(D, { thickness })), 'moment, effort normal compris'));
    expect(mince!).toBeGreaterThan(1);
    expect(moyenne!).toBeLessThan(1);
    expect(courante!).toBeLessThan(moyenne!);
  });
});

describe('barre continue — une traverse coupée en deux reste une traverse', () => {
  const traverses = (r: ChecksReport): CheckLine[] => r.lines.filter((l) => l.role === 'traverse');
  const pire = (l: readonly CheckLine[]): CheckLine => [...l].sort((a, b) => b.ratio - a.ratio)[0]!;

  it.each(['vierge', 'hangar-agricole', 'batiment-industriel', 'auvent-monopente'])('garde son taux et ses longueurs de flambement — %s', (id) => {
    const p = getTemplate(id)!.build();
    const [une, deux] = [traverses(rapport(p)), traverses(rapport(enDeux(p)))];
    expect(deux.length).toBe(2 * une.length);
    const [a, b] = [pire(une), pire(deux)];
    // Aux platines du joint près, que le bâtiment porte en plus.
    expect(b.ratio / a.ratio, `${b.ratio} pour ${a.ratio}`).toBeGreaterThan(0.995);
    expect(b.ratio / a.ratio, `${b.ratio} pour ${a.ratio}`).toBeLessThan(1.012);
    for (const l of deux) {
      expect(l.lcrY).toBeCloseTo(a.lcrY, 3);
      expect(l.lcrZ).toBeCloseTo(a.lcrZ, 3);
      expect(l.elancement!.valeur).toBeCloseTo(a.elancement!.valeur, 6);
    }
  });

  it('mesure sa flèche entre le poteau et le faîtage, pas de part et d’autre du joint', () => {
    const fleche = (p: ProjectParams): NonNullable<CheckLine['fleche']> => pire(traverses(rapport(p)).filter((l) => l.fleche)).fleche!;
    const [une, deux] = [fleche(D), fleche(P)];
    expect(deux.limite).toBeCloseTo(une.limite, 6);
    expect(deux.valeur / une.valeur).toBeGreaterThan(0.97);
    expect(deux.valeur / une.valeur).toBeLessThan(1.03);
  });

  it('vérifie chaque tronçon sous ses propres efforts', () => {
    const [bas, haut] = ['TR1', 'TR2'].map((m) => R.lines.find((l) => l.mark === m)!);
    // Le tronçon bas porte le moment du jarret ; l'autre, celui du faîtage, plus faible.
    expect(Math.abs(bas!.myEd)).toBeGreaterThan(1.2 * Math.abs(haut!.myEd));
    expect(bas!.ratio).toBeGreaterThan(haut!.ratio);
  });
});
