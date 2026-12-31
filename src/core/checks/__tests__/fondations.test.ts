import { describe, expect, it } from 'vitest';
import { actionsElementaires } from '../../analysis/loadCases';
import { buildProject } from '../../build/buildProject';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { ridgeHeight } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { groupesDAppuis, listeDeReperes, surLeMassif } from '../fondations';
import { runChecks } from '../index';
import type { EnveloppeAppui } from '../reactions';

/**
 * CE QUE LA CHARPENTE REND AUX MASSIFS, action par action.
 *
 * ⚠ Le tableau écrivait sur une même ligne la compression d'une combinaison et
 * la poussée d'une AUTRE : « 81,1 kN — −49,2 kN — ELU-1 », quand la poussée
 * d'ELU-1 vaut 33,9 dans l'autre sens. Le béton se dimensionne sur un torseur,
 * pas sur trois maximums qui ne coexistent jamais.
 */

const verifier = (p: ProjectParams) => runChecks(p, buildProject(p));
const P = DEFAULT_PROJECT;
const R = verifier(P);
const encastre: ProjectParams = { ...P, frame: { ...P.frame, baseFixity: 'encastre' } };
const eurocode: ProjectParams = { ...P, site: { ...P.site, mode: 'eurocode' } };

const appui = (r: { reactions: readonly EnveloppeAppui[] }, repere: string): EnveloppeAppui => r.reactions.find((a) => a.repere === repere)!;
const seul = (a: EnveloppeAppui, action: string) => surLeMassif(a.elementaires!.find((e) => e.combinaison.startsWith(action))!);

