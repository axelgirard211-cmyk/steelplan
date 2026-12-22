import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { effacerTout } from '../../edition3d/ensemble';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { runChecks } from '../index';
import { bilanDesTaux, tauxDesPieces } from '../tauxDesPieces';
import { resultatDe } from '../types';

const M = buildProject(DEFAULT_PROJECT);
const TAUX = tauxDesPieces(DEFAULT_PROJECT);

describe('taux de travail pièce par pièce', () => {
  it('donne à chaque barre le chiffre du rapport, et ce qui la gouverne', () => {
    const r = runChecks(DEFAULT_PROJECT, M);
    for (const b of M.members) {
      const { ligne } = resultatDe(r, b);
      expect(TAUX[b.id]?.taux).toBe(ligne?.ratio ?? null);
    }
    expect(TAUX['2-TG']?.taux).toBeGreaterThan(0.2);
    expect(TAUX['2-TG']?.note).not.toBe('');
  });

  it('dit pourquoi une pièce n’en a pas', () => {
    const muettes = M.members.filter((b) => TAUX[b.id]?.taux === null);
    for (const b of muettes) expect(TAUX[b.id]?.note.length, b.id).toBeGreaterThan(5);
  });

  it('passe d’un fil à l’autre : rien que des chiffres et des phrases', () => {
    expect(structuredClone(TAUX)).toEqual(TAUX);
    expect(Object.keys(TAUX)).toHaveLength(M.members.length + M.haunches.length + M.plates.length);
  });

  it('désigne ce qui ne tient plus, sans le confondre avec ce qui ne se vérifie pas', () => {
    expect(bilanDesTaux(TAUX).tombent).toEqual([]);
    const r = effacerTout(DEFAULT_PROJECT, M, ['2-PG']);
    const b = bilanDesTaux(tauxDesPieces({ ...DEFAULT_PROJECT, freeMembers: r.freeMembers, retouches3d: r.retouches3d }));
    expect(new Set(b.tombent)).toEqual(new Set(['2-PD', '2-TG', '2-TD', '2-CG', '2-CD']));
  });

  it('compte ce qui dépasse, et nomme la pièce la plus chargée', () => {
    expect(bilanDesTaux({ a: { taux: 1.2, note: '' }, b: { taux: 0.4, note: '' }, c: { taux: 1.01, note: '' }, d: { taux: null, note: 'hors plan' } })).toEqual({ tombent: [], depassent: ['a', 'c'], pire: { taux: 1.2, ids: ['a'] } });
    expect(bilanDesTaux({})).toEqual({ tombent: [], depassent: [], pire: null });
    const { pire } = bilanDesTaux(TAUX);
    expect(pire?.taux).toBeCloseTo(runChecks(DEFAULT_PROJECT, M).maxRatio, 6);
  });
});
