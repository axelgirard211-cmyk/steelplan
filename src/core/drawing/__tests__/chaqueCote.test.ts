import { afterAll, describe, expect, it, vi } from 'vitest';
import { DrawScene, type DrawEntity, type Pt } from '../scene';

/**
 * TOUTES LES COTES DE TOUS LES PLANS, relues par la règle. Ce qu'un plan écrit vient du
 * modèle ; ce que la main y mesure vient du papier. Les deux doivent dire la même chose, à
 * quelque échelle que soit la vue, et par-dessus ce qu'elle saute.
 */
interface Ecrite {
  readonly scene: DrawScene;
  readonly a: Pt;
  readonly b: Pt;
  /** Une cote cumulée a un sens : elle recule devant son origine. */
  readonly v: number;
  /** Elle ne compte que ce qui se parcourt le long de la barre, à quelque hauteur que soient ses points. */
  readonly auLong?: true;
}
const { ecrites, muet } = vi.hoisted(() => ({ ecrites: [] as Ecrite[], muet: { n: 0 } }));

vi.mock('../dimension', async (original) => {
  const vrai = await original<typeof import('../dimension')>();
  const noter = (x: Ecrite): void => void (muet.n === 0 && ecrites.push(x));
  return {
    ...vrai,
    coteLineaire: (...l: Parameters<typeof vrai.coteLineaire>) => (noter({ scene: l[0], a: l[1], b: l[2], v: l[4] }), vrai.coteLineaire(...l)),
    coteRepetee: (...l: Parameters<typeof vrai.coteRepetee>) => (noter({ scene: l[0], a: l[1], b: l[2], v: l[4] * l[5] }), vrai.coteRepetee(...l)),
    chaineDeCotes: (...l: Parameters<typeof vrai.chaineDeCotes>) => {
      const [scene, points, , valeurs] = l;
      points.slice(1).forEach((b, i) => noter({ scene, a: points[i] as Pt, b, v: valeurs[i] as number }));
      vrai.chaineDeCotes(...l);
    },
  };
});
vi.mock('../barre/cotes', async (original) => {
  const vrai = await original<typeof import('../barre/cotes')>();
  return {
    ...vrai,
    cotesCumulees: (...l: Parameters<typeof vrai.cotesCumulees>) => {
      const [scene, origine, points] = l;
      for (const { s, vise } of points) ecrites.push({ scene, a: { x: origine.x, y: vise.y }, b: vise, v: s - origine.s, auLong: true });
      return vrai.cotesCumulees(...l);
    },
    // Elle se trace au-dessus de la barre ; ce qu'elle cote est la barre.
    coteDeLongueur: (...l: Parameters<typeof vrai.coteDeLongueur>) => {
      ecrites.push({ scene: l[0], a: l[1], b: l[2], v: l[4], auLong: true });
      muet.n++;
      vrai.coteDeLongueur(...l);
      muet.n--;
    },
  };
});

/** La scène où l'on a versé celle-ci. */
const versee = new Map<DrawScene, DrawScene>();
const { fusionner, trou } = DrawScene.prototype;
vi.spyOn(DrawScene.prototype, 'fusionner').mockImplementation(function (this: DrawScene, autre) {
  versee.set(autre, this);
  return fusionner.call(this, autre);
});
const trous = new Set<DrawEntity>();
vi.spyOn(DrawScene.prototype, 'trou').mockImplementation(function (this: DrawScene, ...l) {
  trou.apply(this, l);
  trous.add(this.entities.at(-1) as DrawEntity);
  return this;
});
afterAll(() => vi.restoreAllMocks());
const ouElleFinit = (s: DrawScene): DrawScene => {
  const dans = versee.get(s);
  return dans ? ouElleFinit(dans) : s;
};

const { buildBom } = await import('../../bom/index');
const { buildProject } = await import('../../build/buildProject');
const { runChecks } = await import('../../checks/index');
const { TEMPLATES } = await import('../../model/templates');
const { buildSheets } = await import('../buildSheets');
const { rayonDe } = await import('../mesures2d');
const { regleDe } = await import('../regle');

describe.each(TEMPLATES.map((t) => [t.id, t] as const))('%s', (_, t) => {
  const p = t.build();
  const model = buildProject(p);
  ecrites.length = 0;
  const dossier = buildSheets(model, p, buildBom(p, model), runChecks(p, model));
  const cotes = [...ecrites];

  it('chaque cote se retrouve sur le papier', () => {
    const [fausses, lues]: [string[], Ecrite[]] = [[], []];
    for (const sheet of dossier) {
      const regle = regleDe(sheet, undefined, []);
      for (const c of cotes.filter((x) => ouElleFinit(x.scene) === sheet.scene)) {
        lues.push(c);
        const d = regle.chemin(c.a, c.b);
        const [lue, dite] = c.auLong ? [d.x, c.v] : [Math.hypot(d.x, d.y), Math.abs(c.v)];
        // La valeur écrite est arrondie au millimètre.
        if (Math.abs(lue - dite) > 0.501) fausses.push(`${sheet.id} : ${dite.toFixed(1)} écrit, ${lue.toFixed(1)} mesuré, de ${c.a.x.toFixed(1)},${c.a.y.toFixed(1)} à ${c.b.x.toFixed(1)},${c.b.y.toFixed(1)}`);
      }
    }
    expect(fausses).toEqual([]);
    expect(lues.length).toBeGreaterThan(300);
  });

  it('chaque trou a le diamètre d’un trou du modèle', () => {
    const diametres = new Set([...model.members, ...model.plates].flatMap((x) => x.holes.map((h) => h.d)));
    const lus = new Set<number>();
    for (const sheet of dossier) {
      const regle = regleDe(sheet, undefined, []);
      for (const e of sheet.scene.entities) if (e.kind === 'cercle' && trous.has(e)) lus.add(Math.round(2 * rayonDe(e) * regle.de(e) * 1000) / 1000);
    }
    expect([...lus].filter((d) => !diametres.has(d))).toEqual([]);
    expect(lus.size).toBeGreaterThan(2);
  });
});
