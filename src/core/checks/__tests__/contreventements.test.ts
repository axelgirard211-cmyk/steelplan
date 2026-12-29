import { describe, expect, it } from 'vitest';
import { buildFrameModel, chargerModele } from '../../analysis/frameModel';
import type { Combination } from '../../analysis/loadCases';
import { intensities } from '../../analysis/loadCases';
import { poidsMort } from '../../analysis/poidsMort';
import { buildProject } from '../../build/buildProject';
import { getProfile } from '../../catalog/index';
import { chargesClimatiques, modeleDeCharges } from '../../climat/index';
import { casDeVent } from '../../climat/zonesVent';
import type { Member } from '../../geometry/member';
import type { BracingShape } from '../../model/bracing';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { GridParams } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { chi, courbes, nbRd } from '../buckling';
import { dimensionner } from '../dimensionner';
import { runChecks } from '../index';
import { postesActifs } from '../postes';
import type { CheckLine } from '../types';

/**
 * CE QUE PREND UNE DIAGONALE DE CONTREVENTEMENT.
 *
 * ⚠ La croix d'un pignon recevait le vent qui frappe ce pignon, celui des palées de long pan,
 * divisé par 0,2 parce qu'elle ne court pas le long du bâtiment : onze fois l'effort réel. Dans
 * le plan du pignon, c'est le vent de TRAVERS qu'elle tient.
 */

const P = DEFAULT_PROJECT;

interface Variante {
  readonly grid?: Partial<GridParams>;
  readonly eurocode?: boolean;
  readonly forme?: BracingShape;
  readonly potelets?: boolean;
}
const projet = ({ grid, eurocode = false, forme = 'croix', potelets = true }: Variante = {}): ProjectParams => ({
  ...P,
  grid: { ...P.grid, ...grid },
  site: { ...P.site, mode: eurocode ? 'eurocode' : 'manuel' },
  secondary: { ...P.secondary, gablePosts: { ...P.secondary.gablePosts, enabled: potelets } },
  bracing: {
    ...P.bracing,
    roof: { ...P.bracing.roof, shape: forme },
    wall: { ...P.bracing.wall, shape: forme },
    gable: { ...P.bracing.gable, shape: forme },
  },
});

const longueur = (m: Member): number => Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y, m.end.z - m.start.z);
const inclinaison = (m: Member, axe: 'x' | 'y'): number => Math.abs(m.end[axe] - m.start[axe]) / longueur(m);

/** Les lignes du rapport des diagonales dont le nom commence ainsi, avec une pièce de leur repère. */
function lignes(p: ProjectParams, prefixe: string): { l: CheckLine; m: Member }[] {
  const model = buildProject(p);
  const parRepere = new Map(model.members.filter((m) => m.id.startsWith(prefixe)).map((m) => [m.mark, m]));
  return runChecks(p, model).lines.flatMap((l) => {
    const m = parRepere.get(l.mark);
    return m ? [{ l, m }] : [];
  });
}
/** Effort horizontal que reprend une maille : ce que sa diagonale tendue en retient dans son plan (kN). */
const parMaille = (p: ProjectParams, prefixe: string, axe: 'x' | 'y'): number[] =>
  lignes(p, prefixe).map(({ l, m }) => Math.abs(l.nEd) * inclinaison(m, axe));

