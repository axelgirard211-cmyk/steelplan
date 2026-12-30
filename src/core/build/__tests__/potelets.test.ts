import { describe, expect, it } from 'vitest';
import { scellements } from '../../bom/scellements';
import { getProfile } from '../../catalog/index';
import { runChecks } from '../../checks/index';
import { contourJarret } from '../../geometry/jarret';
import { fibreAbscissa, memberFrame, sectionPointAt, type Member } from '../../geometry/member';
import { sectionOutline } from '../../geometry/section';
import { decimal } from '../../math/nombre';
import { add, cross, normalize, scale, type Vec3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import { holeDiameter, minEdgeDistance } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { isValid, validateProject } from '../../model/validate';
import { listerBoulons } from '../bolts';
import { buildProject } from '../buildProject';
import { controler } from '../controle';
import { courseDeTete } from '../secondaire/coiffe';
import type { StructuralModel } from '../types';

/**
 * POTELETS ENTRE DES POTEAUX À LARGES SEMELLES.
 *
 * ⚠ La lisse de pignon file devant les rives du poteau d'angle, à 150 mm de la file sous un
 * HEA 300. Le potelet IPE 240, centré sur la file, n'en présente que 120 : elle passait
 * devant lui à 30 mm, sans le toucher, et aucun boulon ne l'y tenait. Le rapport la vérifiait
 * pourtant d'un potelet à l'autre.
 */

const avec = (frame: Partial<ProjectParams['frame']>, potelets = D.secondary.gablePosts.profile, grid: Partial<ProjectParams['grid']> = {}): ProjectParams => ({
  ...D,
  grid: { ...D.grid, ...grid },
  frame: { ...D.frame, ...frame },
  secondary: { ...D.secondary, gablePosts: { ...D.secondary.gablePosts, profile: potelets } },
});

const CAS: readonly { readonly nom: string; readonly p: ProjectParams; readonly deport: number }[] = [
  { nom: 'IPE 400, potelets IPE 240', p: D, deport: 0 },
  { nom: 'HEA 300, potelets IPE 240', p: avec({ columnProfile: 'HEA 300' }), deport: 30 },
  { nom: 'HEB 300, potelets IPE 200', p: avec({ columnProfile: 'HEB 300' }, 'IPE 200'), deport: 50 },
  { nom: 'HEA 300 sous un seul versant', p: avec({ columnProfile: 'HEA 300' }, 'IPE 240', { roofType: 'monopente' }), deport: 30 },
  // Ce sont les poteaux DU PIGNON qui écartent ses lisses.
  { nom: 'pignon en IPE 300, portiques en HEB 300', p: avec({ columnProfile: 'HEB 300', distinctGableFrame: true, gableColumnProfile: 'IPE 300' }), deport: 0 },
  { nom: 'pignon en HEB 300, portiques en IPE 300', p: avec({ columnProfile: 'IPE 300', distinctGableFrame: true, gableColumnProfile: 'HEB 300' }), deport: 30 },
  { nom: 'ferme sur HEA 300', p: TEMPLATES.find((t) => t.id === 'ferme-treillis')!.build(), deport: 30 },
];

/** Ce qu'une pièce occupe selon X, au droit de son début. */
const enX = (m: Member): [number, number] => {
  const f = memberFrame(m);
  const xs = sectionOutline(getProfile(m.profileId), 6).outer.map((q) => sectionPointAt(f, m.start, 0, q).x);
  return [Math.min(...xs), Math.max(...xs)];
};

describe.each(CAS)('potelets — $nom', ({ p, deport }) => {
  const m = buildProject(p);
  const L = p.grid.nBays * p.grid.baySpacing;
  const potelets = m.members.filter((x) => x.role === 'potelet');
  const lisses = m.members.filter((x) => x.role === 'lisse' && x.id.startsWith('LIP'));

  it('se déportent vers l’extérieur, de ce que les semelles des poteaux les dépassent', () => {
    expect(potelets.length).toBeGreaterThan(0);
    for (const po of potelets) {
      const dehors = po.start.x < L / 2 ? -po.start.x : po.start.x - L;
      expect(dehors, po.id).toBeCloseTo(deport, 6);
      expect(po.end.x, po.id).toBe(po.start.x);
    }
  });

  it('reçoivent les lisses contre leur semelle, sans jour', () => {
    expect(lisses.length).toBeGreaterThan(0);
    for (const ouest of [true, false]) {
      const cote = (x: Member): boolean => x.start.x < L / 2 === ouest;
      const semelle = potelets.filter(cote).map((x) => (ouest ? enX(x)[0] : enX(x)[1]));
      const dos = lisses.filter(cote).map((x) => (ouest ? enX(x)[1] : enX(x)[0]));
      expect(Math.max(...dos) - Math.min(...dos)).toBeLessThan(0.01);
      for (const s of semelle) expect(Math.abs(s - dos[0]!)).toBeLessThan(0.01);
    }
  });

  it('tiennent chaque lisse de pignon par des boulons, à ses deux bouts', () => {
    // ⚠ Les trous y étaient, face à face mais à 30 mm : aucun boulon ne les réunissait.
    const appuis = new Set(m.members.filter((x) => x.role === 'potelet' || x.role === 'equerre').map((x) => x.id));
    const boulons = listerBoulons(m.members, m.plates);
    for (const li of lisses) {
      const tient = new Set(boulons.filter((b) => b.pieces.includes(li.id)).flatMap((b) => b.pieces.filter((id) => appuis.has(id))));
      expect(tient.size, li.id).toBe(2);
    }
  });

  it('se scellent là où ils sont : leur déport est donné au maçon', () => {
    const pieds = scellements(m, p).filter((s) => s.pieds.some((q) => q.porteur.role === 'potelet'));
    expect(pieds.map((s) => Math.round(s.deport))).toEqual([deport]);
  });

  if (p.truss.enabled) return;

  it('gardent leur tête boulonnée sous la semelle de la traverse', () => {
    const { bolt } = p.connections.gusset;
    const pince = Math.max(1.5 * holeDiameter(bolt), minEdgeDistance(bolt));
    const goussets = m.plates.filter((pl) => pl.kind === 'gousset-tete');
    expect(goussets.length).toBe(potelets.length);
    for (const g of goussets) {
      const po = potelets.find((x) => g.id.startsWith(`${x.id}-`))!;
      const traverse = m.members.find((x) => x.id === g.porteur)!;
      const pr = getProfile(po.profileId);
      if (pr.shape !== 'I') throw new Error(pr.id);
      const xs = g.outline.map((q) => g.origin.x + g.u.x * q.y);
      const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
      // Sous la semelle de la traverse, pour le cordon ; sous le faîtage, sous sa platine, plus large.
      const faitage = g.position.includes('faîtage') ? m.plates.find((pl) => pl.id === `${traverse.id}-PLF`)! : null;
      const demi = faitage ? Math.max(...faitage.outline.map((q) => q.y)) : getProfile(traverse.profileId).b / 2;
      expect(x0, g.id).toBeGreaterThanOrEqual(traverse.start.x - demi);
      expect(x1, g.id).toBeLessThanOrEqual(traverse.start.x + demi);
      // Sur le plat de l'âme du potelet, et deux boulons qui y ont leurs pinces.
      const plat = pr.h / 2 - pr.tf - pr.r;
      expect(Math.max(po.start.x - x0, x1 - po.start.x), g.id).toBeLessThanOrEqual(plat);
      const trous = g.holes.map((h) => g.origin.x + g.u.x * h.at.y).sort((a, b) => a - b);
      expect(trous.length, g.id).toBe(2);
      expect(trous[0]! - x0, g.id).toBeGreaterThanOrEqual(pince - 0.01);
      expect(x1 - trous[1]!, g.id).toBeGreaterThanOrEqual(pince - 0.01);
      expect(trous[1]! - trous[0]!, g.id).toBeGreaterThanOrEqual(2.2 * holeDiameter(bolt));
    }
  });

  it('restent vérifiés en tête, flèche de la traverse comprise', () => {
    const tetes = runChecks(p, m).assemblages.filter((a) => a.id.startsWith('tete-'));
    expect(tetes.length).toBe(new Set(potelets.map((x) => x.mark)).size);
    for (const a of tetes) expect(a.verifs.some((v) => v.nom.startsWith('course des oblongs')), a.id).toBe(true);
  });

  it('gardent la croix de pignon attachée à ses quatre bouts', () => {
    const q = { ...p, bracing: { ...p.bracing, gable: { ...p.bracing.gable, enabled: true } } };
    const b = buildProject(q);
    const croix = b.members.filter((x) => x.id.startsWith('CVG-'));
    expect(croix.length).toBeGreaterThan(0);
    // Un tube attaché a un plat fendu à chaque bout.
    for (const c of croix) expect(b.plates.filter((pl) => pl.kind === 'plat-tube' && pl.id.startsWith(`${c.id}-`)).length, c.id).toBe(2);
  });
});

/**
 * CE QUI COIFFE UN POTELET, relu sur les pièces posées : la première face d'acier du portique de
 * pignon au-dessus de l'ordonnée `y`.
 *
 * ⚠ Seule la semelle de la traverse était regardée. Sous un faîtage dissymétrique, la platine
 * penche : elle était refusée, et le potelet du milieu n'était attaché à rien. Sous un jarret, il
 * montait de douze centimètres dans sa semelle.
 */
function auDessus(m: StructuralModel, x: number, y: number): { readonly id: string; readonly z: number } | null {
  const pres = (q: Vec3): boolean => Math.abs(q.x - x) < 200;
  const bouts = (tr: Member): Vec3[] => {
    const f = memberFrame(tr);
    const q = { y: 0, z: (-Math.sign(f.az.z) * getProfile(tr.profileId).h) / 2 };
    return [tr.cutStart, tr.cutEnd].map((c) => sectionPointAt(f, tr.start, fibreAbscissa(f, tr.start, c, q), q));
  };
  const faces: { id: string; aretes: [Vec3, Vec3][] }[] = [
    ...m.members.filter((tr) => tr.role === 'traverse' && pres(tr.start)).map((tr) => ({ id: tr.id, aretes: [bouts(tr) as [Vec3, Vec3]] })),
    ...m.haunches.filter((h) => pres(h.root)).map((h) => ({ id: h.id, aretes: [[contourJarret(h).bas, contourJarret(h).pointe]] as [Vec3, Vec3][] })),
    ...m.plates
      .filter((pl) => pl.kind === 'platine-about' && pres(pl.origin))
      .map((pl) => {
        const n = scale(normalize(cross(pl.u, pl.v)), pl.thickness / 2);
        const zs = pl.outline.map((q) => q.z);
        const coin = (k: number, z: number): Vec3 => add(add(pl.origin, scale(n, k)), scale(pl.v, z));
        const tour = [coin(-1, Math.min(...zs)), coin(1, Math.min(...zs)), coin(1, Math.max(...zs)), coin(-1, Math.max(...zs))];
        return { id: pl.id, aretes: tour.map((a, i): [Vec3, Vec3] => [a, tour[(i + 1) % 4]!]) };
      }),
  ];
  const vus = faces.flatMap(({ id, aretes }) =>
    aretes
      .filter(([a, b]) => Math.abs(b.y - a.y) > 0.01 && y >= Math.min(a.y, b.y) && y <= Math.max(a.y, b.y))
      .map(([a, b]) => ({ id, z: a.z + ((b.z - a.z) * (y - a.y)) / (b.y - a.y) })),
  );
  return vus.sort((a, b) => a.z - b.z)[0] ?? null;
}

const toit = (grid: Partial<ProjectParams['grid']>, count: number, frame: Partial<ProjectParams['frame']> = {}): ProjectParams => ({
  ...D,
  grid: { ...D.grid, nBays: 2, ...grid },
  frame: { ...D.frame, ...frame },
  secondary: { ...D.secondary, gablePosts: { ...D.secondary.gablePosts, mode: 'nombre', count } },
});
const versants = (slope: number, slopeRight: number): Partial<ProjectParams['grid']> => ({ asymmetric: true, slope, slopeRight });
const jarretAuFaitage = { ridgeHaunch: { ...D.frame.ridgeHaunch, enabled: true } };
const longsJarrets = { haunch: { ...D.frame.haunch, length: 2600 } };
const faitageMince = (epaisseur: number): ProjectParams => {
  const p = toit({}, 3);
  return { ...p, connections: { ...p.connections, ridge: { ...p.connections.ridge, thickness: epaisseur } } };
};

const eclisse = (p: ProjectParams): ProjectParams => ({ ...p, connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true } } });

