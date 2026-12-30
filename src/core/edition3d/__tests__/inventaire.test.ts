import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import type { StructuralModel } from '../../build/types';
import { anglesDeCoupe, lireCoupe } from '../../geometry/coupeDAbout';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { biaiser } from '../ajuster';
import type { Retouche } from '../carnet';
import { effacerTout, changerTout, copierTout, deplacerTout } from '../ensemble';
import { inventaire, nettoyer } from '../inventaire';
import { piecesDe } from '../lexique';
import { translation } from '../mouvement';
import { reprendreTrous, trousDe } from '../percer';

/** Enchaîne des retouches, chacune sur le modèle de la précédente. */
function faire(...l: ((p: ProjectParams, m: StructuralModel) => Retouche)[]): { p: ProjectParams; m: StructuralModel } {
  let p = DEFAULT_PROJECT;
  for (const f of l) p = { ...p, ...f(p, buildProject(p)) };
  return { p, m: buildProject(p) };
}

describe('inventaire des retouches', () => {
  it('ne dit rien d’un projet que la main n’a pas touché', () => {
    expect(inventaire(DEFAULT_PROJECT, buildProject(DEFAULT_PROJECT))).toEqual([]);
  });

  it('réunit sur une ligne les pièces du même genre changées de la même façon', () => {
    const { p, m } = faire(
      (q, n) => changerTout(q, n, ['1-PG', '2-PG', '3-PG'], { profil: 'IPE 450' }),
      (q, n) => changerTout(q, n, ['4-PG'], { profil: 'IPE 450', nuance: 'S355' }),
    );
    const l = inventaire(p, m);
    expect(l).toEqual([
      { etat: 'changee', genre: { sorte: 'barre', role: 'poteau' }, changements: ['profil'], ids: ['1-PG', '2-PG', '3-PG'] },
      { etat: 'changee', genre: { sorte: 'barre', role: 'poteau' }, changements: ['nuance', 'profil'], ids: ['4-PG'] },
    ]);
  });

  it('ne compte le bâtiment déplacé d’un bloc que pour une ligne, à part ce qu’on y a changé', () => {
    const { p, m } = faire(
      (q, n) => deplacerTout(q, n, piecesDe(n), translation(v3(12_000, 7000, 500))),
      (q, n) => changerTout(q, n, ['1-PG'], { profil: 'IPE 450' }),
    );
    expect(inventaire(p, m)).toEqual([
      { etat: 'changee', genre: { sorte: 'batiment' }, changements: ['place'], ids: piecesDe(m) },
      { etat: 'changee', genre: { sorte: 'barre', role: 'poteau' }, changements: ['profil'], ids: ['1-PG'] },
    ]);
  });

  it('dit ce qu’était une pièce effacée, et ne compte qu’une fois une pièce ajoutée puis percée', () => {
    const { p, m } = faire(
      (q, n) => effacerTout(q, n, ['PA-g3-1']),
      (q, n) => copierTout(q, n, ['2-PG'], [translation(v3(0, -3000, 0))]),
      (q, n) => {
        const id = `LIBRE-${q.freeMembers[0]?.id}`;
        return reprendreTrous(q, n, trousDe(q, n, id).slice(0, 1), { pas: v3(0, 0, 10) });
      },
    );
    const l = inventaire(p, m);
    expect(l.filter((x) => x.etat === 'effacee')).toEqual([{ etat: 'effacee', genre: { sorte: 'barre', role: 'panne' }, changements: [], ids: ['PA-g3-1'] }]);
    const barres = l.filter((x) => x.etat === 'ajoutee' && x.genre.sorte === 'barre').flatMap((x) => x.ids);
    expect(barres).toEqual(p.freeMembers.map((x) => `LIBRE-${x.id}`));
    expect(l.some((x) => x.etat === 'changee')).toBe(false);
  });
});

describe('nettoyer', () => {
  it('retire la retouche d’une pièce que le projet n’a plus, et elle seule', () => {
    const { p } = faire(
      (q, n) => deplacerTout(q, n, ['5-PG'], translation(v3(0, 0, 0.5))),
      (q, n) => changerTout(q, n, ['5-PG', '2-PG'], { nuance: 'S355' }),
    );
    // Deux travées de moins : la sixième file n'existe plus.
    const court: ProjectParams = { ...p, grid: { ...p.grid, nBays: 3 } };
    const m = buildProject(court);
    expect(m.constats.some((c) => c.piece === '5-PG' && c.nature === 'orpheline')).toBe(true);
    const net = { ...court, ...nettoyer(court, m) };
    expect(Object.keys(net.retouches3d.barres)).toEqual(['2-PG']);
    expect(buildProject(net).constats).toEqual([]);
  });

  it('garde les trous rebouchés qui existent encore', () => {
    const { p, m } = faire((q, n) => reprendreTrous(q, n, trousDe(q, n, '2-PG-PLA').slice(0, 2), 'reboucher'));
    const fiche = p.retouches3d.trousDeTole['2-PG-PLA'];
    if (!fiche) throw new Error('la platine devait avoir une fiche');
    const faux: ProjectParams = { ...p, retouches3d: { ...p.retouches3d, trousDeTole: { '2-PG-PLA': { ...fiche, rebouches: [...fiche.rebouches, '999:999'] } } } };
    const n = buildProject(faux);
    expect(n.constats.map((c) => c.nature)).toContain('orpheline');
    const net = nettoyer(faux, n);
    expect(net.retouches3d.trousDeTole['2-PG-PLA']?.rebouches).toEqual(fiche.rebouches);
    expect(m.constats.some((c) => c.nature === 'orpheline')).toBe(false);
  });

  it('laisse intact un projet qui n’a rien à retirer', () => {
    const { p, m } = faire((q, n) => changerTout(q, n, ['2-PG'], { nuance: 'S355' }));
    expect(nettoyer(p, m).retouches3d).toEqual(p.retouches3d);
  });
});

describe('biaiser', () => {
  it('donne à un about les deux biais demandés, sans changer sa longueur à l’axe', () => {
    const p: ProjectParams = { ...DEFAULT_PROJECT, freeMembers: [{ id: 'L1', profile: 'IPE 200', grade: 'S275', start: v3(0, -8000, 0), end: v3(4000, -8000, 0), rotation: 0, label: '' }] };
    const r = biaiser(p, buildProject(p), { piece: 'LIBRE-L1', bout: 'end' }, 30, -12);
    if (typeof r === 'string') throw new Error(r);
    const b = buildProject({ ...p, ...r }).members.find((x) => x.id === 'LIBRE-L1');
    if (!b) throw new Error('la barre a disparu');
    const { hauteur, largeur } = anglesDeCoupe(lireCoupe(b, 'end'), 'end');
    expect(hauteur).toBeCloseTo(30, 6);
    expect(largeur).toBeCloseTo(-12, 6);
    expect(b.end.x).toBeCloseTo(4000, 6);
    expect(lireCoupe(b, 'end').retrait).toBeCloseTo(0, 6);
  });

  it('refuse une coupe que la scie ne fait pas', () => {
    const p: ProjectParams = { ...DEFAULT_PROJECT, freeMembers: [{ id: 'L1', profile: 'IPE 200', grade: 'S275', start: v3(0, -8000, 0), end: v3(4000, -8000, 0), rotation: 0, label: '' }] };
    expect(biaiser(p, buildProject(p), { piece: 'LIBRE-L1', bout: 'start' }, 85, 0)).toBe('biais');
  });
});
