import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { plateFrame } from '../../build/connections/geom';
import { getProfile } from '../../catalog/index';
import { runChecks } from '../../checks/index';
import type { Hole } from '../../geometry/holes';
import { memberFrame } from '../../geometry/member';
import { dot, sub } from '../../math/vec3';
import { DEFAULT_PROJECT as P } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { ligneDeTrace } from '../../model/trusquinage';
import { buildSheets } from '../buildSheets';
import { nombreDeTrace, traceEnTravers } from '../barre/trace';
import { encombrementSection } from '../barre/vue';
import { DrawScene, pt, type Pt } from '../scene';
import { ordonnees, planDeVues } from '../sheets/coupes';
import { elementsAFabriquer, type ElementFabrication } from '../sheets/element';
import { sheetFabrication } from '../sheets/fabrication';

/**
 * COTES EN TRAVERS — depuis une ligne que l'atelier peut marquer. L'axe d'un I est
 * au milieu de sa hauteur ; le centre de gravité d'une cornière n'est nulle part :
 * la section d'une membrure cotait son trou « 31 depuis l'axe ».
 */

const barre = (profileId: string, trous: readonly Pick<Hole, 'at' | 'through'>[]) => ({
  profileId,
  holes: trous.map((t): Hole => ({ s: 100, d: 14, part: 'aile', from: 'x', ...t })),
});

describe('origine des cotes en travers', () => {
  it('prend l’axe d’un I, de part et d’autre', () => {
    const t = traceEnTravers(barre('IPE 160', [{ at: { y: -20, z: -77 }, through: 'z' }, { at: { y: 20, z: -77 }, through: 'z' }, { at: { y: 0, z: 32 }, through: 'y' }]));
    expect(t).toMatchObject({ ligne: { y: 0, z: 0, nom: 'l’axe du profil' }, haut: [], bas: [-20, 20], ame: [32] });
  });

  it('prend le talon d’une cornière', () => {
    const l = getProfile('L 120x120x12');
    if (l.shape !== 'L') throw new Error('cornière attendue');
    const t = traceEnTravers(barre(l.id, [{ at: { y: -l.cy + 6, z: 65 - l.cz }, through: 'y' }]));
    expect(t.ligne.nom).toBe('le talon');
    expect(t.ame).toEqual([65]);
  });

  it('prend le dos de l’âme d’un U, et le milieu de sa hauteur', () => {
    const u = getProfile('UPE 180');
    if (u.shape !== 'U') throw new Error('U attendu');
    const t = traceEnTravers(barre(u.id, [{ at: { y: 38 - u.cy, z: 85 }, through: 'z' }, { at: { y: 0, z: -40 }, through: 'y' }]));
    expect(t.ligne.nom).toBe('le dos de l’âme');
    expect(t.haut).toEqual([38]);
    expect(t.ame).toEqual([-40]);
  });

  it('prend le dos de l’âme et la face du dessous d’un Z', () => {
    const z = getProfile('Z 200x2.0');
    if (z.shape !== 'Z') throw new Error('Z attendu');
    const t = traceEnTravers(barre(z.id, [{ at: { y: 34 - z.cy, z: -z.cz + 1 }, through: 'z' }, { at: { y: 0, z: 60 - z.cz }, through: 'y' }]));
    expect(t.bas).toEqual([34]);
    expect(t.ame).toEqual([60]);
  });

  it('écrit le demi-millimètre au lieu de l’arrondir d’un seul côté', () => {
    expect([-37.5, 37.5, 37.48].map(nombreDeTrace)).toEqual(['37,5', '37,5', '37,5']);
    expect([-20, 20.000001, 133.9, 37.3].map(nombreDeTrace)).toEqual(['20', '20', '134', '37']);
  });
});

/*
 * ⚠ Écartés les uns des autres de part et d'autre de leur milieu, deux nombres proches de la ligne de
 * trace passaient par-dessus : l'un se lisait barré par l'axe, ou du mauvais côté de lui.
 */
