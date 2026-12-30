import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, cross, dot, scale, type Vec3 } from '../../math/vec3';
import type { ProjectParams } from '../../model/project';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { systemeEnveloppe } from '../../model/enveloppe';
import { TEMPLATES } from '../../model/templates';
import { buildProject } from '../buildProject';
import { buildEnveloppe, nuDeFacade } from '../enveloppe';
import { piedDeLAttache } from '../connections/porteurs';
import { riveDeToiture } from '../secondaire/pannes';
import type { Plate } from '../types';

/**
 * LA RIVE DE TOITURE ET LE BARDAGE.
 *
 * ⚠ La panne de rive et la console qui la porte se posaient au débord demandé,
 * sans regarder le bardage : sur le projet livré, le dos du bac est à 360 mm de
 * l'axe, la panne allait à 385 et la console à 418. La tôle de façade était
 * percée à chaque portique, et la panne la traversait sur toute sa longueur.
 */

function sommetsDeBarre(m: Member): Vec3[] {
  const f = memberFrame(m);
  return sectionOutline(getProfile(m.profileId)).outer.flatMap((q) =>
    [m.cutStart, m.cutEnd].map((c) => sectionPointAt(f, m.start, fibreAbscissa(f, m.start, c, q), q)),
  );
}

function sommetsDeTole(pl: Plate): Vec3[] {
  const n = scale(cross(pl.u, pl.v), pl.thickness / 2);
  return pl.outline.flatMap((q) => {
    const c = add(pl.origin, add(scale(pl.u, q.y), scale(pl.v, q.z)));
    return [add(c, n), add(c, scale(n, -1))];
  });
}

/** Une lisse en Z, dont le centre de gravité n'est pas à mi-hauteur, avance d'un millimètre. */
const TOLERANCE = 1.2;

/** Aciers qui dépassent le dos d'une façade bardée, et de combien (mm). */
function depassements(p: ProjectParams): Record<string, number> {
  const m = buildProject(p);
  const pieces = [
    ...m.members.map((x) => ({ nom: x.role, sommets: sommetsDeBarre(x) })),
    ...m.plates.map((x) => ({ nom: x.kind, sommets: sommetsDeTole(x) })),
  ];
  const out: Record<string, number> = {};
  for (const pan of buildEnveloppe(p).filter((x) => x.nature === 'bardage')) {
    for (const x of pieces) {
      const d = Math.max(...x.sommets.map((v) => dot(v, pan.normale) - dot(pan.origine, pan.normale)));
      if (d > TOLERANCE) out[`${pan.id} / ${x.nom}`] = Math.max(out[`${pan.id} / ${x.nom}`] ?? 0, Math.round(d));
    }
  }
  return out;
}

const avec = (f: (p: ProjectParams) => ProjectParams): ProjectParams => f(DEFAULT_PROJECT);
const debord = (p: ProjectParams, eaveOverhang: number): ProjectParams => ({
  ...p,
  secondary: { ...p.secondary, purlins: { ...p.secondary.purlins, eaveOverhang } },
});
const profils = (p: ProjectParams, poteau: string, lisse: string, panne: string): ProjectParams => ({
  ...p,
  frame: { ...p.frame, columnProfile: poteau },
  secondary: { ...p.secondary, rails: { ...p.secondary.rails, profile: lisse }, purlins: { ...p.secondary.purlins, profile: panne } },
});