const SOUS: readonly { readonly nom: string; readonly p: ProjectParams }[] = [
  { nom: 'un faîtage symétrique', p: toit({}, 3) },
  { nom: 'le faîtage d’un toit à 5 et 20 %', p: toit(versants(5, 20), 4) },
  { nom: 'le faîtage d’un toit à 10 et 20 %', p: toit(versants(10, 20), 2) },
  { nom: 'le faîtage d’un toit à 20 et 60 %', p: toit(versants(20, 60), 3) },
  { nom: 'le faîtage d’un toit à 10 et 60 %', p: toit(versants(10, 60), 6) },
  { nom: 'un jarret de faîtage, à 110 mm du sommet', p: toit(versants(3, 20), 7, jarretAuFaitage) },
  { nom: 'un jarret de faîtage raide, à 130 mm du sommet', p: toit(versants(35, 60), 7, jarretAuFaitage) },
  { nom: 'un jarret de genou, et à sa pointe', p: toit({}, 7, longsJarrets) },
  { nom: 'un jarret de genou de 2,60 m, tous les 2 m', p: toit({}, 9, longsJarrets) },
  { nom: 'un jarret à cheval sur le joint de sa traverse', p: eclisse(toit({ span: 6000 }, 2, longsJarrets)) },
  { nom: 'les deux jarrets d’un toit à une pente', p: toit({ roofType: 'monopente' }, 9, longsJarrets) },
  { nom: 'des platines de faîtage de 12 mm', p: faitageMince(12) },
];

