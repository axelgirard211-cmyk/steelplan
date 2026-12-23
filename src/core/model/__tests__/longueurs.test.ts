import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../defaults';
import { refusOuverture, type Ouverture } from '../ouvertures';
import type { ProjectParams } from '../project';
import { validateProject } from '../validate';

/**
 * LONGUEURS TAPÉES EN MÈTRES — tout se saisit en millimètres. « 20 » pour une portée
 * de 20 m doit le dire, à l'endroit où c'est tapé, et ne rien reprocher d'autre.
 */

type Retouche = (p: any) => void;
const avec = (r: Retouche): ProjectParams => {
  const p = structuredClone(DEFAULT_PROJECT) as any;
  r(p);
  return p as ProjectParams;
};
/** Ce que la saisie déclenche, en plus de ce que le projet de départ signale déjà. */
const signale = (r: Retouche): { path: string; level: string; message: string }[] => {
  const deja = new Set(validateProject(DEFAULT_PROJECT).map((i) => i.message));
  return validateProject(avec(r)).filter((i) => !deja.has(i.message));
};

describe('longueur tapée en mètres', () => {
  const cas: [string, string, Retouche, string, string][] = [
    ['la portée', 'grid.span', (p) => (p.grid.span = 20), '20 m', '20000'],
    ['l’entraxe des portiques', 'grid.baySpacing', (p) => (p.grid.baySpacing = 6), '6 m', '6000'],
    ['la hauteur à l’égout', 'grid.eaveHeight', (p) => (p.grid.eaveHeight = 4.5), '4,5 m', '4500'],
    ['l’entraxe des pannes', 'secondary.purlins.spacing', (p) => (p.secondary.purlins.spacing = 1.8), '1,8 m', '1800'],
    ['l’entraxe des lisses', 'secondary.rails.spacing', (p) => (p.secondary.rails.spacing = 1.5), '1,5 m', '1500'],
    ['l’entraxe des potelets', 'secondary.gablePosts.spacing', (p) => Object.assign(p.secondary.gablePosts, { mode: 'entraxe', spacing: 5 }), '5 m', '5000'],
    ['l’arase du soubassement', 'secondary.rails.sillHeight', (p) => (p.secondary.rails.sillHeight = 1), '1 m', '1000'],
    ['le jarret de genou', 'frame.haunch.length', (p) => (p.frame.haunch.length = 1.5), '1,5 m', '1500'],
    ['le jarret de faîtage', 'frame.ridgeHaunch.length', (p) => (p.frame.ridgeHaunch = { enabled: true, length: 0.8, depth: 600 }), '0,8 m', '800'],
    ['les barres du commerce', 'atelier.barreLaminee', (p) => (p.atelier.barreLaminee = 12), '12 m', '12000'],
    ['la tôle du commerce', 'atelier.toleLargeur', (p) => (p.atelier.toleLargeur = 1.5), '1,5 m', '1500'],
  ];

  it.each(cas)('%s : dit quoi écrire, là où c’est tapé, et rien d’autre', (_nom, path, retouche, lu, ecrire) => {
    const s = signale(retouche);
    expect(s.map((i) => `${i.level} ${i.path}`)).toEqual([`erreur ${path}`]);
    expect(s[0]?.message).toContain(`les longueurs se saisissent en millimètres, écrire ${ecrire} pour ${lu}.`);
  });

  it('ne propose pas une valeur que personne n’a voulue', () => {
    // 500 mm n'est pas une portée, et 500 m non plus : on dit seulement ce qui est attendu.
    const s = signale((p) => (p.grid.span = 500));
    expect(s.map((i) => i.path)).toEqual(['grid.span']);
    expect(s[0]?.message).toContain('au moins 1000 mm');
    expect(s[0]?.message).not.toContain('écrire');
  });

  it('ne relit pas un entraxe que la répartition n’emploie pas', () => {
    expect(signale((p) => Object.assign(p.secondary.gablePosts, { mode: 'nombre', spacing: 5 }))).toEqual([]);
  });

  it('accepte des lisses dès le sol, sans soubassement', () => {
    expect(signale((p) => (p.secondary.rails.sillHeight = 0)).filter((i) => i.path === 'secondary.rails.sillHeight')).toEqual([]);
  });

  it('le dit aussi d’une ouverture', () => {
    const portail: Ouverture = { id: 'OU1', face: 'long-pan-gauche', type: 'portail', position: 1000, largeur: 4000, hauteur: 4500, allege: 0 };
    const refus = (o: Partial<Ouverture>): string | null => refusOuverture({ ...portail, ...o }, DEFAULT_PROJECT.grid);
    expect(refus({})).toBeNull();
    expect(refus({ largeur: 4 })).toMatch(/^la largeur vaut 4 mm : .* écrire 4000 pour 4 m$/);
    expect(refus({ hauteur: 4.5 })).toMatch(/^la hauteur vaut 4,5 mm : .* écrire 4500 pour 4,5 m$/);
    expect(refus({ type: 'chassis', hauteur: 1200, allege: 1.2 })).toMatch(/^l’allège vaut 1,2 mm : .* écrire 1200 pour 1,2 m$/);
  });
});
