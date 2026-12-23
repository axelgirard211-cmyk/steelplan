import { describe, expect, it } from 'vitest';
import { getProfile, profilesByFamily } from '../../catalog/index';
import { memberFrame, sectionPointAt } from '../../geometry/member';
import { dot, sub } from '../../math/vec3';
import { minEdgeDistance, rayonDeRondelle } from '../../model/connections';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { ailesBoulonnees } from '../../model/trusquinage';
import { validateProject } from '../../model/validate';
import { listerBoulons } from '../bolts';
import { buildProject } from '../buildProject';

/**
 * ATTACHES DE LISSES dans toutes les familles que la saisie propose.
 *
 * ⚠ Les règles étaient écrites pour le U : une lisse en Z, en C ou en IPE sortait
 * de l'atelier sans un trou, l'équerre d'angle non plus, et la commande de
 * boulons les ignorait. Aucun test ne le voyait, tous étant en UPE.
 */
const lissesEn = (profile: string, d: 12 | 16 = 12): ProjectParams => ({
  ...DEFAULT_PROJECT,
  secondary: { ...DEFAULT_PROJECT.secondary, rails: { ...DEFAULT_PROJECT.secondary.rails, profile } },
  connections: { ...DEFAULT_PROJECT.connections, secondaryBolt: { d, cls: '8.8' } },
});

