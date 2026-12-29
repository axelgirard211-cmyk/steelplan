import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { SITE_PAR_DEFAUT } from '../../model/site';
import { getTemplate } from '../../model/templates';
import { isValid, validateProject } from '../../model/validate';
import { dimensionner } from '../dimensionner';
import { dimensionnerAssemblages } from '../dimensionnerAssemblages';
import { runChecks } from '../index';

/**
 * DIMENSIONNEMENT DES ASSEMBLAGES.
 *
 * ⚠ Le cas de départ est RÉEL : le bâtiment industriel, profils dimensionnés,
 * sortait avec ses pieds de poteaux à 1,51 et ses attaches de contreventement à
 * 1,42 sous un site Eurocode courant — et le dimensionnement se disait fini.
 */

const eurocode = (p: ProjectParams): ProjectParams => ({ ...p, site: { ...SITE_PAR_DEFAUT, mode: 'eurocode' } });

/**
 * Le bâtiment industriel tel qu'on le saisit : ses profils, et les assemblages
 * d'un projet neuf. Le gabarit, lui, est livré avec les siens déjà réglés.
 */
function industrielBrut(): ProjectParams {
  const g = (getTemplate('batiment-industriel') as { build: () => ProjectParams }).build();
  const c = DEFAULT_PROJECT.connections;
  return { ...g, connections: { ...c, columnBase: { ...c.columnBase, length: 700, width: 400 } } };
}

