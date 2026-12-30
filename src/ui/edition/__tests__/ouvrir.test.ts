import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../core/build/buildProject';
import { rotation } from '../../../core/edition3d/mouvement';
import { planDuBatiment } from '../../../core/edition3d/plan';
import { distance, EZ, v3, type Vec3 } from '../../../core/math/vec3';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import type { Ouverture } from '../../../core/model/ouvertures';
import type { ProjectParams } from '../../../core/model/project';
import { essai, visee, type Essai } from './essai';

/**
 * PERCER UNE FAÇADE EN LA MONTRANT. ⚠ Une porte dessinée barre par barre laissait les lisses et le
 * bardage passer en travers : c'est l'ouverture du projet que la commande pose.
 */
const sans: ProjectParams = { ...DEFAULT_PROJECT, ouvertures: { ...DEFAULT_PROJECT.ouvertures, enabled: false, items: [] } };
const PORTE: Ouverture = { id: 'OU1', face: 'long-pan-gauche', type: 'porte', position: 2000, largeur: 900, hauteur: 2100, allege: 0 };
const items = (e: Essai): readonly Ouverture[] => e.depot.projet().ouvertures.items;
/** L'axe des lisses du long pan gauche, celui des paramètres. */
const nu = (e: Essai): number => (e.m().members.find((b) => b.role === 'lisse' && b.start.y < 0 && Math.abs(b.end.x - b.start.x) > 100) as { start: Vec3 }).start.y;
/** Entre deux points de l'espace, sans rien d'accroché. */
const tracer = (e: Essai, a: Vec3, b: Vec3): Essai => {
  e.tape('OU');
  e.clic(a);
  e.clic(b);
  return e;
};

describe('d’un coin à l’autre', () => {
  it('au sol, c’est une porte : ses lisses et son bardage s’interrompent', () => {
    const e = essai(sans);
    e.tape('PORTE');
    expect(e.s.lire().demande?.invite).toBe('Ouverture — premier coin, sur une façade ou au sol devant elle');
    e.clic(v3(2000, nu(e), 0));
    expect(e.s.lire().demande?.invite).toBe('Ouverture, long pan gauche — coin opposé, ou largeur et hauteur (900,2100)');
    e.tape('900,2100');
    expect(items(e)).toEqual([PORTE]);
    // Rien n'est posé pièce par pièce : la charpente est celle que donneraient les paramètres.
    expect([e.depot.projet().freeMembers, e.depot.projet().retouches3d]).toEqual([sans.freeMembers, sans.retouches3d]);
    expect(e.m().members).toEqual(buildProject(e.depot.projet()).members);
    expect(e.m().members.filter((b) => b.role === 'chevetre').map((b) => b.id)).toEqual(['OU1-MG', 'OU1-MD', 'OU1-LT']);
    // Et la croix qui passait devant s'écarte : cela se dit.
    expect(e.journal()).toMatch(/✓ Poser une ouverture\nOuverture OU1 posée : porte de 900 × 2\s100 mm, long pan gauche, position 2\s000 mm\.\nPalées de stabilité : travées 2 et 5, au lieu de 1 et 5\.$/);
    // Son cadre est choisi, prêt à être mené ; Ctrl+Z la retire toute.
    expect(e.s.selection()).toEqual(['OU1-MG', 'OU1-MD', 'OU1-LT']);
    e.tape('U');
    expect(e.depot.projet()).toEqual(sans);
  });

  it('large de deux mètres, un portail ; au-dessus du sol, un châssis', () => {
    const e = tracer(essai(sans), v3(1200, -200, 0), v3(5200, -200, 3500));
    tracer(e, v3(9000, -200, 1200), v3(7800, -200, 2100));
    expect(items(e)).toEqual([
      { ...PORTE, type: 'portail', position: 1200, largeur: 4000, hauteur: 3500 },
      { ...PORTE, id: 'OU2', type: 'chassis', position: 7800, largeur: 1200, hauteur: 900, allege: 1200 },
    ]);
  });

  it('montrée à peu près, elle tombe au centimètre et descend au sol ; accrochée à un point, elle y va', () => {
    const e = tracer(essai(sans), v3(2003.4, -260, 38), v3(2897, -180, 2104));
    expect(items(e)).toEqual([PORTE]);
    const f = essai(sans);
    f.tape('OU');
    f.clic(v3(2003.4, nu(f), 0), 'LI-00-0');
    f.tape('900,2100');
    expect(items(f)).toEqual([{ ...PORTE, position: 2003.4 }]);
  });

  it('sur chacune des quatre façades', () => {
    const [l, s] = [30_000, sans.grid.span];
    for (const [a, b, face, position] of [
      [v3(8000, s + 200, 0), v3(9000, s + 200, 2100), 'long-pan-droit', 8000],
      [v3(-250, 2500, 0), v3(-250, 3500, 2100), 'pignon-ouest', 2500],
      [v3(l + 250, 3500, 0), v3(l + 250, 2500, 2100), 'pignon-est', 2500],
    ] as const) {
      const e = tracer(essai(sans), a, b);
      expect(items(e), face).toEqual([{ ...PORTE, face, position, largeur: 1000 }]);
      expect(e.m().members.filter((x) => x.role === 'chevetre'), face).toHaveLength(3);
    }
  });

  it('le premier coin se montre sur une façade : ailleurs, elle le redemande', () => {
    const e = essai(sans);
    e.tape('OU');
    e.clic(v3(15_000, 10_000, 0));
    expect(e.journal()).toMatch(/Ouverture : montrez une façade, sur une lisse, sur un poteau de rive ou au sol à son pied\.$/);
    expect(e.s.lire().demande?.invite).toMatch(/premier coin/);
    e.clic(v3(2000, 300, 0));
    e.tape('900,2100');
    expect(items(e)).toEqual([PORTE]);
  });
});

