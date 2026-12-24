import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { teteBoulonnable } from '../../build/connections/potelets';
import { getProfile } from '../../catalog/index';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { isValid, validateProject } from '../../model/validate';
import { dimensionner, type Proposition } from '../dimensionner';
import { candidats, postesActifs, type Poste } from '../postes';
import { runChecks } from '../index';

/*
 * LE PORTIQUE DE PIGNON QUI A SES PROPRES PROFILS.
 *
 * ⚠ Ses poteaux et ses traverses partageaient les postes des portiques courants. Une traverse
 * de pignon trop faible, qu'aucun profil de traverse courante ne pouvait renforcer, faisait
 * dire « Aucun profil du catalogue ne tient pour : Traverses. Revoir la portée » ; et les
 * poteaux restaient bloqués à leur hauteur, celle que le pignon doit garder.
 */

const avec = (frame: Partial<ProjectParams['frame']>, grid: Partial<ProjectParams['grid']> = {}): ProjectParams => ({
  ...D,
  grid: { ...D.grid, ...grid },
  frame: { ...D.frame, distinctGableFrame: true, gableColumnProfile: D.frame.columnProfile, ...frame },
});
const poste = (p: ProjectParams, id: string): Poste => postesActifs(p).find((x) => x.id === id)!;
const detail = (prop: Proposition): string => prop.changements.map((c) => `${c.poste} ${c.avant} → ${c.apres} (${c.tauxApres.toFixed(2)})`).join(', ');

describe('postes d’un pignon qui a ses propres profils', () => {
  it('chaque traverse et chaque poteau a son poste, un seul, et c’est son profil qui s’y lit', () => {
    const p = avec({ columnProfile: 'HEB 300', gableColumnProfile: 'IPE 300' });
    const postes = postesActifs(p);
    for (const m of buildProject(p).members.filter((x) => x.role === 'traverse' || x.role === 'poteau')) {
      const siens = postes.filter((x) => x.concerne(m));
      expect(siens.map((x) => x.id), m.id).toHaveLength(1);
      expect((siens[0] as Poste).profil(p), m.id).toBe(m.profileId);
    }
  });

  it('régler un poste ne touche que ses pièces', () => {
    const p = avec({});
    const profils = (q: ProjectParams, id: string): string[] => [...new Set(buildProject(q).members.filter(poste(q, id).concerne).map((m) => m.profileId))];
    const pignon = poste(p, 'traverse-pignon').poser(p, 'IPE 300');
    expect(profils(pignon, 'traverse-pignon')).toEqual(['IPE 300']);
    expect(profils(pignon, 'traverse')).toEqual([D.frame.rafterProfile]);
  });

  it('sans portique de pignon distinct, tout reste au poste courant', () => {
    const ids = postesActifs(D).map((x) => x.id);
    expect(ids.filter((x) => x.includes('pignon'))).toEqual([]);
    for (const m of buildProject(D).members.filter((x) => x.role === 'traverse')) expect(poste(D, 'traverse').concerne(m), m.id).toBe(true);
  });

  it('le poteau courant change de hauteur, celui du pignon le suit ; de même hauteur, il garde le sien', () => {
    const p = avec({ columnProfile: 'HEB 300', gableColumnProfile: 'IPE 300' });
    expect(poste(p, 'poteau').poser(p, 'HEB 280').frame).toMatchObject({ columnProfile: 'HEB 280', gableColumnProfile: 'HEB 280' });
    const q = avec({ columnProfile: 'IPE 300', gableColumnProfile: 'IPE 300' });
    expect(poste(q, 'poteau').poser(q, 'HEB 300').frame).toMatchObject({ columnProfile: 'HEB 300', gableColumnProfile: 'IPE 300' });
  });

  it('une seule travée : ses deux portiques sont de pignon, et les poteaux courants ne commandent rien', () => {
    const p = avec({}, { nBays: 1 });
    expect(postesActifs(p).map((x) => x.id)).not.toContain('traverse');
    for (const m of buildProject(p).members.filter((x) => x.role === 'poteau')) expect(postesActifs(p).filter((x) => x.concerne(m)), m.id).toHaveLength(1);
    // Leur hauteur est libre : aucun poteau courant ne la leur impose.
    const pose = poste(p, 'poteau-pignon').poser(p, 'IPE 330');
    expect(isValid(validateProject({ ...pose, connections: { ...pose.connections, columnBase: { ...D.connections.columnBase, width: 300 } } }))).toBe(true);
    expect(buildProject(pose).members.filter((x) => x.role === 'poteau').every((x) => x.profileId === 'IPE 330')).toBe(true);
  });
});

/*
 * ⚠ Entre des poteaux à larges semelles, les potelets s'avancent jusqu'aux lisses, et leur tête
 * s'écarte d'autant de la traverse. Trop menus, ils n'ont plus la place d'y être boulonnés :
 * l'effort y est faible, le calcul seul les proposait.
 */
