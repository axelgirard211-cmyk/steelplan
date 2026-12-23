import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { ETATS_MAX, figer, mettreDeCote, type EtatFige } from '../../model/etats';
import type { ProjectParams } from '../../model/project';
import { validateProject } from '../../model/validate';
import { CURRENT_VERSION } from '../migrate';
import { deserializeProject, serializeProject } from '../serialize';

/**
 * VARIANTES ET INDICES DANS LE FICHIER.
 *
 * ⚠ Une variante est un projet dans le projet : elle doit se relire aussi
 * sûrement que lui, ou dire laquelle est abîmée.
 */
const D = DEFAULT_PROJECT;
const ferme: ProjectParams = {
  ...D,
  frame: { ...D.frame, enabled: false, baseFixity: 'encastre' },
  truss: { ...D.truss, enabled: true },
};
const avec = (etats: readonly EtatFige[]): ProjectParams => ({ ...D, etats });
const lire = (o: unknown): ProjectParams => deserializeProject(JSON.stringify(o)).project;
const brut = (p: ProjectParams): Record<string, unknown> => JSON.parse(serializeProject(p)) as Record<string, unknown>;

describe('variantes et indices dans le fichier', () => {
  it('les relit sans perte, avec le projet qui les porte', () => {
    const p = mettreDeCote(avec([figer(D, 'indice', 'A', '2026-12-01')]), 'Ferme', '2026-12-22', ferme);
    const relu = deserializeProject(serializeProject(p)).project;
    expect(relu).toEqual(p);
    expect(relu.etats.map((e) => [e.genre, e.nom, e.date])).toEqual([
      ['indice', 'A', '2026-12-01'],
      ['variante', 'Ferme', '2026-12-22'],
    ]);
  });

  it('ouvre un fichier enregistré avant les variantes, avec une liste vide', () => {
    const { etats: _e, variante: _v, ...ancien } = brut(D);
    const p = lire(ancien);
    expect(p.etats).toEqual([]);
    expect(p.variante).toBe('');
  });

  it('migre une variante restée à un ancien format', () => {
    /*
     * ⚠ Au format 5, un projet n'avait ni couverture ni raidisseurs : la relire
     * sur les valeurs par défaut du format 6 lui en AJOUTERAIT.
     */
    const { enveloppe: _enveloppe, ...cinq } = brut(D);
    const o = { ...brut(D), etats: [{ id: 'etat-1', genre: 'variante', nom: 'Ancienne', date: '2026-01-01', projet: { ...cinq, version: 5 } }] };
    const v = lire(o).etats[0]!.projet;
    expect(v.version).toBe(CURRENT_VERSION);
    expect(v.enveloppe).toEqual(lire({ ...cinq, version: 5 }).enveloppe);
    expect(v.enveloppe).not.toEqual(D.enveloppe);
  });

  it('nomme la variante abîmée, et le champ', () => {
    const o = brut(avec([figer(D, 'variante', 'Ferme', '2026-12-22')]));
    const etat = (o.etats as { projet: { grid: Record<string, unknown> } }[])[0]!;
    etat.projet.grid.span = 'vingt mètres';
    expect(() => lire(o)).toThrow(/^Variante « Ferme » : .*grid\.span/s);
    const indice = brut(avec([figer(D, 'indice', 'B', '2026-12-22')]));
    (indice.etats as { projet: { version: number } }[])[0]!.projet.version = 99;
    expect(() => lire(indice)).toThrow(/^Indice « B » : /);
  });

  it('refuse un genre inconnu, et une liste qui n’en est pas une', () => {
    const o = brut(avec([figer(D, 'variante', 'Ferme', '2026-12-22')]));
    (o.etats as { genre: string }[])[0]!.genre = 'brouillon';
    expect(() => lire(o)).toThrow(/genre/);
    expect(() => lire({ ...brut(D), etats: [3] })).toThrow(/etats\[0\]/);
  });

  it('signale un fichier devenu une archive', () => {
    const trop = Array.from({ length: ETATS_MAX + 1 }, (_, i) => ({ ...figer(D, 'variante', `V${i}`, '2026-12-22'), id: `etat-${i}` }));
    expect(validateProject(avec(trop)).some((i) => i.path === 'etats')).toBe(true);
    expect(validateProject(avec(trop.slice(1))).some((i) => i.path === 'etats')).toBe(false);
  });
});
