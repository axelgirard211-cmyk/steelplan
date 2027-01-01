import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import type { StructuralModel } from '../../build/types';
import type { Member } from '../../geometry/member';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { angleDuProfil, boutVisible } from '../barres';
import { blocDeplace } from '../bloc';
import { copierTout } from '../ensemble';
import { piecesDe } from '../lexique';
import { rotation, translation } from '../mouvement';
import { deplacer } from '../mouvoir';
import { dimensionsDe, longueurVisible, mettreALongueur, orienter, placerLAbout, redimensionner } from '../regler';

const M = buildProject(DEFAULT_PROJECT);
const barre = (m: StructuralModel, id: string): Member => m.members.find((b) => b.id === id) as Member;
const panne = M.members.find((b) => b.role === 'panne') as Member;

describe('régler une barre par ses cotes', () => {
  it('met plusieurs barres à la même longueur, sans bouger leur autre bout', () => {
    const { freeMembers, retouches3d } = copierTout(DEFAULT_PROJECT, M, [panne.id], [translation(v3(0, 0, 3000)), translation(v3(0, 0, 5000))]);
    const p: ProjectParams = { ...DEFAULT_PROJECT, freeMembers, retouches3d };
    const m = buildProject(p);
    const ids = freeMembers.map((x) => `LIBRE-${x.id}`).filter((id) => barre(m, id).role === 'panne');
    expect(ids).toHaveLength(2);
    const r = mettreALongueur(p, m, ids, 4200, 'end');
    const n = buildProject({ ...p, ...r });
    for (const id of ids) {
      expect(longueurVisible(barre(n, id))).toBeCloseTo(4200, 1);
      expect(boutVisible(barre(n, id), 'start').x).toBeCloseTo(boutVisible(barre(m, id), 'start').x, 2);
    }
  });

  it('refuse une longueur dont il ne resterait rien', () => {
    expect(mettreALongueur(DEFAULT_PROJECT, M, [panne.id], 5, 'end')).toBeNull();
    // Un poteau dépasse son point de travail de 181 mm : ramené à 120 mm, il se retournerait.
    expect(mettreALongueur(DEFAULT_PROJECT, M, ['2-PG'], 120, 'start')).toBeNull();
    expect(mettreALongueur(DEFAULT_PROJECT, M, ['2-PG'], 300, 'start')).not.toBeNull();
  });

  it('mène un about à la coordonnée écrite, et laisse les deux autres', () => {
    const avant = boutVisible(barre(M, '2-PG'), 'start');
    const n = buildProject({ ...DEFAULT_PROJECT, ...placerLAbout(DEFAULT_PROJECT, M, '2-PG', 'start', 'z', avant.z - 250) });
    const apres = boutVisible(barre(n, '2-PG'), 'start');
    expect(apres.z).toBeCloseTo(avant.z - 250, 1);
    expect([apres.x, apres.y]).toEqual([expect.closeTo(avant.x, 1), expect.closeTo(avant.y, 1)]);
  });

  it('lit 0 sur un profil posé comme il se doit : poteau, traverse, lisse de long pan', () => {
    for (const id of ['2-PG', '2-PD', '2-TG', '2-TD', '2-CG', 'LI-00-0']) expect(angleDuProfil(barre(M, id))).toBeCloseTo(0, 6);
    // Une panne est posée d'équerre sur son rampant : elle penche de la pente, 10 %.
    expect(Math.abs(angleDuProfil(barre(M, 'PA-g3-1')))).toBeCloseTo(5.71, 2);
  });

  it('oriente un profil à l’angle écrit, où qu’il en soit', () => {
    const pentue = { profile: 'IPE 200', grade: 'S275', start: v3(0, 0, 9000), end: v3(3000, 4000, 11000), rotation: 30, label: '' } as const;
    const p: ProjectParams = { ...DEFAULT_PROJECT, freeMembers: [{ id: 'L1', ...pentue }] };
    const n = buildProject({ ...p, ...orienter(p, buildProject(p), ['LIBRE-L1'], 90) });
    expect(angleDuProfil(barre(n, 'LIBRE-L1'))).toBeCloseTo(90, 5);
    const debout = buildProject({ ...p, ...orienter(p, buildProject(p), ['LIBRE-L1'], 0) });
    expect(barre(debout, 'LIBRE-L1').up.z).toBeGreaterThan(0.8);
    expect(barre(n, 'LIBRE-L1').start).toEqual(v3(0, 0, 9000));
  });

  it('⚠ compte l’angle depuis la portée du bâtiment, où qu’on l’ait tourné', () => {
    const p: ProjectParams = { ...DEFAULT_PROJECT, ...deplacer(DEFAULT_PROJECT, M, piecesDe(M), rotation(v3(3000, 8000, 0), v3(0, 0, 1), 30)) };
    const m = buildProject(p);
    const mene = blocDeplace(p, m)?.mouvement ?? null;
    for (const id of ['2-PG', '2-TD', 'PT-01', 'LI-00-0']) expect(angleDuProfil(barre(m, id), mene), id).toBeCloseTo(0, 5);
    const n = buildProject({ ...p, ...orienter(p, m, ['2-PG', 'PT-01'], 90) });
    for (const id of ['2-PG', 'PT-01']) expect(angleDuProfil(barre(n, id), mene), id).toBeCloseTo(90, 5);
  });
});

describe('régler une tôle par ses dimensions', () => {
  it('élargit une platine de part et d’autre de son milieu, et laisse ses trous où ils sont', () => {
    const pl = M.plates.find((x) => x.id === '2-PG-PLA');
    if (!pl) throw new Error('platine absente');
    const { hauteur, largeur } = dimensionsDe(pl);
    const r = redimensionner(DEFAULT_PROJECT, M, pl.id, { largeur: largeur + 40 });
    if (typeof r === 'string') throw new Error(r);
    const q = buildProject({ ...DEFAULT_PROJECT, ...r }).plates.find((x) => x.id === pl.id);
    expect(q && dimensionsDe(q)).toEqual({ largeur: expect.closeTo(largeur + 40, 2), hauteur: expect.closeTo(hauteur, 2) });
    expect(q?.holes.map((h) => h.at)).toEqual(pl.holes.map((h) => h.at));
  });
});