describe('attaches de lisses', () => {
  for (const profil of ['UPE 160', 'UPN 100', 'C 200x2.0', 'Z 200x2.0', 'Z 300x3.0', 'IPE 160', 'IPE 300']) {
    it(`${profil} : chaque lisse percée et boulonnée à ses deux abouts, chaque équerre d’angle aussi`, () => {
      const m = buildProject(lissesEn(profil));
      const lisses = m.members.filter((x) => x.role === 'lisse');
      expect(lisses.length).toBeGreaterThan(50);
      for (const li of lisses) {
        const l = Math.hypot(li.end.x - li.start.x, li.end.y - li.start.y);
        expect(li.holes.filter((h) => h.s < 200).length, `${li.id}, premier about`).toBeGreaterThanOrEqual(1);
        expect(li.holes.filter((h) => h.s > l - 200).length, `${li.id}, second about`).toBeGreaterThanOrEqual(1);
      }
      for (const e of m.members.filter((x) => x.role === 'equerre')) expect(e.holes.length, e.id).toBeGreaterThanOrEqual(1);
      const attendus = lisses.reduce((n, li) => n + li.holes.length, 0);
      const poses = listerBoulons(m.members, m.plates).filter((b) => b.usage === 'attaches de lisses');
      expect(poses).toHaveLength(attendus);
    });

    it(`${profil} : l’aile boulonnée touche son poteau, sans y entrer, des deux côtés du bâtiment`, () => {
      const m = buildProject(lissesEn(profil));
      const pr = getProfile(profil);
      const parId = new Map(m.members.map((x) => [x.id, x]));
      const ailes = ailesBoulonnees(pr, { d: 12, cls: '8.8' });
      const cotes = new Set<string>();
      for (const li of m.members.filter((x) => x.role === 'lisse' && x.id.startsWith('LI-'))) {
        const f = memberFrame(li);
        const po = parId.get(li.holes[0]?.from ?? '');
        if (!po) throw new Error(`${li.id} sans poteau`);
        const jeux = ailes.map((a) => Math.abs(sectionPointAt(f, li.start, 0, { y: 0, z: a.z }).y - po.start.y) - getProfile(po.profileId).h / 2);
        expect(Math.min(...jeux), li.id).toBeCloseTo(0, 3);
        cotes.add(li.id.slice(0, 4));
      }
      expect(cotes).toEqual(new Set(['LI-0', 'LI-1']));
    });
  }

  it.each([
    ['IPE 160', 'IPE 330', 'L 50x50x5'],
    ['IPE 160', 'IPE 400', 'L 60x60x6'],
    ['IPE 200', 'IPE 400', 'L 70x70x7'],
    ['IPE 240', 'IPE 400', 'L 80x80x8'],
    ['IPE 360', 'IPE 400', 'L 120x120x12'],
    ['IPE 450', 'IPE 360', 'L 200x200x20'],
  ])('potelets en %s, poteaux en %s : l’équerre d’angle, en %s, porte sur la semelle sans entrer dans l’âme', (potelet, poteau, cornier) => {
    // ⚠ Le nu des lisses s'éloigne avec les potelets : toujours en 80, l'équerre flottait à côté du poteau, ou entrait dans son âme.
    const { frame, secondary } = DEFAULT_PROJECT;
    const m = buildProject({ ...DEFAULT_PROJECT, frame: { ...frame, columnProfile: poteau }, secondary: { ...secondary, gablePosts: { ...secondary.gablePosts, profile: potelet } } });
    const equerres = m.members.filter((x) => x.role === 'equerre');
    expect(new Set(equerres.map((x) => x.profileId))).toEqual(new Set([cornier]));
    const [pr, l] = [getProfile(poteau), getProfile(cornier)];
    if (pr.shape !== 'I' || l.shape !== 'L') throw new Error('profils');
    for (const e of equerres) {
      const po = m.members.find((x) => x.id === m.welds.find((w) => w.between[1] === e.id)?.between[0]);
      if (!po) throw new Error(`${e.id} sans poteau`);
      const [f, g] = [memberFrame(po), memberFrame(e)];
      // L'aile couchée sur la semelle, en largeur du poteau : du dos de la cornière à son chant.
      const ys = [-l.cy, l.a - l.cy].map((y) => dot(sub(sectionPointAt(g, e.start, 0, { y, z: 0 }), po.start), f.ay)).map(Math.abs);
      const recouvre = pr.b / 2 - Math.min(...ys);
      expect(recouvre, e.id).toBeGreaterThanOrEqual(30);
      expect(Math.min(...ys), e.id).toBeGreaterThan(pr.tw / 2 + pr.r);
      // Et ses boulons restent posables : le trou dans l'aile, la rondelle sur son plat.
      for (const h of e.holes) {
        const duTalon = l.cz + h.at.z;
        expect(duTalon - rayonDeRondelle({ d: 12, cls: '8.8' }), e.id).toBeGreaterThanOrEqual(l.t + l.r - 0.5);
        expect(l.a - duTalon, e.id).toBeGreaterThanOrEqual(minEdgeDistance({ d: 12, cls: '8.8' }) - 0.5);
      }
    }
  });

  it('assoit les boulons d’équerre sur le plat de la cornière, hors du congé', () => {
    for (const d of [12, 16] as const) {
      const p = lissesEn('UPE 160', d);
      const m = buildProject(p);
      const equerres = m.members.filter((x) => x.role === 'equerre');
      expect(equerres.length).toBeGreaterThan(0);
      for (const e of equerres) {
        const pr = getProfile(e.profileId);
        if (pr.shape !== 'L') throw new Error('équerre qui n’est pas une cornière');
        for (const h of e.holes) {
          // L'aile boulonnée court selon z depuis le talon, qui est à −cz.
          const duTalon = h.at.z + pr.cz;
          expect(duTalon, `${e.id}, M${d}`).toBeGreaterThanOrEqual(pr.t + pr.r + rayonDeRondelle(p.connections.secondaryBolt));
          expect(pr.a - duTalon, `${e.id}, M${d}`).toBeGreaterThanOrEqual(1.2 * h.d);
        }
      }
    }
  });

  it('perce la lisse et son appui au même point', () => {
    for (const profil of ['Z 200x2.0', 'C 200x2.0', 'IPE 160']) {
      const m = buildProject(lissesEn(profil));
      const parId = new Map(m.members.map((x) => [x.id, x]));
      for (const li of m.members.filter((x) => x.role === 'lisse')) {
        const f = memberFrame(li);
        for (const h of li.holes) {
          const appui = parId.get(h.from);
          if (!appui) throw new Error(`${li.id} : ${h.from} introuvable`);
          const fa = memberFrame(appui);
          const point = sectionPointAt(f, li.start, h.s, h.at);
          const enFace = appui.holes
            .filter((k) => k.from === li.id)
            .map((k) => sub(sectionPointAt(fa, appui.start, k.s, k.at), point))
            // Même axe de boulon : l'écart ne court que le long de son perçage.
            .some((v) => Math.sqrt(Math.max(0, dot(v, v) - dot(v, f.az) ** 2)) < 0.01);
          expect(enFace, `${profil} ${li.id} → ${h.from}`).toBe(true);
        }
      }
    }
  });
});