describe.each(SOUS)('tête de potelet sous $nom', ({ p }) => {
  const m = buildProject(p);
  const potelets = m.members.filter((x) => x.role === 'potelet');
  const gousset = (po: Member) => m.plates.find((pl) => pl.id === `${po.id}-GT`);

  it('le projet est de ceux que la saisie accepte', () => expect(isValid(validateProject(p))).toBe(true));

  it('se boulonne au gousset qui la tient, à chaque potelet', () => {
    const boulons = listerBoulons(m.members, m.plates);
    for (const po of potelets) {
      expect(gousset(po), `${po.id}, à ${Math.round(po.start.y)} mm`).toBeDefined();
      expect(boulons.filter((b) => b.pieces.includes(po.id) && b.pieces.includes(`${po.id}-GT`)).length, po.id).toBe(2);
    }
  });

  it('laisse la charpente fléchir : rien au-dessus d’elle à moins de la course de ses oblongs', () => {
    for (const po of potelets) {
      const { point, normal } = po.cutEnd;
      const { b } = getProfile(po.profileId);
      for (let k = 0; k <= 12; k++) {
        const y = po.start.y - b / 2 + (b * k) / 12;
        const tete = point.z - (normal.y * (y - point.y)) / normal.z;
        const acier = auDessus(m, po.start.x, y);
        expect(acier, `${po.id} à ${y}`).not.toBeNull();
        expect(acier!.z - tete, `${po.id} sous ${acier!.id}, à ${Math.round(y)} mm`).toBeGreaterThanOrEqual(courseDeTete(p));
      }
    }
  });

  it('son gousset touche une seule pièce, sans y entrer, et s’y soude', () => {
    for (const po of potelets) {
      const g = gousset(po)!;
      const bord = g.thickness / 2 - 0.6;
      const acier = auDessus(m, po.start.x, g.origin.y)!;
      expect(Math.abs(acier.z - g.origin.z), `${g.id} sous ${acier.id}`).toBeLessThan(1);
      for (const y of [-bord, bord]) expect(auDessus(m, po.start.x, g.origin.y + y)!.id, g.id).toBe(acier.id);
      expect(m.welds.filter((w) => w.between.includes(g.id)).map((w) => w.between), g.id).toEqual([[acier.id, g.id]]);
    }
  });
});