describe('dimensionnement des potelets entre des poteaux à larges semelles', () => {
  // Large et bas, potelets serrés : ses poteaux restent lourds, et un IPE 100 suffit à l'effort.
  const large = (columnProfile: string, potelets: string): ProjectParams => ({
    ...D,
    grid: { ...D.grid, nBays: 2, span: 24000, eaveHeight: 3000 },
    frame: { ...D.frame, columnProfile, rafterProfile: 'IPE 400' },
    secondary: { ...D.secondary, gablePosts: { ...D.secondary.gablePosts, profile: potelets, count: 17 } },
  });
  const potelets = (prop: Proposition): string => prop.projet.secondary.gablePosts.profile;

  it('ne descend pas sous le profil dont la tête se boulonne', () => {
    // Entre des IPE, l'effort décide seul.
    expect(potelets(dimensionner(large('IPE 400', 'IPE 160')))).toBe('IPE 100');
    // Entre des HEB, il lui faut encore la place de sa tête.
    const prop = dimensionner(large('HEB 300', 'IPE 200'));
    expect(teteBoulonnable(prop.projet, 'IPE 100'), detail(prop)).toBe(false);
    expect(teteBoulonnable(prop.projet, potelets(prop)), detail(prop)).toBe(true);
  });

  it('remplace un potelet dont la tête n’a pas la place de ses boulons, et dit pourquoi', () => {
    const prop = dimensionner(large('HEB 300', 'IPE 100'));
    const c = prop.changements.find((x) => x.poste === 'Potelets');
    expect(c, detail(prop)).toMatchObject({ avant: 'IPE 100', motif: 'place' });
    // Ce n'est pas l'effort : il tenait.
    expect(c!.tauxAvant).toBeLessThan(1);
    expect(prop.insuffisants).toEqual([]);
  });
});

describe('dimensionnement d’un pignon qui a ses propres profils', () => {
  it('renforce la traverse de pignon trop faible, et ne condamne pas les traverses courantes', () => {
    const p = avec({ gableRafterProfile: 'IPE 270' });
    const prop = dimensionner(p);
    expect(prop.insuffisants, detail(prop)).toEqual([]);
    expect(prop.tauxMax, detail(prop)).toBeLessThanOrEqual(1);
    const c = prop.changements.find((x) => x.poste === 'Traverses de pignon');
    expect(c, detail(prop)).toMatchObject({ avant: 'IPE 270', motif: 'renfort' });
    // Moitié de la toiture : elle reste plus légère que la traverse courante.
    expect(getProfile(c!.apres).G).toBeLessThan(getProfile(D.frame.rafterProfile).G);
  });

  it('allège les poteaux courants autant que sans pignon distinct', () => {
    const seul = dimensionner(D).projet.frame.columnProfile;
    expect(getProfile(seul).G).toBeLessThan(getProfile(D.frame.columnProfile).G);
    const prop = dimensionner(avec({ gableRafterProfile: D.frame.rafterProfile }));
    expect(prop.projet.frame.columnProfile, detail(prop)).toBe(seul);
    expect(getProfile(prop.projet.frame.gableColumnProfile).h).toBeCloseTo(getProfile(seul).h, 1);
    expect(isValid(validateProject(prop.projet))).toBe(true);
  });

  it('n’alourdit pas le bâtiment en allégeant ses poteaux courants', () => {
    /*
     * ⚠ HEB 300 courants, IPE 300 au pignon : descendre les premiers en HEB 280 impose les
     * seconds en HEB 280 aussi, deux fois et demie plus lourds que leur IPE.
     */
    const p = avec({ columnProfile: 'HEB 300', gableColumnProfile: 'IPE 300', gableRafterProfile: 'IPE 330' });
    const model = buildProject(p);
    expect(runChecks(p, model).maxRatio).toBeLessThanOrEqual(1);
    const prop = dimensionner(p);
    expect(prop.tauxMax, detail(prop)).toBeLessThanOrEqual(1);
    const memesPoteaux: ProjectParams = { ...prop.projet, frame: { ...prop.projet.frame, columnProfile: 'HEB 300', gableColumnProfile: 'IPE 300' } };
    expect(prop.masseApres, detail(prop)).toBeLessThanOrEqual(buildProject(memesPoteaux).stats.massKg + 1e-6);
  });

  it('dimensionne un bâtiment d’une seule travée', () => {
    const prop = dimensionner(avec({ gableRafterProfile: 'IPE 270' }, { nBays: 1 }));
    expect(prop.insuffisants, detail(prop)).toEqual([]);
    expect(prop.tauxMax, detail(prop)).toBeLessThanOrEqual(1);
    expect(isValid(validateProject(prop.projet))).toBe(true);
  });

  it('propose pour le pignon les mêmes familles que pour les portiques courants', () => {
    const p = avec({});
    expect(candidats(poste(p, 'traverse-pignon'))).toEqual(candidats(poste(p, 'traverse')));
    expect(candidats(poste(p, 'poteau-pignon'))).toEqual(candidats(poste(p, 'poteau')));
  });
});