describe('trusquinage des ailes de façade', () => {
  const avis = (p: ProjectParams): string[] =>
    validateProject(p)
      .filter((i) => i.path === 'secondary.rails.profile')
      .map((i) => `${i.level} : ${i.message}`);

  it('retrouve les entraxes du catalogue ArcelorMittal, à 1 mm près', () => {
    // Colonnes Ø, pmin et pmax des tables d'IPE (« Poutrelles I européennes »).
    for (const [id, d, pMin, pMax] of [
      ['IPE 220', 12, 60, 62],
      ['IPE 240', 12, 66, 68],
      ['IPE 270', 16, 72, 72],
      ['IPE 300', 16, 72, 86],
    ] as const) {
      const [aile] = ailesBoulonnees(getProfile(id), { d, cls: '8.8' });
      const [y0, y1] = aile?.ys ?? [];
      const entraxe = (y0 as number) - (y1 as number);
      expect(entraxe, id).toBeGreaterThanOrEqual(pMin - 1);
      expect(entraxe, id).toBeLessThanOrEqual(pMax + 1);
    }
  });

  it('garde la pince de l’EN 1993-1-8 et la rondelle hors du congé dès que l’aile le permet', () => {
    for (const pr of [...profilesByFamily('IPE'), ...profilesByFamily('UPE'), ...profilesByFamily('UPN')]) {
      if (pr.shape !== 'I' && pr.shape !== 'U') throw new Error(pr.id);
      for (const d of [12, 16, 20] as const) {
        const bolt = { d, cls: '8.8' } as const;
        for (const { ys, loge } of ailesBoulonnees(pr, bolt)) {
          if (!loge) continue;
          for (const y of ys) {
            const deLAme = pr.shape === 'I' ? Math.abs(y) - pr.tw / 2 : y + pr.cy - pr.tw;
            const duBord = pr.shape === 'I' ? pr.b / 2 - Math.abs(y) : pr.b - (y + pr.cy);
            expect(deLAme, `${pr.id}, M${d}`).toBeGreaterThanOrEqual(pr.r + rayonDeRondelle(bolt) - 1e-9);
            expect(duBord, `${pr.id}, M${d}`).toBeGreaterThanOrEqual(minEdgeDistance(bolt) - 1e-9);
          }
        }
      }
    }
  });

  it('prévient quand l’aile est trop étroite pour le boulon, et dit le profil qui convient', () => {
    expect(avis(lissesEn('IPE 120'))).toEqual([expect.stringMatching(/^avertissement : Lisses en IPE 120.*boulon M12.*IPE 160 au moins/)]);
    expect(avis(lissesEn('IPE 160'))).toEqual([]);
    for (const profil of ['UPE 80', 'UPN 80', 'UPE 160', 'C 150x1.5', 'Z 200x2.0']) expect(avis(lissesEn(profil)), profil).toEqual([]);
  });

  it('prévient quand le profil n’a pas d’aile à plaquer', () => {
    expect(avis(lissesEn('CHS 60.3x4'))).toEqual([expect.stringMatching(/aucune attache n’est générée/)]);
  });
});