describe('rive de toiture et bardage', () => {
  for (const t of TEMPLATES) {
    it(`rien ne traverse le bardage — ${t.nom}`, () => {
      expect(depassements(t.build())).toEqual({});
    });
  }

  it('suit le poteau, la lisse, la panne et la pente sans que l’on reprenne le débord', () => {
    for (const [poteau, lisse, panne, pente] of [
      ['IPE 330', 'UPE 120', 'IPE 140', 5],
      ['HEA 200', 'UPE 200', 'IPE 220', 15],
      ['IPE 600', 'UPE 160', 'Z 200x2.0', 10],
      ['IPE 450', 'Z 200x2.0', 'IPE 180', 25],
    ] as const) {
      const p = avec((d) => ({ ...profils(d, poteau, lisse, panne), grid: { ...d.grid, slope: pente, slopeRight: pente } }));
      expect(depassements(p), `${poteau}, ${lisse}, ${panne}, ${pente} %`).toEqual({});
      expect(riveDeToiture(p).panne, poteau).toBeGreaterThan(100);
    }
  });

  it('garde le débord demandé quand la place y est', () => {
    const p = debord(DEFAULT_PROJECT, 200);
    expect(riveDeToiture(p)).toMatchObject({ panne: 200, place: 'demandee' });
    expect(depassements(p)).toEqual({});
  });

  it('passe la panne devant le bardage dès que le débord le permet, bac et jeu compris', () => {
    const { devantDes } = riveDeToiture(DEFAULT_PROJECT);
    const p = debord(DEFAULT_PROJECT, devantDes!);
    expect(riveDeToiture(p)).toMatchObject({ panne: devantDes, place: 'devant' });
    const { epaisseur } = systemeEnveloppe(p.enveloppe.bardage.systeme);
    const dehors = -(nuDeFacade(p, 'long-pan-gauche') + epaisseur);
    const rive = buildProject(p).members.filter((m) => (m.role === 'panne' || m.role === 'attache') && m.start.y < dehors);
    // 5 travées de panne et 6 échantignolles, toutes au-delà du bac.
    expect(rive.map((m) => m.role).sort()).toEqual([...Array<string>(6).fill('attache'), ...Array<string>(5).fill('panne')]);
    for (const m of rive) expect(Math.max(...sommetsDeBarre(m).map((v) => v.y))).toBeLessThan(dehors);
    // Un cheveu en dessous, elle revient derrière : jamais dans l'épaisseur du bac.
    expect(depassements(debord(DEFAULT_PROJECT, devantDes! - 1))).toEqual({});
  });

  it('ne pose ni panne ni console de rive là où elles ne tiennent pas', () => {
    // Une lisse de 80 ne laisse que huit centimètres derrière le bac, et la tête d'un IPE 240 n'en offre pas douze.
    const p = debord(profils(DEFAULT_PROJECT, 'IPE 240', 'UPE 80', 'IPE 160'), 250);
    expect(riveDeToiture(p)).toMatchObject({ panne: 0, porteur: 0, place: 'serree' });
    expect(buildProject(p).members.some((m) => m.role === 'console')).toBe(false);
    // Le pied, dessiné pour un IPE 400, dépasse sous ce poteau-là : la rive, non.
    expect(Object.keys(depassements(p)).filter((x) => !x.endsWith('platine-pied'))).toEqual([]);
  });

  it('pose la panne de rive sur la tête d’un poteau assez profond, sans console', () => {
    const p = profils(DEFAULT_PROJECT, 'IPE 400', 'UPE 80', 'IPE 160');
    expect(riveDeToiture(p)).toMatchObject({ panne: 185, porteur: 0, place: 'logee' });
    const m = buildProject(p).members;
    expect(m.some((x) => x.role === 'console')).toBe(false);
    expect(m.find((x) => x.id === 'AT-g0-1')?.porteur).toBe('1-PG');
    expect(depassements(p)).toEqual({});
  });

  it('porte toute l’échantignolle de rive sur la console', () => {
    const m = buildProject(DEFAULT_PROJECT).members;
    const console = m.find((x) => x.role === 'console' && x.end.y < 0)!;
    const attache = m.filter((x) => x.role === 'attache').sort((a, b) => a.start.y - b.start.y)[0]!;
    // Le pied de l'aile dressée : les sommets de la cornière les plus bas.
    const s = sommetsDeBarre(attache);
    const bas = Math.min(...s.map((v) => v.z));
    const pied = Math.min(...s.filter((v) => v.z < bas + 3).map((v) => v.y));
    const boutDeSemelle = Math.min(...sommetsDeBarre(console).map((v) => v.y));
    expect(boutDeSemelle).toBeLessThan(pied - 10);
  });

  /*
   * ⚠ La console se démonte du poteau : une échantignolle à cheval sur leur joint, ou dont le
   * cordon le déborde, soude ensemble deux pièces livrées séparément, ou empêche la console de
   * plaquer. À 20 % sur le projet livré, son aile tombait cinq millimètres de chaque côté.
   */
  const EN_PENTE = (d: ProjectParams, pente: number): ProjectParams => ({ ...d, grid: { ...d.grid, slope: pente, slopeRight: pente } });

  it('pose l’échantignolle de rive d’un seul côté du joint de la console, cordon compris', () => {
    for (const poteau of ['IPE 330', 'IPE 400', 'HEA 200', 'HEB 260']) {
      for (let pente = 4; pente <= 32; pente += 2) {
        const p = avec((d) => EN_PENTE(profils(d, poteau, 'UPE 160', 'IPE 160'), pente));
        const { panne, porteur } = riveDeToiture(p);
        if (panne === 0) continue;
        const m = buildProject(p).members;
        for (const cote of ['g', 'd'] as const) {
          const pied = Math.abs(piedDeLAttache(m.find((x) => x.id === `AT-${cote}0-1`)!).y - (cote === 'g' ? 0 : p.grid.span));
          const auJoint = pied - getProfile(poteau).h / 2;
          // Cinq millimètres de demi-aile, sept de cordon au moins.
          expect(Math.abs(auJoint), `${poteau}, ${pente} %, ${cote}`).toBeGreaterThan(12);
          // Sur la tête du poteau, elle n'a que faire d'une console ; au-delà, il lui en faut une.
          expect(porteur > 0, `${poteau}, ${pente} %`).toBe(auJoint > 0);
          expect(m.some((x) => x.role === 'console'), `${poteau}, ${pente} %`).toBe(auJoint > 0);
        }
      }
    }
  });

  it('couvre la panne de rive en entier, même sans bardage', () => {
    const p = avec((d) => debord({ ...d, enveloppe: { ...d.enveloppe, bardage: { ...d.enveloppe.bardage, enabled: false } } }, 800));
    const versant = buildEnveloppe(p).find((x) => x.id === 'versant-gauche')!;
    const panne = buildProject(p).members.filter((m) => m.role === 'panne').sort((a, b) => a.start.y - b.start.y)[0]!;
    expect(riveDeToiture(p)).toMatchObject({ panne: 800, place: 'demandee' });
    expect(versant.origine.y + p.enveloppe.couverture.saillieEgout).toBeCloseTo(Math.min(...sommetsDeBarre(panne).map((v) => v.y)), 0);
  });
});
