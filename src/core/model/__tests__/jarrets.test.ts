import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { seDecoupeDansSonProfil } from '../../geometry/jarret';
import { DEFAULT_PROJECT } from '../defaults';
import type { ProjectParams } from '../project';
import { TEMPLATES } from '../templates';
import { validateProject, type Issue } from '../validate';

/**
 * JARRETS SAISIS — ce que la forme demandée a d'impossible, et ce que son profil ne
 * peut pas donner.
 */

type Retouche = (p: any) => void;
const avec = (r: Retouche, base: ProjectParams = DEFAULT_PROJECT): ProjectParams => {
  const p = structuredClone(base) as any;
  r(p);
  return p as ProjectParams;
};
const sur = (p: ProjectParams, path: string): Issue[] => validateProject(p).filter((i) => i.path === path);
const niveaux = (p: ProjectParams, path: string): string[] => sur(p, path).map((i) => i.level);

describe('jarrets — la forme demandée', () => {
  it('refuse un jarret de faîtage moins haut que la traverse, ou plus long que le rampant', () => {
    // ⚠ Seul le jarret de genou était relu : à 350 mm sous un IPE 360, celui de faîtage sortait à l'envers.
    expect(niveaux(avec((p) => (p.frame.ridgeHaunch = { enabled: true, length: 800, depth: 350 })), 'frame.ridgeHaunch.depth')).toEqual(['erreur']);
    expect(niveaux(avec((p) => (p.frame.ridgeHaunch = { enabled: true, length: 12000, depth: 600 })), 'frame.ridgeHaunch.length')).toEqual(['erreur']);
    // Désactivé, il ne gêne personne.
    expect(sur(avec((p) => (p.frame.ridgeHaunch = { enabled: false, length: 12000, depth: 100 })), 'frame.ridgeHaunch.depth')).toEqual([]);
  });

  it('refuse deux jarrets qui se rejoignent sur le rampant', () => {
    const p = (genou: number, faitage: number) =>
      avec((q) => {
        q.frame.haunch = { enabled: true, length: genou, depth: 690 };
        q.frame.ridgeHaunch = { enabled: true, length: faitage, depth: 600 };
      });
    // Un rampant de 10 050 mm : 6 000 + 5 000 n'y tiennent pas, 5 000 + 4 000 si.
    expect(niveaux(p(6000, 5000), 'frame.ridgeHaunch.length')).toEqual(['erreur']);
    expect(sur(p(5000, 4000), 'frame.ridgeHaunch.length')).toEqual([]);
  });

  it('refuse les deux jarrets d’une seule pente quand ils se rejoignent, et le versant court d’un toit dissymétrique', () => {
    const auvent = (TEMPLATES.find((t) => t.id === 'auvent-monopente') as (typeof TEMPLATES)[number]).build();
    const a = (longueur: number): ProjectParams => avec((p) => (p.frame.haunch.length = longueur), auvent);
    // Une traverse de 7,5 m entre platines, un jarret à chaque bout.
    expect(niveaux(a(4000), 'frame.haunch.length')).toEqual(['erreur']);
    expect(sur(a(3500), 'frame.haunch.length')).toEqual([]);

    const b = (longueur: number): ProjectParams =>
      avec((p) => {
        Object.assign(p.grid, { asymmetric: true, slope: 10, slopeRight: 40 });
        p.frame.haunch.length = longueur;
      });
    // Faîtage à 16 m : le versant de droite n'en fait plus que quatre.
    expect(niveaux(b(4500), 'frame.haunch.length')).toEqual(['erreur']);
    expect(sur(b(3500), 'frame.haunch.length')).toEqual([]);
  });

  it('regarde aussi la traverse du portique de pignon', () => {
    const p = avec((q) => {
      q.frame.distinctGableFrame = true;
      q.frame.gableColumnProfile = q.frame.columnProfile;
      q.frame.gableRafterProfile = 'IPE 600';
      q.frame.haunch = { enabled: true, length: 1500, depth: 590 };
    });
    expect(niveaux(p, 'frame.haunch.depth')).toContain('erreur');
  });
});

describe('jarrets — le profil où ils se découpent', () => {
  const tousSortent = (p: ProjectParams): boolean => buildProject(p).haunches.every(seDecoupeDansSonProfil);

  it('ne dit rien des exemples : tous leurs jarrets sortent de leur traverse', () => {
    for (const t of TEMPLATES) {
      const p = t.build();
      expect(validateProject(p).filter((i) => /haunch/i.test(i.path)), t.id).toEqual([]);
      expect(tousSortent(p), t.id).toBe(true);
    }
  });

  it('ne promet pas de le découper dans un tube', () => {
    const [alerte] = sur(avec((p) => (p.frame.rafterProfile = 'RHS 200x100x6')), 'frame.haunch.depth');
    expect(alerte?.level).toBe('avertissement');
    expect(alerte?.message).toMatch(/profil en I ou en H/);
    expect(alerte?.message).not.toMatch(/Jusqu’à/);
  });

  it('avertit d’un jarret trop haut, et donne la hauteur à ne pas dépasser', () => {
    const exemples = ['vierge', 'auvent-monopente', 'batiment-industriel'].map((id) => (TEMPLATES.find((t) => t.id === id) as (typeof TEMPLATES)[number]).build());
    for (const base of exemples) {
      for (const cle of ['haunch', 'ridgeHaunch'] as const) {
        if (!base.frame[cle].enabled) continue;
        const a = (depth: number): ProjectParams => avec((p) => (p.frame[cle].depth = depth), base);
        const [alerte, ...autres] = sur(a(1400), `frame.${cle}.depth`);
        expect(alerte?.level).toBe('avertissement');
        expect(autres).toEqual([]);
        const limite = Number(/Jusqu’à (\d+) mm/.exec(alerte?.message ?? '')?.[1]);
        expect(limite, alerte?.message).toBeGreaterThan(base.frame[cle].depth - 1);
        // Le modèle construit dit la même chose, à cinq millimètres près.
        expect(sur(a(limite), `frame.${cle}.depth`), `${limite}`).toEqual([]);
        expect(tousSortent(a(limite))).toBe(true);
        expect(niveaux(a(limite + 5), `frame.${cle}.depth`)).toEqual(['avertissement']);
        expect(tousSortent(a(limite + 5))).toBe(false);
      }
    }
  });
});