describe('tête de potelet sans attache', () => {
  it('le rapport la nomme, et donne la poussée à reprendre', () => {
    // ⚠ Le contrôle prévenait, mais le rapport se taisait : le potelet y restait vérifié appuyé en tête.
    const p = avec({ columnProfile: 'HEB 300' }, 'IPE 120');
    const m = buildProject(p);
    // La platine de faîtage est plus large que la traverse : le potelet du milieu, lui, tient.
    const potelets = m.members.filter((x) => x.role === 'potelet');
    const reperes = (tenus: boolean): Set<string> =>
      new Set(potelets.filter((po) => m.plates.some((pl) => pl.id === `${po.id}-GT`) === tenus).map((po) => po.mark));
    expect(reperes(true).size).toBeGreaterThan(0);
    expect(reperes(false).size).toBeGreaterThan(0);
    const r = runChecks(p, m);
    const poussee = Math.max(...r.piedsDeFacade.filter((x) => reperes(false).has(x.mark)).map((x) => x.v));
    const dit = r.hypotheses.filter((h) => h.startsWith('Potelets'));
    expect(dit).toHaveLength(1);
    for (const repere of reperes(false)) expect(dit[0]).toContain(repere);
    for (const repere of reperes(true)) expect(dit[0]).not.toContain(repere);
    expect(dit[0]).toContain(`${decimal(poussee, 1)} kN`);
  });
});