describe('réglage des assemblages', () => {
  const industriel = dimensionner(eurocode(industrielBrut())).projet;
  const avant = runChecks(industriel, buildProject(industriel)).assemblages;
  const r = dimensionnerAssemblages(industriel);
  const apres = runChecks(r.projet, buildProject(r.projet)).assemblages;

  it('fait passer sous 1,00 les assemblages que les profils seuls laissaient en défaut', () => {
    expect(avant.some((a) => a.ratio > 1)).toBe(true);
    expect(apres.filter((a) => a.ratio > 1).map((a) => `${a.libelle} ${a.ratio.toFixed(2)}`)).toEqual([]);
    expect(r.insolubles).toEqual([]);
    expect(r.tauxMax).toBeLessThanOrEqual(1);
  });

  it('agit sur le réglage du mode de ruine, et dit ce qu’il a changé', () => {
    // Pied : la platine qui plie s'épaissit.
    const pied = r.reglages.find((x) => x.reglage === 'épaisseur de la platine de pied');
    expect(pied).toBeDefined();
    expect(r.projet.connections.columnBase.thickness).toBeGreaterThan(industriel.connections.columnBase.thickness);
    for (const x of r.reglages) {
      expect(x.avant).not.toBe(x.apres);
      expect(x.tauxApres).toBeLessThan(x.tauxAvant);
      expect(x.assemblages.length).toBeGreaterThan(0);
    }
  });

  it('rend un projet valide, dont les barres restent vérifiées', () => {
    expect(isValid(validateProject(r.projet))).toBe(true);
    expect(runChecks(r.projet, buildProject(r.projet)).maxRatio).toBeLessThanOrEqual(1);
  });

  it('ne touche à rien quand tout passe', () => {
    // Ce qui sort d'un premier réglage passe : le second n'a plus rien à faire.
    const p = dimensionnerAssemblages(dimensionner(DEFAULT_PROJECT).projet).projet;
    expect(runChecks(p, buildProject(p)).assemblages.every((a) => a.ratio <= 1)).toBe(true);
    const rien = dimensionnerAssemblages(p);
    expect(rien.reglages).toEqual([]);
    expect(rien.projet).toBe(p);
    expect(rien.evaluations).toBe(1);
  });

  it('prend le bras de levier du jarret au genou, et le cordon de semelle passe', () => {
    /*
     * ⚠ Le genou du projet par défaut, en site Eurocode, sortait à 1,10 sur son
     * cordon de semelle : l'effort était pris sur la hauteur de la traverse
     * seule, quand le jarret double presque le bras de levier.
     */
    const p = eurocode(DEFAULT_PROJECT);
    const genou = runChecks(p, buildProject(p)).assemblages.find((a) => a.id === 'genou');
    expect(genou?.ratio).toBeLessThan(1);
    const semelle = genou?.verifs.find((v) => v.nom.startsWith('cordon de semelle'));
    const sansJarret: ProjectParams = { ...p, frame: { ...p.frame, haunch: { ...p.frame.haunch, enabled: false } } };
    const nu = runChecks(sansJarret, buildProject(sansJarret)).assemblages.find((a) => a.id === 'genou');
    expect(nu?.verifs.find((v) => v.nom.startsWith('cordon de semelle'))?.ratio).toBeGreaterThan((semelle?.ratio ?? 0) * 1.5);
  });

  it('nomme l’assemblage qu’aucun réglage ne corrige, avec la voie à suivre', () => {
    // Une neige de 20 kN/m² : aucun réglage de platine ne tient le moment du genou.
    const p: ProjectParams = { ...DEFAULT_PROJECT, loads: { ...DEFAULT_PROJECT.loads, loads: { ...DEFAULT_PROJECT.loads.loads, neige: 20 } } };
    const r2 = dimensionnerAssemblages(p);
    const i = r2.insolubles.find((x) => x.assemblage.includes('genou'));
    expect(i?.ratio).toBeGreaterThan(1);
    expect(i?.conseil.length).toBeGreaterThan(10);
  });

  it('pose les raidisseurs qui manquent au genou d’un projet ancien', () => {
    /*
     * ⚠ Un fichier d'avant les raidisseurs s'ouvre sans eux, et la compression du jarret,
     * sous la neige, dépasse de 2 % ce que tient l'âme nue du poteau. En tête, le plat où se
     * pose la première panne raidit déjà : la paire du bas suffit, sans toucher aux boulons.
     */
    const c = DEFAULT_PROJECT.connections;
    const ancien: ProjectParams = { ...DEFAULT_PROJECT, connections: { ...c, raidisseurs: { ...c.raidisseurs, bas: false, haut: false } } };
    /*
     * Sans panne sur le poteau, sa tête est ouverte. Le genou y sort à 1,34 sous le vent de
     * soulèvement : la compression arrive en haut d'un poteau qui s'arrête là.
     */
    const { purlins } = DEFAULT_PROJECT.secondary;
    const ouvert: ProjectParams = { ...ancien, secondary: { ...ancien.secondary, purlins: { ...purlins, enabled: false } } };
    for (const [p, attendu] of [
      [ancien, ['raidisseurs du poteau au droit du jarret', 'aucun', 'soudés']],
      [ouvert, ['plat de fermeture en tête du poteau', 'aucun', 'soudé']],
    ] as const) {
      const genou = runChecks(p, buildProject(p)).assemblages.find((a) => a.id === 'genou');
      expect(genou?.gouverne).toMatch(/écrasement de l’âme du poteau/);
      expect(genou?.ratio).toBeGreaterThan(1);
      const r3 = dimensionnerAssemblages(p);
      expect(r3.insolubles).toEqual([]);
      expect(r3.tauxMax).toBeLessThanOrEqual(1);
      expect(r3.reglages.map((x) => [x.reglage, x.avant, x.apres])).toEqual([attendu]);
      expect(r3.projet.connections.rafterToColumn).toEqual(c.rafterToColumn);
    }
  });

  it('rapproche les files de boulons avant d’en ajouter, sans mordre le congé du poteau', () => {
    const g = (getTemplate('auvent-monopente') as { build: () => ProjectParams }).build();
    const c = DEFAULT_PROJECT.connections;
    const p = eurocode({ ...g, frame: { ...g.frame, haunch: { ...g.frame.haunch, enabled: false } }, connections: { ...c, rafterToColumn: { ...c.rafterToColumn, rows: 4 } } });
    const r4 = dimensionnerAssemblages(p);
    expect(r4.reglages.map((x) => x.reglage)).toEqual(['entraxe des files de boulons — genou']);
    expect(r4.projet.connections.rafterToColumn.gauge).toBeGreaterThanOrEqual(75);
    expect(r4.tauxMax).toBeLessThanOrEqual(1);
  });

  it('dit pourquoi l’âme du poteau ne passe pas, plutôt que d’empiler des boulons', () => {
    // L'auvent sans son jarret : aucune rangée de plus ne soulage une âme cisaillée.
    const g = (getTemplate('auvent-monopente') as { build: () => ProjectParams }).build();
    const r5 = dimensionnerAssemblages({ ...g, frame: { ...g.frame, haunch: { ...g.frame.haunch, enabled: false } } });
    const i = r5.insolubles.find((x) => x.assemblage.includes('genou'));
    expect(i?.gouverne).toMatch(/cisaillement de l’âme du poteau/);
    expect(i?.conseil).toMatch(/jarret plus haut/);
  });

  it('prend des tiges plus grosses que M30 quand la classe 8.8 n’y suffit plus', () => {
    const p: ProjectParams = {
      ...DEFAULT_PROJECT,
      grid: { ...DEFAULT_PROJECT.grid, eaveHeight: 12_000, baySpacing: 8_000 },
      frame: { ...DEFAULT_PROJECT.frame, columnProfile: 'IPE 450', baseFixity: 'encastre' },
    };
    const { projet, insolubles } = dimensionnerAssemblages(p);
    expect(insolubles.filter((x) => x.assemblage.startsWith('Pied'))).toEqual([]);
    expect(projet.connections.columnBase.anchorClass).toBe('8.8');
    expect(projet.connections.columnBase.anchorDiameter).toBe(36);
  });

  it('règle aussi le joint d’une traverse en deux tronçons', () => {
    const c = DEFAULT_PROJECT.connections;
    const p: ProjectParams = { ...DEFAULT_PROJECT, connections: { ...c, splice: { ...c.splice, enabled: true, thickness: 8 } } };
    const joint = (q: ProjectParams): number => runChecks(q, buildProject(q)).assemblages.find((a) => a.id === 'raccord')!.ratio;
    expect(joint(p)).toBeGreaterThan(1);
    const r6 = dimensionnerAssemblages(p);
    expect(r6.insolubles).toEqual([]);
    expect(joint(r6.projet)).toBeLessThanOrEqual(1);
    expect(r6.reglages.map((x) => [x.reglage, x.assemblages])).toContainEqual(['épaisseur de platine — joint de traverse', ['Joint de continuité de la traverse']]);
    expect(r6.projet.connections.ridge).toEqual(c.ridge);
  });

  it('dit de déplacer le joint, ou de renforcer la traverse, quand c’est elle qui cède', () => {
    // Au ras du jarret d'une traverse trop faible, la semelle comprimée est à bout.
    const c = DEFAULT_PROJECT.connections;
    const p: ProjectParams = {
      ...DEFAULT_PROJECT,
      loads: { ...DEFAULT_PROJECT.loads, loads: { ...DEFAULT_PROJECT.loads.loads, neige: 3 } },
      connections: { ...c, splice: { ...c.splice, enabled: true, position: 80, thickness: 30, rows: 5, bolt: { d: 24, cls: '10.9' }, edgeDistance: 50 } },
    };
    const i = dimensionnerAssemblages(p).insolubles.find((x) => x.assemblage.startsWith('Joint'));
    expect(i?.gouverne).toMatch(/^compression de la semelle de la traverse/);
    expect(i?.conseil).toMatch(/déplacer le joint/);
  });

  it('se demande au dimensionnement automatique', () => {
    const prop = dimensionner(eurocode(industrielBrut()), { assemblages: true });
    expect(prop.assemblages?.reglages.length).toBeGreaterThan(0);
    expect(prop.assemblages?.tauxMax).toBeLessThanOrEqual(1);
    expect(prop.projet.connections.columnBase.thickness).toBe(r.projet.connections.columnBase.thickness);
  });
});
