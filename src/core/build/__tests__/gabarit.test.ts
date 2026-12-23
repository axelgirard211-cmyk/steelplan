import { describe, expect, it } from 'vitest';
import { getProfile } from '../../catalog/index';
import { contourJarret } from '../../geometry/jarret';
import { fibreAbscissa, memberFrame, sectionPointAt } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { add, scale, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { buildingLength } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES, getTemplate } from '../../model/templates';
import { buildProject } from '../buildProject';
import { plateFrame } from '../connections/geom';
import { gabaritLibre } from '../gabarit';

/*
 * LE PASSAGE LIBRE : ce qu'un client demande en premier, et que la hauteur à l'égout ne dit pas.
 */

const D = DEFAULT_PROJECT;
const de = (p: ProjectParams) => gabaritLibre(buildProject(p));
const ferme = getTemplate('ferme-treillis')!.build();

/** Des points d'acier de tout le modèle : le long des arêtes de barres, coins des tôles et des jarrets. */
function acier(p: ProjectParams): Vec3[] {
  const m = buildProject(p);
  return [
    ...m.members.flatMap((b) => {
      const f = memberFrame(b);
      return sectionOutline(getProfile(b.profileId), 2).outer.flatMap((q) => {
        const [s0, s1] = [b.cutStart, b.cutEnd].map((c) => fibreAbscissa(f, b.start, c, q)) as [number, number];
        return [0, 0.25, 0.5, 0.75, 1].map((r) => sectionPointAt(f, b.start, s0 + r * (s1 - s0), q));
      });
    }),
    ...m.plates
      .filter((t) => t.kind !== 'platine-pied')
      .flatMap((t) => {
        const { u, v } = plateFrame(t);
        return t.outline.map((q) => add(t.origin, add(scale(u, q.y), scale(v, q.z))));
      }),
    ...m.haunches.flatMap((h) => Object.values(contourJarret(h))),
  ];
}

describe('passage libre', () => {
  it('s’arrête au premier acier : la platine du genou, qui pend sous le jarret', () => {
    // Poteaux de 400 mm. Égout à 6 m, 700 mm au genou, et 40 mm de platine en dessous.
    expect(de(D)).toEqual({ largeur: 19_600, nus: [200, 19_800], hauteur: 5460, sous: 'jarret', cote: 'droite' });
  });

  it('suit un poteau rentré ou effacé à la main', () => {
    const retouche = (barres: ProjectParams['retouches3d']['barres']) => buildProject({ ...D, retouches3d: { ...D.retouches3d, barres } });
    const rentre = { x: 0, y: 1000, z: 0 };
    const file3 = 2 * D.grid.baySpacing;
    expect(gabaritLibre(retouche({ '2-PG': { debut: rentre, fin: rentre } }), file3)).toMatchObject({ largeur: 18_600, nus: [1200, 19_800] });
    expect(gabaritLibre(retouche({ '2-PG': { efface: true } }), file3)).toMatchObject({ largeur: 0, hauteur: 5460 });
    const sansToit = Object.fromEntries([0, 1, 2, 3, 4, 5].flatMap((i) => [`${i}-TG`, `${i}-TD`].map((id) => [id, { efface: true as const }])));
    expect(gabaritLibre(retouche(sansToit))).toMatchObject({ largeur: 19_600, hauteur: 0 });
  });

  it('va jusque sous la traverse sans jarret, et sous l’entrait d’une ferme', () => {
    const sans = de({ ...D, frame: { ...D.frame, haunch: { ...D.frame.haunch, enabled: false } } });
    expect(sans.sous).toBe('traverse');
    expect(sans.hauteur).toBeGreaterThan(5780);
    expect(sans.hauteur).toBeLessThan(5820);
    // Entrait à 6 000 − 1 400 mm, moins sa demi-hauteur ; poteaux de 290 mm.
    const treillis = de(ferme);
    expect(treillis.sous).toBe('ferme');
    expect(treillis.largeur).toBe(ferme.grid.span - 290);
    expect(treillis.hauteur).toBeLessThan(ferme.grid.eaveHeight - ferme.truss.heightAtSupport);
  });

  it('dit de quel côté cela se joue : celui où la toiture est la plus basse', () => {
    expect(de(getTemplate('auvent-monopente')!.build())).toMatchObject({ sous: 'jarret', cote: 'gauche' });
    // Égouts au même niveau : plus le versant est raide, plus son jarret pend.
    const pentes = (slope: number, slopeRight: number): string => de({ ...D, grid: { ...D.grid, asymmetric: true, slope, slopeRight } }).cote;
    expect(pentes(5, 30)).not.toBe(pentes(30, 5));
  });

  it('se mesure aussi à une file donnée, quand le pignon a son propre portique', () => {
    const p: ProjectParams = {
      ...D,
      secondary: { ...D.secondary, gablePosts: { ...D.secondary.gablePosts, enabled: false } },
      frame: { ...D.frame, haunch: { ...D.frame.haunch, enabled: false }, distinctGableFrame: true, gableColumnProfile: 'HEA 400', gableRafterProfile: 'IPE 300' },
    };
    const m = buildProject(p);
    expect(gabaritLibre(m, 0).largeur).toBe(20_000 - getProfile('HEA 400').h);
    expect(gabaritLibre(m, p.grid.baySpacing).largeur).toBe(20_000 - getProfile('IPE 400').h);
    expect(gabaritLibre(m, 0).hauteur).toBeGreaterThan(gabaritLibre(m, p.grid.baySpacing).hauteur);
    expect(gabaritLibre(m).hauteur).toBe(gabaritLibre(m, p.grid.baySpacing).hauteur);
  });

  for (const t of TEMPLATES) {
    it(`${t.id} : rien ne descend plus bas entre deux portiques courants`, () => {
      const p = t.build();
      const { largeur, hauteur } = de(p);
      const [y0, y1] = [(p.grid.span - largeur) / 2, (p.grid.span + largeur) / 2];
      const dedans = acier(p).filter((q) => q.x > 500 && q.x < buildingLength(p.grid) - 500 && q.y > y0 + 1 && q.y < y1 - 1);
      const mini = Math.min(...dedans.map((q) => q.z));
      expect(mini).toBeGreaterThanOrEqual(hauteur);
      expect(mini).toBeLessThan(hauteur + 1);
    });
  }
});