describe('là où elle ne tient pas', () => {
  it('elle dit pourquoi, et garde le premier coin', () => {
    const e = essai(sans);
    e.tape('OU');
    e.clic(v3(5000, -200, 0));
    e.tape('2000,2100');
    expect(items(e)).toEqual([]);
    expect(e.journal()).toMatch(/Poser une ouverture : refusé\. Ouverture OU1 : rencontre le poteau de la file 2 à 6,00 m/);
    expect(e.s.lire().demande?.base).toEqual(v3(5000, expect.any(Number) as unknown as number, 0));
    e.tape('-1500,2100');
    expect(items(e)).toEqual([{ ...PORTE, position: 3500, largeur: 1500 }]);
    expect(e.s.lire().commande).toBeNull();
  });

  it('elle le montre avant que l’on clique', () => {
    const e = essai(sans);
    e.tape('OU');
    e.clic(v3(5000, -200, 0));
    const vu = (x: number): string | undefined => e.s.lire().demande?.apercu?.(visee(v3(x, -200, 2100))).texte;
    expect(vu(4000)).toMatch(/^Porte 1\s000 × 2\s100 mm, position 4\s000 mm$/);
    expect(vu(7000)).toMatch(/^Portail 2\s000 × 2\s100 mm, position 5\s000 mm : rencontre le poteau de la file 2 à 6,00 m$/);
    const [contour] = e.s.lire().demande?.apercu?.(visee(v3(4000, -200, 2100))).contours ?? [];
    expect(contour?.map((q) => [q.x, q.z])).toEqual([[4000, 0], [5000, 0], [5000, 2100], [4000, 2100]]);
  });
});

describe('avec celles que le projet a déjà', () => {
  it('éteintes, elles reviennent avec elle, et c’est dit', () => {
    // La seconde déborde de la façade : elle n'est pas percée, et ne revient pas.
    const deja = [{ ...PORTE, id: 'OU1', position: 14_000 }, { ...PORTE, id: 'OU2', position: 90_000 }];
    const e = tracer(essai({ ...sans, ouvertures: { ...sans.ouvertures, items: deja } }), v3(8000, -200, 0), v3(8900, -200, 2100));
    expect(items(e).map((o) => o.id)).toEqual(['OU1', 'OU2', 'OU3']);
    expect(e.journal()).toMatch(/Ouverture OU3 posée : .*\n⚠ Les ouvertures du projet étaient éteintes\. Reviennent aussi : OU1\.$/);
    // Allumées, il n'y a rien à en dire.
    tracer(e, v3(20_000, -200, 0), v3(20_900, -200, 2100));
    expect(e.journal()).toMatch(/Ouverture OU4 posée : [^\n]*$/);
  });
});

describe('selon ce que l’on regarde', () => {
  it('vue de face, on trace sur la façade que l’on regarde, où que tombe le point', () => {
    const e = essai(sans);
    e.s.fixerPlan(planDuBatiment('longpan', v3(0, -200, 0)));
    e.tape('OU');
    expect(e.s.lire().demande?.invite).toBe('Ouverture, long pan gauche — premier coin');
    e.tape('#2000,0', '900,2100');
    expect(items(e)).toEqual([PORTE]);
  });

  it('dans un bâtiment tourné, elle y suit ses files', () => {
    const e = essai(sans);
    const t = rotation(v3(0, 0, 0), EZ, 30);
    e.tape('TOUT', 'RO', '0,0', '30', 'OU');
    e.clic(t.point(v3(2003, -180, 12)));
    expect(e.s.lire().demande?.invite).toMatch(/^Ouverture, long pan gauche — coin opposé/);
    e.clic(t.point(v3(2898, -240, 2097)));
    expect(items(e)).toEqual([PORTE]);
    const voulu = buildProject({ ...sans, ouvertures: e.depot.projet().ouvertures });
    expect(Math.max(...voulu.members.map((b, i) => distance(t.point(b.start), e.m().members[i]?.start ?? v3(0, 0, 0))))).toBeLessThan(0.01);
    expect(e.m().constats).toEqual([]);
  });
});

describe('le cadre qu’elle pose', () => {
  it('à la première, il prend la hauteur des lisses du projet ; ensuite, il garde le profil choisi', () => {
    const lisses = { ...sans, secondary: { ...sans.secondary, rails: { ...sans.secondary.rails, profile: 'UPE 160' } } };
    const e = tracer(essai(lisses), v3(2000, -200, 0), v3(2900, -200, 2100));
    expect(items(e)).toHaveLength(1);
    const { profile } = e.depot.projet().ouvertures;
    expect(profile).toMatch(/ 160$/);
    tracer(e, v3(8000, -200, 0), v3(8900, -200, 2100));
    expect(e.depot.projet().ouvertures.profile).toBe(profile);
  });
});
