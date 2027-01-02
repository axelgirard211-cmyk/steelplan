import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { JEU_GRUGEAGE } from '../../build/grugeages';
import type { StructuralModel } from '../../build/types';
import type { Member } from '../../geometry/member';
import { memberFrame } from '../../geometry/member';
import { dot, sub, v3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { FreeMember, ProjectParams } from '../../model/project';
import { deserializeProject, serializeProject } from '../../io/serialize';
import { ajuster } from '../ajuster';
import { boutVisible } from '../barres';
import type { Retouche } from '../carnet';
import { copier } from '../copier';
import { couper } from '../couper';
import { gruger, laisserBrute } from '../gruger';
import { translation } from '../mouvement';
import { deplacer } from '../mouvoir';
import { longueurVisible, mettreALongueur, placerLAbout } from '../regler';

/**
 * LES GESTES SUR UNE BARRE GRUGÉE TOUTE SEULE : son about recule de lui-même
 * devant l'âme, et ce recul n'est à personne. Recopié, il figerait la pièce.
 */
const barre = (id: string, profile: string, start: FreeMember['start'], end: FreeMember['end']): FreeMember => ({ id, profile, grade: 'S275', start, end, rotation: 0, label: id });
const PROJET: ProjectParams = {
  ...DEFAULT_PROJECT,
  freeMembers: [
    barre('P', 'IPE 300', v3(1000, 40000, 3000), v3(1000, 46000, 3000)),
    barre('S', 'IPE 200', v3(1000, 43000, 3050), v3(5000, 43000, 3050)),
  ],
};
const FACE = 7.1 / 2 + JEU_GRUGEAGE;
const apres = (r: Retouche | string | null, p = PROJET): { p: ProjectParams; m: StructuralModel } => {
  if (r === null || typeof r === 'string') throw new Error(`refusé : ${String(r)}`);
  const q = { ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d };
  return { p: q, m: buildProject(q) };
};
const la = (m: StructuralModel, id: string): Member => m.members.find((x) => x.id === id) as Member;
const M = buildProject(PROJET);

describe('une barre grugée toute seule', () => {
  it('suit la main : éloignée de sa porteuse, elle redevient entière', () => {
    const { p, m } = apres(deplacer(PROJET, M, ['LIBRE-S'], translation(v3(0, 0, 2000))));
    expect(la(m, 'LIBRE-S').notches).toHaveLength(0);
    expect(longueurVisible(la(m, 'LIBRE-S'))).toBeCloseTo(4000, 6);
    expect(p.freeMembers[1]).not.toHaveProperty('coupeDebut');
    const retour = apres(deplacer(p, m, ['LIBRE-S'], translation(v3(0, 0, -2000))), p);
    expect(la(retour.m, 'LIBRE-S').notches).toEqual(la(M, 'LIBRE-S').notches);
  });

  it('se recopie grugée le long de la porteuse, entière ailleurs', () => {
    const r = copier(PROJET, M, ['LIBRE-S'], [translation(v3(0, 1000, 0)), translation(v3(0, 0, 2000))]);
    const { p, m } = apres(r);
    const [pres, loin] = r.crees.map((id) => la(m, id)) as [Member, Member];
    expect(pres.notches).toHaveLength(1);
    expect(pres.mark).toBe(la(m, 'LIBRE-S').mark);
    expect(loin.notches).toHaveLength(0);
    expect(longueurVisible(loin)).toBeCloseTo(4000, 6);
    for (const x of p.freeMembers) expect(x).not.toHaveProperty('coupeDebut');
  });

  it('prend la longueur demandée, du côté grugé aussi', () => {
    const { m } = apres(mettreALongueur(PROJET, M, ['LIBRE-S'], 3900, 'start'));
    const s = la(m, 'LIBRE-S');
    expect(longueurVisible(s)).toBeCloseTo(3900, 4);
    expect(boutVisible(s, 'end').x).toBeCloseTo(5000, 4);
  });

  it('met son bout grugé à la coordonnée demandée', () => {
    const { m } = apres(placerLAbout(PROJET, M, 'LIBRE-S', 'start', 'x', 1060));
    expect(boutVisible(la(m, 'LIBRE-S'), 'start').x).toBeCloseTo(1060, 4);
  });

  it('coupée en deux, garde son grugeage au bout qui touche la porteuse', () => {
    const r = couper(PROJET, M, 'LIBRE-S', 2000);
    if (typeof r === 'string') throw new Error(r);
    const { m } = apres(r);
    const [a, b] = r.crees.map((id) => la(m, id)) as [Member, Member];
    expect(a.notches).toHaveLength(1);
    expect(boutVisible(a, 'start').x).toBeCloseTo(1000 + FACE, 4);
    expect(b.notches).toHaveLength(0);
  });

  it('ajustée à la main contre l’âme, garde sa longueur et sa semelle dégagée', () => {
    const { m } = apres(ajuster(PROJET, M, { piece: 'LIBRE-S', bout: 'start' }, { point: v3(1003.55, 43000, 3000), normale: v3(1, 0, 0) }));
    const s = la(m, 'LIBRE-S');
    expect(boutVisible(s, 'start').x).toBeCloseTo(1003.55, 4);
    expect(s.notches).toHaveLength(1);
  });

  it('laisse la place au grugeage donné à la main', () => {
    const { m } = apres(gruger(PROJET, M, 'LIBRE-S', { bout: 'start', longueur: 120, profondeur: 45, cote: 'sup' }));
    const s = la(m, 'LIBRE-S');
    expect(s.notches.map((n) => n.depth)).toEqual([45]);
    const f = memberFrame(s);
    expect(s.notches[0]!.s0).toBeCloseTo(dot(sub(boutVisible(s, 'start'), s.start), f.ax), 4);
  });

  it('se laisse brute, et se gruge de nouveau', () => {
    const { p, m } = apres(laisserBrute(PROJET, 'LIBRE-S', true));
    expect(la(m, 'LIBRE-S').notches).toHaveLength(0);
    // Le choix suit la pièce : copiée, coupée, enregistrée.
    const copie = copier(p, m, ['LIBRE-S'], [translation(v3(0, 1000, 0))]);
    expect(la(apres(copie, p).m, copie.crees[0] as string).notches).toHaveLength(0);
    const coupe = couper(p, m, 'LIBRE-S', 2000);
    if (typeof coupe === 'string') throw new Error(coupe);
    expect(la(apres(coupe, p).m, coupe.crees[0] as string).notches).toHaveLength(0);
    expect(deserializeProject(serializeProject(p)).project.retouches3d.barres['LIBRE-S']).toEqual({ sansGrugeage: true });
    const { p: q } = apres(laisserBrute(p, 'LIBRE-S', false), p);
    expect(q.retouches3d.barres).toEqual({});
  });
});