describe('actions élémentaires, non pondérées', () => {
  it('se recombinent : Σ γ × R(action) = R(combinaison), au défaut d’aplomb près', () => {
    /*
     * Le solveur est linéaire : si une action manquait, ou si un cas de vent ou
     * de demi-neige avait été confondu avec un autre, la somme ne tomberait pas.
     * Seul le défaut d'aplomb (EN 1993-1-1 § 5.3.2) s'ajoute aux combinaisons :
     * φ × la charge verticale, soit 1/200 de celle-ci au plus.
     */
    let comparees = 0;
    for (const p of [encastre, eurocode, ...TEMPLATES.map((t) => t.build())]) {
      const r = verifier(p);
      const files = new Set(r.reactions.map((a) => a.repere.slice(1)));
      for (const f of files) {
        const pieds = r.reactions.filter((a) => a.repere.slice(1) === f);
        for (const comb of r.combinations) {
          const nom = `${comb.id} — ${comb.label}`;
          const somme = (g: 'fz' | 'fy'): number => pieds.reduce((t, a) => t + a.cas!.find((c) => c.combinaison === nom)![g], 0);
          const recombinee = (g: 'fz' | 'fy'): number =>
            pieds.reduce(
              (t, a) =>
                t +
                actionsElementaires([comb]).reduce(
                  (u, cas) => u + (comb.factors[cas.id as keyof typeof comb.factors] ?? 0) * a.elementaires!.find((x) => x.combinaison === cas.label)![g],
                  0,
                ),
              0,
            );
          expect(recombinee('fz'), `file ${f}, ${nom}`).toBeCloseTo(somme('fz'), 6);
          expect(Math.abs(recombinee('fy') - somme('fy')), `file ${f}, ${nom}`).toBeLessThanOrEqual(Math.max(0, somme('fz')) / 200 + 1e-6);
          comparees += 1;
        }
      }
    }
    expect(comparees).toBeGreaterThan(500);
  });

  it('portent la charge saisie : la neige du projet, sur la travée du portique', () => {
    // La toiture déborde des axes : on prend sa projection sur le portique lui-même.
    const ys = buildProject(P)
      .members.filter((m) => (m.role === 'traverse' || m.role === 'console') && Math.abs(m.start.x - 2 * P.grid.baySpacing) < 1)
      .flatMap((m) => [m.start.y, m.end.y]);
    const projection = Math.max(...ys) - Math.min(...ys);
    expect(projection).toBeGreaterThan(P.grid.span);
    const attendu = (P.loads.loads.neige * projection * P.grid.baySpacing) / 1e6;
    expect(seul(appui(R, 'A3'), 'S —').n + seul(appui(R, 'B3'), 'S —').n).toBeCloseTo(attendu, 1);
    // Une file de rive n'en porte que la moitié.
    expect(seul(appui(R, 'A1'), 'S —').n + seul(appui(R, 'B1'), 'S —').n).toBeCloseTo(attendu / 2, 1);
  });

  it('donnent l’action SUR le massif : la gravité écarte les pieds, le vent les pousse dans son sens', () => {
    for (const r of [R, verifier(encastre)]) {
      expect(seul(appui(r, 'A3'), 'G').v).toBeLessThan(0);
      expect(seul(appui(r, 'B3'), 'G').v).toBeGreaterThan(0);
      const vent = [seul(appui(r, 'A3'), 'W —'), seul(appui(r, 'B3'), 'W —')];
      // La pression saisie sur la façade d'une travée, au poids de la toiture près.
      const pression = (P.loads.loads.ventPression * P.grid.eaveHeight * P.grid.baySpacing) / 1e6;
      expect(vent[0]!.v + vent[1]!.v).toBeCloseTo(pression, 0);
    }
    // Pieds encastrés : le vent de A vers B renverse vers B, l'autre vers A. L'aspiration
    // de la toiture, symétrique, tord les deux pieds en sens contraires : elle s'annule.
    const r = verifier(encastre);
    const renversement = (action: string): number => seul(appui(r, 'A3'), action).m + seul(appui(r, 'B3'), action).m;
    expect(renversement('W —')).toBeGreaterThan(10);
    expect(renversement('W⁻')).toBeCloseTo(-renversement('W —'), 6);
  });

  it('restent toutes sous l’enveloppe quand chacune domine : 1,35 G + 1,50 × elle', () => {
    /*
     * ⚠ En vent saisi, la neige dominante ne s'examinait qu'avec le vent, dont la
     * succion la soulage : le pied du bâtiment industriel poussait de 54,0 kN
     * sous 1,35 G + 1,50 S et le tableau s'arrêtait à 48,5.
     */
    for (const p of [encastre, eurocode, ...TEMPLATES.map((t) => t.build())]) {
      for (const a of verifier(p).reactions) {
        const g = a.elementaires!.find((e) => e.combinaison.startsWith('G —'))!;
        for (const x of a.elementaires!.filter((e) => /^[QSW]/.test(e.combinaison) && !e.combinaison.startsWith('Sacc'))) {
          const domine = (k: 'fz' | 'fy' | 'm'): number => 1.35 * g[k] + 1.5 * x[k];
          expect(domine('fz'), `${a.repere} N ${x.combinaison}`).toBeLessThanOrEqual(a.compression.fz + 1e-6);
          expect(Math.abs(domine('fy')), `${a.repere} V ${x.combinaison}`).toBeLessThanOrEqual(Math.abs(a.horizontal.fy) + 1e-6);
          expect(Math.abs(domine('m')), `${a.repere} M ${x.combinaison}`).toBeLessThanOrEqual(Math.abs(a.moment.m) + 1e-6);
        }
      }
    }
  });

  it('chargent de même deux massifs symétriques', () => {
    // Le défaut d'aplomb ne penchait que vers B : A1 recevait 47,1 kN et B1 47,3.
    for (const r of [R, verifier(encastre)]) {
      for (const [a, b] of [['A1', 'B1'], ['A3', 'B3']] as const) {
        const [ga, gb] = [a, b].map((k) => groupesDAppuis([appui(r, k)])[0]!);
        for (const cas of ['N maxi', 'Soulèvement', 'V maxi']) {
          const ligne = (g: typeof ga) => g!.enveloppe.find((l) => l.extremes.includes(cas))!;
          expect(ligne(ga).n, `${a} ${cas}`).toBeCloseTo(ligne(gb).n, 6);
          expect(ligne(ga).v, `${a} ${cas}`).toBeCloseTo(-ligne(gb).v, 6);
        }
      }
    }
  });
});

describe('appuis groupés', () => {
  const groupes = groupesDAppuis(R.reactions);

  it('réunissent les appuis de mêmes efforts, sans en perdre un seul', () => {
    expect(groupes.map((g) => listeDeReperes(g.reperes))).toEqual(['A1, A6', 'B1, B6', 'A2 à A5', 'B2 à B5']);
    for (const t of TEMPLATES) {
      const r = verifier(t.build());
      const vus = groupesDAppuis(r.reactions).flatMap((g) => g.reperes);
      expect([...vus].sort(), t.id).toEqual(r.reactions.map((a) => a.repere).sort());
    }
  });

  it('ne mélangent pas deux combinaisons sur une ligne', () => {
    for (const p of [encastre, eurocode, ...TEMPLATES.map((t) => t.build())]) {
      const r = verifier(p);
      for (const g of groupesDAppuis(r.reactions)) {
        const a = appui(r, g.reperes[0]!);
        for (const l of g.enveloppe) {
          const cas = a.cas!.filter((c) => c.combinaison === l.combinaison).map(surLeMassif);
          expect(cas, `${a.repere} ${l.cas}`).toContainEqual({ n: l.n, v: l.v, m: l.m });
          expect(l.combinaison).toMatch(/^ELU/);
        }
        // Une combinaison qui gouverne deux efforts ne s'écrit qu'une fois.
        expect(new Set(g.enveloppe.map((l) => l.combinaison)).size).toBe(g.enveloppe.length);
        const extremes = g.enveloppe.flatMap((l) => l.extremes);
        expect(extremes).toEqual(expect.arrayContaining(['N maxi', 'V maxi']));
      }
    }
  });
});

