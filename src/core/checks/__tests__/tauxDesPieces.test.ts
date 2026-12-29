import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { changerTout, effacerTout } from '../../edition3d/ensemble';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { runChecks } from '../index';
import { bilanDesTaux, tauxDuProjet } from '../tauxDesPieces';
import { resultatDe } from '../types';

const M = buildProject(DEFAULT_PROJECT);
const LUS = tauxDuProjet(DEFAULT_PROJECT);
const TAUX = LUS.pieces;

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
    expect(structuredClone(LUS)).toEqual(LUS);
    expect(Object.keys(TAUX)).toHaveLength(M.members.length + M.haunches.length + M.plates.length);
  });

  it('désigne ce qui ne tient plus, sans le confondre avec ce qui ne se vérifie pas', () => {
    expect(bilanDesTaux(LUS).tombent).toEqual([]);
    const r = effacerTout(DEFAULT_PROJECT, M, ['2-PG']);
    const b = bilanDesTaux(tauxDuProjet({ ...DEFAULT_PROJECT, freeMembers: r.freeMembers, retouches3d: r.retouches3d }));
    // Le reste du portique, et les huit lisses qui s'accrochaient à ce poteau.
    const lisses = M.members.filter((m) => /^LI-0\d-[12]$/.test(m.id)).map((m) => m.id);
    expect(lisses).toHaveLength(8);
    expect(new Set(b.tombent)).toEqual(new Set(['2-PD', '2-TG', '2-TD', '2-CG', '2-CD', ...lisses]));
  });

  it('compte ce qui dépasse, et nomme la pièce la plus chargée', () => {
    const pieces = { a: { taux: 1.2, note: '' }, b: { taux: 0.4, note: '' }, c: { taux: 1.01, note: '' }, d: { taux: null, note: 'hors plan' } };
    expect(bilanDesTaux({ pieces, assemblages: [] })).toEqual({ tombent: [], depassent: ['a', 'c'], assemblages: [], pire: { taux: 1.2, ids: ['a'] } });
    expect(bilanDesTaux({ pieces: {}, assemblages: [] })).toEqual({ tombent: [], depassent: [], assemblages: [], pire: null });
    const { pire } = bilanDesTaux(LUS);
    expect(pire?.taux).toBeCloseTo(runChecks(DEFAULT_PROJECT, M).maxRatio, 6);
  });

  it('compte aussi les assemblages : une barre changée peut en mettre un à refaire', () => {
    const r = changerTout(DEFAULT_PROJECT, M, ['5-PG'], { profil: 'HEA 300' });
    const lus = tauxDuProjet({ ...DEFAULT_PROJECT, freeMembers: r.freeMembers, retouches3d: r.retouches3d });
    const b = bilanDesTaux(lus);
    expect(b.depassent).toEqual([]);
    expect(b.assemblages).toHaveLength(1);
    expect(b.pire?.assemblage).toBe(b.assemblages[0]);
    expect(b.pire?.taux).toBe(Math.max(...lus.assemblages.map((a) => a.taux)));
  });
});