describe('nombres écrits près de la ligne de trace', () => {
  const ecrits = (valeurs: readonly number[], sens: 'h' | 'v'): Map<string, number> => {
    const s = new DrawScene();
    const p = (v: number): Pt => (sens === 'h' ? pt(100 + v / 20, 0) : pt(0, 100 + v / 20));
    ordonnees(s, valeurs, p, p(0), -20, sens);
    return new Map(s.entities.flatMap((e) => (e.kind === 'texte' ? [[e.texte, (sens === 'h' ? e.at.x - 0.6 : e.at.y) - 100] as const] : [])));
  };

  it('restent du côté de ce qu’ils cotent, sans toucher la ligne', () => {
    for (const sens of ['h', 'v'] as const) {
      const dessous = ecrits([-20, -31], sens);
      expect(dessous.get('20')).toBeCloseTo(-1.3, 6);
      expect(dessous.get('31')).toBeCloseTo(-3.9, 6);
      const dessus = ecrits([20, 31], sens);
      expect(dessus.get('20')).toBeCloseTo(1.3, 6);
      expect(dessus.get('31')).toBeCloseTo(3.9, 6);
      const deuxCotes = ecrits([-4, 14, 24], sens);
      expect(deuxCotes.get('4')).toBeCloseTo(-1.3, 6);
      expect(deuxCotes.get('14')).toBeCloseTo(1.3, 6);
      expect(deuxCotes.get('24')).toBeCloseTo(3.9, 6);
    }
  });

  it('se mettent en face de ce qu’ils cotent dès qu’il y a la place', () => {
    const t = ecrits([-190, -130, 110, 230, 350], 'v');
    expect(Object.fromEntries([...t].map(([n, y]) => [n, Math.round(y * 100) / 100]))).toEqual({ '190': -9.5, '130': -6.5, '110': 5.5, '230': 11.5, '350': 17.5 });
  });
});

describe('plan d’assemblage d’un montant en U', () => {
  const p: ProjectParams = {
    ...P,
    ouvertures: {
      enabled: true,
      profile: 'UPE 160',
      grade: 'S235',
      items: [{ id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 }],
    },
  };
  const model = buildProject(p);
  const montant = model.members.find((m) => m.role === 'chevetre' && getProfile(m.profileId).shape === 'U' && m.assemblage.startsWith('CH1'));
  const planche = buildSheets(model, p, buildBom(p, model), runChecks(p, model)).find((s) => s.id === `fabrication-${montant?.assemblage}`);
  const textes = (planche?.scene.entities ?? []).flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));

  it('cote sa platine depuis le dos de l’âme, qu’on touche', () => {
    // Elle le déborde de 10 vers le passage, et ses deux tiges tombent à 41 et 139 du côté du
    // bardage. Partir du centre de gravité, à 22,7 mm du dos, ne se retrouve pas sur la barre.
    expect(textes).toContain('VUES DE BOUT ET COUPES — cotes depuis le dos de l’âme');
    for (const t of ['10', '41', '139', '190']) expect(textes, t).toContain(t);
  });

  it('le dit dans ses notes', () => {
    expect(textes.join(' ')).toContain('coupes cotées depuis le dos de l’âme');
  });
});

/*
 * ⚠ Un gousset de contreventement se soude à 25 mm de l'axe, d'un côté ou de l'autre selon le brin de la
 * croix qu'il tient. La vue de face le montre par la tranche, à sa place, et rien ne la cotait : soudé
 * du mauvais côté, les deux tubes se cognent là où ils se croisent.
 */
