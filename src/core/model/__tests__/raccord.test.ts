import { describe, expect, it } from 'vitest';
import type { EndPlateParams } from '../connections';
import { DEFAULT_PROJECT } from '../defaults';
import type { ProjectParams } from '../project';
import { getTemplate } from '../templates';
import { validateProject, type Issue } from '../validate';

/**
 * JOINT DE TRAVERSE — ce que la saisie en refuse.
 *
 * ⚠ De ses réglages, seul le nombre de rangées se contrôlait : le reste datait d'une éclisse
 * d'âme, qui n'avait ni files, ni pince, ni débord.
 */
const D = DEFAULT_PROJECT;
type Raccord = ProjectParams['connections']['splice'];
const avec = (r: Partial<Raccord>, p: ProjectParams = D): ProjectParams => ({
  ...p,
  connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true, ...r } },
});
const erreurs = (p: ProjectParams): Issue[] => validateProject(p).filter((i) => i.level === 'erreur');

describe('joint de traverse — réglages refusés', () => {
  it.each<[keyof Raccord, number]>([
    ['rows', 1],
    ['rows', 2.5],
    ['rows', 1_000_000],
    ['cols', 1000],
    ['cols', 3],
    ['cols', NaN],
    ['thickness', 0],
    ['edgeDistance', 20],
    ['gauge', 30],
    ['overhang', -5],
    ['position', 0],
    ['position', 100],
    ['position', NaN],
  ])('%s = %s se refuse à son champ, et seulement quand le joint est posé', (cle, v) => {
    const path = `connections.splice.${cle}`;
    expect(erreurs(avec({ [cle]: v })).map((i) => i.path)).toEqual([path]);
    expect(erreurs(avec({ [cle]: v, enabled: false }))).toEqual([]);
  });

  it('dit ce qu’il en est, avec les bornes', () => {
    const message = (r: Partial<Raccord>): string => erreurs(avec(r))[0]?.message ?? '';
    expect(message({ thickness: 0 })).toBe('L’épaisseur de la platine du joint de traverse se règle entre 5 et 150 mm (saisi : 0).');
    expect(message({ position: 100 })).toBe('La place du joint de traverse se règle entre 10 et 90 % (saisi : 100).');
  });

  it('compte les rangées qui tiennent entre les semelles de la traverse, sans jarret pour aider', () => {
    // Un IPE 360 laisse 270 mm entre les pinces de 45 : cinq rangées de M20 à 49 mm, pas huit.
    const trop = erreurs(avec({ rows: 8 }));
    expect(trop.map((i) => i.path)).toEqual(['connections.splice.rows']);
    expect(trop[0]?.message).toMatch(/^8 rangées de M20 ne tiennent pas sur la platine \(360 mm utiles, .*\) : réduire le nombre de rangées\.$/);
    expect(erreurs(avec({ rows: 5 }))).toEqual([]);
  });

  it('se pose tel quel sur les traverses de tous les gabarits', () => {
    for (const id of ['vierge', 'hangar-agricole', 'batiment-industriel', 'auvent-monopente']) {
      expect(erreurs(avec({}, getTemplate(id)!.build())), id).toEqual([]);
    }
  });
});

describe('portique de pignon à ses propres profils', () => {
  /*
   * ⚠ Les rangées ne se contrôlaient que sur la traverse courante. Les mêmes platines se
   * soudent sur celle du pignon : plus basse, ses boulons s'y chevauchaient sans un mot.
   */
  const pignon = (gableRafterProfile: string, p: ProjectParams = D): ProjectParams => ({
    ...p,
    frame: { ...p.frame, distinctGableFrame: true, gableRafterProfile, gableColumnProfile: p.frame.columnProfile },
  });
  const rangees = (e: EndPlateParams, rows: number): EndPlateParams => ({ ...e, rows });

  it('refuse des boulons qui ne tiennent pas sur sa traverse', () => {
    const sansJarret: ProjectParams = {
      ...D,
      frame: { ...D.frame, haunch: { ...D.frame.haunch, enabled: false }, ridgeHaunch: { ...D.frame.ridgeHaunch, enabled: false } },
      connections: { ...D.connections, rafterToColumn: rangees(D.connections.rafterToColumn, 4), ridge: rangees(D.connections.ridge, 4) },
    };
    expect(erreurs(sansJarret)).toEqual([]);
    const e = erreurs(pignon('IPE 160', sansJarret));
    expect(e.map((i) => i.path)).toEqual(['connections.rafterToColumn.rows', 'connections.ridge.rows']);
    expect(e[0]?.message).toMatch(/sur la platine de l’IPE 160 du pignon/);
  });

  it('au joint aussi', () => {
    const auJoint = (rows: number): string[] => erreurs(avec({ rows }, pignon('IPE 160'))).map((i) => i.path).filter((x) => x.includes('splice'));
    expect(auJoint(4)).toEqual(['connections.splice.rows']);
    expect(auJoint(2)).toEqual([]);
  });

  it('ne reproche rien à un pignon identique au courant', () => {
    expect(erreurs(avec({}, pignon(D.frame.rafterProfile)))).toEqual([]);
  });
});