describe('désignation des cas extrêmes', () => {
  it('dit une seule fois « maxi » quand une combinaison gouverne plusieurs efforts', () => {
    // Le tableau écrivait « N maxi et V maxi et M maxi ».
    const industriel = TEMPLATES.find((t) => t.id === 'batiment-industriel')!.build();
    expect(groupesDAppuis([appui(verifier(industriel), 'A3')])[0]!.enveloppe.map((l) => l.cas)).toEqual(['N, V et M maxi', 'Soulèvement']);
    expect(groupesDAppuis([appui(R, 'A3')])[0]!.enveloppe.map((l) => l.cas)).toEqual(['N maxi', 'Soulèvement et V maxi']);
  });
});

describe('liste de repères', () => {
  it('suit les files, même quand les pieds arrivent portique par portique', () => {
    expect(listeDeReperes(['A1', 'B1', 'A2', 'B2', 'A3', 'B3'])).toBe('A1 à A3, B1 à B3');
    expect(listeDeReperes(['A10', 'A9', 'A2'])).toBe('A2, A9, A10');
    expect(listeDeReperes(['B4'])).toBe('B4');
  });
});

describe('palées de stabilité', () => {
  it('rendent aux fondations la moitié du vent de pignon, partagée entre elles', () => {
    /*
     * ⚠ Leur effort n'était écrit nulle part : le béton d'une travée contreventée
     * se coulait comme celui des autres.
     */
    const g = P.grid;
    const pignon = (g.span * (g.eaveHeight + ridgeHeight(g))) / 2 / 1e6; // m²
    const total = P.loads.loads.ventPression * pignon; // kN
    expect(R.palees).toHaveLength(4);
    expect(R.palees.reduce((t, x) => t + x.h, 0)).toBeCloseTo(total / 2, 6);
    expect(R.palees.map((x) => x.pieds.join('-')).sort()).toEqual(['A1-A2', 'A5-A6', 'B1-B2', 'B5-B6']);
    // Équilibre de la palée autour d'un pied : H × hauteur = N × travée.
    for (const x of R.palees) {
      expect(x.n / x.h).toBeGreaterThan((g.eaveHeight * 0.9) / g.baySpacing);
      expect(x.n / x.h).toBeLessThanOrEqual(g.eaveHeight / g.baySpacing);
    }
  });

  it('se taisent quand le long-pan n’est pas contreventé', () => {
    const p: ProjectParams = { ...P, bracing: { ...P.bracing, wall: { ...P.bracing.wall, enabled: false } } };
    expect(verifier(p).palees).toEqual([]);
  });
});

describe('potelets', () => {
  it('donnent leur poids propre et le vent sans coefficient', () => {
    for (const a of R.piedsDeFacade) {
      expect(a.v / a.ventSeul).toBeCloseTo(1.5, 6);
      expect(a.n / a.poids).toBeCloseTo(1.35, 6);
    }
  });

  it('gardent leur poids quand aucun vent n’est saisi', () => {
    const calme = verifier({ ...P, loads: { ...P.loads, loads: { ...P.loads.loads, ventPression: 0, ventDepression: 0 } } });
    expect(calme.piedsDeFacade.map((a) => a.mark)).toEqual(R.piedsDeFacade.map((a) => a.mark));
    for (const a of calme.piedsDeFacade) expect(a.poids).toBeGreaterThan(1);
  });
});

describe('liste de repères', () => {
  it('abrège les files qui se suivent', () => {
    expect(listeDeReperes(['A1'])).toBe('A1');
    expect(listeDeReperes(['A2', 'A3'])).toBe('A2, A3');
    expect(listeDeReperes(['A2', 'A3', 'A4', 'A9', 'B1'])).toBe('A2 à A4, A9, B1');
    expect(listeDeReperes(['A9', 'A10', 'A11'])).toBe('A9 à A11');
  });
});