describe('une croix de pignon tient le vent de travers', () => {
  it('à la main : 0,60 kN/m² sur la moitié haute du long pan, une demi-travée, deux mailles', () => {
    // 1,5 × 0,60 × 3,00 m de demi-travée × 3,00 m de demi-hauteur = 8,10 kN, moitié par maille.
    const h = parMaille(projet(), 'CVG', 'y');
    expect(h.length).toBeGreaterThan(0);
    for (const x of h) expect(x).toBeCloseTo(4.05, 2);
  });

  it('suit l’écartement des portiques, et non la largeur du pignon', () => {
    const [reference] = parMaille(projet(), 'CVG', 'y') as [number];
    for (const x of parMaille(projet({ grid: { baySpacing: 7500 } }), 'CVG', 'y')) expect(x).toBeCloseTo(reference * 1.25, 2);
    for (const x of parMaille(projet({ grid: { span: 24_000 } }), 'CVG', 'y')) expect(x).toBeCloseTo(reference, 2);
  });

  it('prend tout quand le pignon n’a pas de potelet : une seule maille', () => {
    for (const x of parMaille(projet({ potelets: false }), 'CVG', 'y')) expect(x).toBeCloseTo(8.1, 2);
  });

  it('laisse les palées de long pan au vent de pignon', () => {
    // 1,5 × 0,60 × (20 × 6 + 20 × 1 / 2) = 117 kN, moitié en toiture, quatre palées.
    for (const x of parMaille(projet(), 'CVP', 'x')) expect(x).toBeCloseTo(117 / 8, 2);
  });

  /*
   * Recoupement par un autre chemin : la résultante horizontale des charges de vent que le
   * calcul pose sur le portique de rive, débords de toiture à part, moins la moitié basse des
   * long pans qui descend droit aux pieds.
   */
  for (const [nom, grid] of [
    ['toit symétrique', {}],
    ['toit raide', { slope: 45, slopeRight: 45 }],
    ['deux pentes différentes', { asymmetric: true, slope: 12, slopeRight: 40 }],
    ['toit à une pente', { roofType: 'monopente', slope: 12 }],
  ] as [string, Partial<GridParams>][]) {
    it(`vent du site, ${nom} : la résultante du portique de rive, moins ce qui descend au sol`, () => {
      const p = projet({ eurocode: true, grid });
      const model = buildProject(p);
      const charges = modeleDeCharges(p);
      const q = intensities(charges, poidsMort(p, model), chargesClimatiques(p).vent.qp);
      const fm = { ...buildFrameModel(p, model, 0), tributary: p.grid.baySpacing / 2 };
      const resultantes = casDeVent(p.grid.roofType)
        .filter((c) => c.incidence === 'travers')
        .map((vent) => {
          const seul: Combination = { id: 'W', label: 'W', kind: 'ELU', factors: { W: 1 }, windDirection: vent.sens, vent };
          const { elements } = chargerModele(fm, p, q, seul, 'parfait');
          return elements.reduce((s, e, i) => {
            const seg = fm.segments[i]!;
            const surY = (e.qAxial ?? 0) * seg.c - (e.qPerp ?? 0) * seg.s;
            return s + surY * seg.L * (seg.role === 'console' ? 0 : seg.role === 'poteau' ? 0.5 : 1);
          }, 0);
        });
      const attendu = (1.5 * Math.max(...resultantes.map(Math.abs))) / 1000 / 2;
      expect(attendu).toBeGreaterThan(1);
      const h = parMaille(p, 'CVG', 'y');
      expect(h.length).toBeGreaterThan(0);
      for (const x of h) expect(x / attendu).toBeCloseTo(1, 3);
    });
  }
});

describe('une diagonale seule ou un K travaillent dans les deux sens', () => {
  /*
   * ⚠ Dans une croix, le brin comprimé flambe et l'autre prend tout : la vérifier tendue
   * suffit. Une diagonale seule n'a pas de seconde : le vent contraire la comprime, et elle
   * sortait au même taux qu'une croix.
   */
  it('une croix ne se vérifie que tendue', () => {
    for (const { l } of lignes(projet(), 'CV')) {
      expect(l.nEd, l.mark).toBeGreaterThan(0);
      expect(l.ratios.flambement, l.mark).toBe(0);
    }
  });

  for (const forme of ['diagonale', 'k'] as const) {
    it(`forme « ${forme} » : flambement sur toute la longueur de la barre`, () => {
      const vues = lignes(projet({ forme }), 'CV');
      expect(new Set(vues.map(({ m }) => m.id.slice(0, 3)))).toEqual(new Set(['CVG', 'CVP', 'CVT']));
      for (const { l, m } of vues) {
        const profil = getProfile(l.profileId);
        const nb = nbRd(profil, 235, chi(profil, 235, profil.Iz, l.lcrZ, courbes(profil).z).chi);
        expect(l.lcrZ, l.mark).toBeCloseTo(longueur(m), 0);
        expect(l.ratios.flambement, l.mark).toBeCloseTo((Math.abs(l.nEd) * 1000) / nb, 3);
        expect(l.nEd, `${l.mark} : la compression gouverne`).toBeLessThan(0);
      }
    });
  }

  it('la palée par défaut, en diagonale seule, ne tient plus : le tube est bien trop fin', () => {
    const [palee] = lignes(projet({ forme: 'diagonale' }), 'CVP').map(({ l }) => l);
    expect(palee!.ratio).toBeGreaterThan(2);
    expect(palee!.gouverne).toBe('flambement');
  });

  it('le dimensionnement automatique lui trouve un tube qui tient', () => {
    const p = projet({ forme: 'diagonale' });
    const poste = postesActifs(p).find((x) => x.id === 'contreventement-wall')!;
    // Comprimée, un tube plus large et plus mince flambe moins à masse égale : on regarde tout.
    expect(poste.monotone).toBe(false);
    expect(postesActifs(projet()).find((x) => x.id === 'contreventement-wall')!.monotone).toBe(true);
    const { projet: retenu } = dimensionner(p);
    const [palee] = lignes(retenu, 'CVP').map(({ l }) => l);
    expect(palee!.ratio).toBeLessThanOrEqual(1);
  });
});

describe('le rapport dit comment', () => {
  it('ce que tient une croix de pignon, et ce qu’il ne compte pas', () => {
    const texte = runChecks(projet(), buildProject(projet())).hypotheses.join('\n');
    expect(texte).toContain('vent de travers');
    expect(texte).toContain('demi-travée');
  });

  it('qu’une diagonale seule est aussi vérifiée comprimée', () => {
    const p = projet({ forme: 'diagonale' });
    expect(runChecks(p, buildProject(p)).hypotheses.join('\n')).toMatch(/diagonale seule.*comprimé/);
  });
});