describe('tôle vue par la tranche', () => {
  const gabarit = (id: string): ProjectParams => TEMPLATES.find((t) => t.id === id)?.build() ?? P;
  const palees = (shape: 'k' | 'diagonale'): ProjectParams => ({
    ...P,
    bracing: { ...P.bracing, roof: { ...P.bracing.roof, shape }, wall: { ...P.bracing.wall, shape } },
  });
  const PROJETS: readonly (readonly [string, ProjectParams])[] = [
    ...TEMPLATES.map((t) => [t.id, t.build()] as const),
    ['pignon distinct', { ...P, frame: { ...P.frame, columnProfile: 'HEB 300', distinctGableFrame: true, gableColumnProfile: 'IPE 300', gableRafterProfile: 'IPE 300' } }],
    ['K', palees('k')],
    ['diagonale seule', palees('diagonale')],
  ];

  const planche = (e: ElementFabrication) => sheetFabrication(e, { page: 1, total: 1, meta: P.meta, finition: P.finition });

  /** Les tôles qu'une vue ne montre que par la tranche, entre les faces du profil et hors de sa ligne de trace : leurs deux faces, comptées de là. */
  function parLaTranche(e: ElementFabrication) {
    const m = e.membre;
    const f = memberFrame(m);
    const trace = ligneDeTrace(getProfile(m.profileId));
    const enc = encombrementSection(m);
    return e.toles.flatMap((pl) =>
      ([[f.az, trace.z, enc.zMin, enc.zMax], [f.ay, trace.y, enc.yMin, enc.yMax]] as const).flatMap(([axe, t0, mini, maxi]) => {
        if (Math.abs(dot(plateFrame(pl).n, axe)) < 0.9) return [];
        const t = dot(sub(pl.origin, m.start), axe);
        const dedans = t - pl.thickness / 2 > mini - 0.5 && t + pl.thickness / 2 < maxi + 0.5;
        return dedans && Math.abs(t - t0) > 1 ? [{ pl, faces: [t - t0 - pl.thickness / 2, t - t0 + pl.thickness / 2] }] : [];
      }),
    );
  }

  it('a ses deux faces cotées depuis l’axe, à côté d’elle', () => {
    let vues = 0;
    for (const [nom, p] of PROJETS) {
      for (const e of elementsAFabriquer(buildProject(p))) {
        if (getProfile(e.membre.profileId).shape === 'L') continue;
        const tranches = parLaTranche(e);
        if (tranches.length === 0) continue;
        const { scene, echelle } = planche(e);
        const coupees = new Set(planDeVues(e).coupes.flatMap((c) => (c.objet.kind === 'tole' ? [c.objet.pl.id] : [])));
        const textes = scene.entities.flatMap((x) => (x.kind === 'texte' ? [x] : []));
        const contours = scene.entities.flatMap((x) => (x.kind === 'polyligne' && x.fermee && x.layer === 'contour' ? [x.points] : []));
        for (const { pl, faces } of tranches) {
          // Celle que montre une coupe y a ses cotes : on ne les répète pas.
          if (coupees.has(pl.id)) {
            for (const v of faces) expect(textes.map((t) => t.texte), `${nom}, ${e.repere}, ${pl.mark}`).toContain(nombreDeTrace(v));
            continue;
          }
          // Sa tranche sur le papier : sa longueur, le long de la barre, et son épaisseur.
          const le = pl.outline.map((q) => dot(memberFrame(e.membre).ax, { x: pl.u.x * q.y + pl.v.x * q.z, y: pl.u.y * q.y + pl.v.y * q.z, z: pl.u.z * q.y + pl.v.z * q.z }));
          const longueur = Math.max(...le) - Math.min(...le);
          const boites = contours.map((pts: readonly Pt[]) => ({
            x0: Math.min(...pts.map((q) => q.x)),
            x1: Math.max(...pts.map((q) => q.x)),
            y0: Math.min(...pts.map((q) => q.y)),
            y1: Math.max(...pts.map((q) => q.y)),
          }));
          const tranche = boites.filter((b) => Math.abs((b.x1 - b.x0) * echelle - longueur) < 0.5 && Math.abs((b.y1 - b.y0) * echelle - pl.thickness) < 0.1);
          expect(tranche.length, `${nom}, ${e.repere}, ${pl.mark} : sa tranche ne se trouve pas`).toBeGreaterThan(0);
          for (const v of faces.filter((x) => Math.abs(x) > 0.5)) {
            const ecrit = textes.some(
              (t) =>
                // Un rien d'inclinaison du gousset fait passer la cote d'un demi-millimètre à l'autre.
                Math.abs(Number(t.texte.replace(',', '.')) - Math.abs(v)) < 0.7 &&
                tranche.some((b) => t.at.x > b.x0 - 22 && t.at.x < b.x1 + 22 && Math.abs(t.at.y - (b.y0 + b.y1) / 2) < 8),
            );
            expect(ecrit, `${nom}, ${e.repere}, ${pl.mark} : ${nombreDeTrace(v)}`).toBe(true);
          }
          vues += 1;
        }
      }
    }
    expect(vues).toBeGreaterThan(100);
  }, 60_000);

  it('a sa coupe quand c’est une cornière qui la porte : aucune vue ne dit contre quelle aile', () => {
    const chantier = gabarit('ferme-treillis');
    const membrures = elementsAFabriquer(buildProject(chantier)).filter((e) => e.membre.role === 'membrure-sup' && e.toles.length > 0);
    expect(membrures.length).toBeGreaterThan(3);
    for (const e of membrures) {
      const tranches = parLaTranche(e);
      expect(tranches.length, e.repere).toBe(e.toles.length);
      const coupes = planDeVues(e).coupes;
      const ecrits = planche(e).scene.entities.flatMap((x) => (x.kind === 'texte' ? [x.texte] : []));
      for (const { pl, faces } of tranches) {
        expect(coupes.map((c) => c.repere), e.repere).toContain(pl.mark);
        for (const v of faces) expect(ecrits, `${e.repere}, ${pl.mark}`).toContain(nombreDeTrace(v));
      }
      // Les deux goussets de la croix ne sont ni à la même hauteur, ni contre la même aile : une coupe chacun.
      expect(coupes, e.repere).toHaveLength(new Set(e.toles.map((pl) => pl.mark)).size);
    }
  });
});
