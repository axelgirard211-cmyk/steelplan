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

  /*
   * ⚠ L'équerre était « la première à moins de 26 cm ». Sur un poteau peu profond, la lisse de long pan
   * se perçait en face de celle du pignon, dans le vide, et le poteau restait sans trou ; sur un poteau de
   * 600, celle du pignon ne trouvait plus la sienne ; et deux lisses à moins de 40 cm se la partageaient.
   */
  it.each([
    ['HEA 140', 'IPE 160', 1400],
    ['HEA 200', 'IPE 240', 1400],
    ['IPE 400', 'IPE 240', 1400],
    ['IPE 600', 'IPE 240', 1400],
    ['IPE 400', 'IPE 240', 350],
  ])('à l’angle, poteaux %s, potelets %s, lisses tous les %i mm : celle du long pan se boulonne au poteau, celle du pignon à son équerre', (poteau, potelet, pas) => {
    const { frame, secondary, connections } = DEFAULT_PROJECT;
    const p: ProjectParams = {
      ...DEFAULT_PROJECT,
      frame: { ...frame, columnProfile: poteau },
      secondary: { ...secondary, rails: { ...secondary.rails, spacing: pas }, gablePosts: { ...secondary.gablePosts, profile: potelet } },
      connections: { ...connections, columnBase: { ...connections.columnBase, length: 900 } },
    };
    expect(validateProject(p).filter((i) => i.level === 'erreur')).toEqual([]);
    const m = buildProject(p);
    const poteaux = m.members.filter((x) => x.role === 'poteau');
    const attaches = m.members
      .filter((x) => x.role === 'lisse')
      .flatMap((li) => {
        const l = Math.hypot(li.end.x - li.start.x, li.end.y - li.start.y);
        return ([[li.start, 0], [li.end, l]] as const).flatMap(([bout, s]) => {
          const angle = poteaux.find((po) => /^(0|5)-/.test(po.id) && Math.hypot(po.start.x - bout.x, po.start.y - bout.y) < getProfile(poteau).h / 2 + 200);
          const surQuoi = [...new Set(li.holes.filter((h) => Math.abs(h.s - s) < 400).map((h) => h.from))];
          const [, pignon, rang] = /^LIP-(\d)(\d+)-/.exec(li.id) ?? [];
          return angle ? [{ li: li.id, surQuoi, attendu: [pignon ? `ATL-${pignon}${rang}-${angle.id.endsWith('PG') ? 'g' : 'd'}` : angle.id] }] : [];
        });
      });
    expect(attaches.length).toBeGreaterThan(30);
    for (const { li, surQuoi, attendu } of attaches) expect(surQuoi, li).toEqual(attendu);

    // Aucun trou n'approche trop de l'about de sa lisse, ni de son voisin.
    for (const li of m.members.filter((x) => x.role === 'lisse')) {
      const l = Math.hypot(li.end.x - li.start.x, li.end.y - li.start.y);
      const s = [...li.holes.map((h) => h.s)].sort((a, b) => a - b);
      expect(Math.min(s[0] as number, l - (s.at(-1) as number)), li.id).toBeGreaterThanOrEqual(1.2 * 13);
      for (const [i, x] of s.entries()) if (i > 0 && x - (s[i - 1] as number) > 0.5) expect(x - (s[i - 1] as number), li.id).toBeGreaterThanOrEqual(2.2 * 13);
    }

    // Et chaque trou d'équerre est dans le métal de l'aile qui reçoit la lisse.
    for (const e of m.members.filter((x) => x.role === 'equerre')) {
      const pr = getProfile(e.profileId);
      if (pr.shape !== 'L') throw new Error('équerre qui n’est pas une cornière');
      expect(e.holes.length, e.id).toBeGreaterThan(0);
      for (const h of e.holes) {
        const [duTalon, dansLAile] = [h.at.z + pr.cz, h.at.y + pr.cy];
        expect(h.s > h.d && h.s < Math.abs(e.end.z - e.start.z) - h.d && duTalon > pr.t + pr.r && duTalon < pr.a - h.d && Math.abs(dansLAile) < pr.t, `${e.id}, trou de ${h.from}`).toBe(true);
      }
    }
  });

  it.each([
    ['IPE 160', 12],
    ['IPE 180', 12],
    ['IPE 240', 12],
    ['IPE 220', 16],
    ['HEA 140', 16],
  ] as const)('sur des potelets %s, en M%i : trous à leur pince de la rive, écrous hors du congé', (potelet, d) => {
    const { secondary } = DEFAULT_PROJECT;
    const base = lissesEn('UPE 160', d);
    const p: ProjectParams = { ...base, secondary: { ...base.secondary, gablePosts: { ...secondary.gablePosts, profile: potelet } } };
    expect(validateProject(p).filter((i) => i.path === 'secondary.gablePosts.profile')).toEqual([]);
    const pr = getProfile(potelet);
    if (pr.shape !== 'I') throw new Error(potelet);
    const m = buildProject(p);
    const lisses = new Set(m.members.filter((x) => x.role === 'lisse').map((x) => x.id));
    let vus = 0;
    for (const pt of m.members.filter((x) => x.role === 'potelet')) {
      for (const h of pt.holes.filter((x) => lisses.has(x.from))) {
        vus++;
        expect(pr.b / 2 - Math.abs(h.at.y), pt.id).toBeGreaterThanOrEqual(minEdgeDistance(p.connections.secondaryBolt) - 0.5);
        // Demi-diagonale de l'écrou : 0,87 d.
        expect(Math.abs(h.at.y) - pr.tw / 2 - pr.r, pt.id).toBeGreaterThanOrEqual(0.87 * d);
      }
    }
    expect(vus).toBeGreaterThan(0);
  });

  it('prévient quand la demi-semelle d’un appui est trop étroite pour le boulon d’une lisse, et dit quoi prendre', () => {
    const { frame, secondary } = DEFAULT_PROJECT;
    const avis = (p: ProjectParams): string[] =>
      validateProject(p).filter((i) => /^frame\..*olumnProfile$|gablePosts\.profile/.test(i.path)).map((i) => `${i.level} ${i.path} : ${i.message}`);
    const potelets = (profile: string, d: 12 | 16): ProjectParams => {
      const base = lissesEn('UPE 160', d);
      return { ...base, secondary: { ...base.secondary, gablePosts: { ...secondary.gablePosts, profile } } };
    };
    expect(avis(potelets('IPE 160', 16))).toEqual([
      expect.stringMatching(/^avertissement secondary\.gablePosts\.profile : Potelets en IPE 160 .* M16.*IPE 220 au moins, ou boulons plus petits\.$/),
    ]);
    expect(avis({ ...DEFAULT_PROJECT, frame: { ...frame, columnProfile: 'IPE 140' } })).toEqual([
      expect.stringMatching(/^avertissement frame\.columnProfile : Poteaux en IPE 140 .*IPE 160 au moins\.$/),
    ]);
    // Sans lisse au pignon, un potelet n'en reçoit aucune.
    const p = potelets('IPE 160', 16);
    expect(avis({ ...p, secondary: { ...p.secondary, rails: { ...p.secondary.rails, onGables: false } } })).toEqual([]);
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

  it('garde la pince de l’EN 1993-1-8 et la rondelle hors du congé dès que l’aile le permet, au demi-millimètre près', () => {
    for (const pr of [...profilesByFamily('IPE'), ...profilesByFamily('UPE'), ...profilesByFamily('UPN')]) {
      if (pr.shape !== 'I' && pr.shape !== 'U') throw new Error(pr.id);
      for (const d of [12, 16, 20] as const) {
        const bolt = { d, cls: '8.8' } as const;
        for (const { ys, loge } of ailesBoulonnees(pr, bolt)) {
          if (!loge) continue;
          for (const y of ys) {
            const deLAme = pr.shape === 'I' ? Math.abs(y) - pr.tw / 2 : y + pr.cy - pr.tw;
            const duBord = pr.shape === 'I' ? pr.b / 2 - Math.abs(y) : pr.b - (y + pr.cy);
            expect(deLAme, `${pr.id}, M${d}`).toBeGreaterThanOrEqual(pr.r + rayonDeRondelle(bolt) - 0.5);
            expect(duBord, `${pr.id}, M${d}`).toBeGreaterThanOrEqual(minEdgeDistance(bolt) - 0.5);
          }
        }
      }
    }
  });

  it('prévient quand l’aile est trop étroite pour le boulon, et dit le profil qui convient', () => {
    expect(avis(lissesEn('IPE 120'))).toEqual([expect.stringMatching(/^avertissement : Lisses en IPE 120.*boulon M12.*IPE 140 au moins/)]);
    // L'IPE 140 en M12 est à 0,45 mm de sa pince : on ne le lui reproche pas.
    for (const profil of ['IPE 140', 'IPE 160']) expect(avis(lissesEn(profil)), profil).toEqual([]);
    for (const profil of ['UPE 80', 'UPN 80', 'UPE 160', 'C 150x1.5', 'Z 200x2.0']) expect(avis(lissesEn(profil)), profil).toEqual([]);
  });

  it('prévient quand le profil n’a pas d’aile à plaquer', () => {
    expect(avis(lissesEn('CHS 60.3x4'))).toEqual([expect.stringMatching(/aucune attache n’est générée/)]);
  });
});