describe('tête de potelet sans place', () => {
  it('se signale au contrôle, avec le potelet à prendre', () => {
    const messages = (potelet: string): string[] =>
      controler(avec({ columnProfile: 'HEB 300' }, potelet))
        .filter((i) => i.path === 'secondary.gablePosts.profile')
        .map((i) => i.message);
    expect(messages('IPE 160')).toEqual([]);
    expect(messages('IPE 120')).toEqual([
      expect.stringMatching(/^Potelets en IPE 120 : la semelle est trop étroite pour y boulonner en M12 une lisse de chaque côté.* IPE 160 au moins\.$/),
      'Potelets IPE 120 trop étroits entre des poteaux HEB 300 : leur tête n’a pas la place de se boulonner sous la traverse. Prendre au moins un IPE 160.',
    ]);
  });
});

describe('potelets sous une ferme', () => {
  // ⚠ Rien ne tient leur tête, et le rapport n'en disait rien : ils y sont pourtant vérifiés appuyés.
  const dit = (p: ProjectParams): string[] => runChecks(p, buildProject(p)).hypotheses.filter((h) => h.startsWith('Potelets'));
  const ferme = TEMPLATES.find((t) => t.id === 'ferme-treillis')!.build();

  it('le rapport dit que leur tête reste à tenir, et la poussée à reprendre', () => {
    const r = runChecks(ferme, buildProject(ferme));
    const poussee = Math.max(...r.piedsDeFacade.filter((x) => x.role === 'potelet').map((x) => x.v));
    expect(dit(ferme)).toHaveLength(1);
    expect(dit(ferme)[0]).toContain(`${decimal(poussee, 1)} kN`);
  });

  it('rien à dire sous une traverse, ni sans potelet', () => {
    expect(dit(D)).toEqual([]);
    expect(dit({ ...ferme, secondary: { ...ferme.secondary, gablePosts: { ...ferme.secondary.gablePosts, enabled: false } } })).toEqual([]);
  });
});
