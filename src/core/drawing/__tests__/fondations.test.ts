import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { scellements } from '../../bom/scellements';
import { buildProject } from '../../build/buildProject';
import { groupesDAppuis, listeDeReperes } from '../../checks/fondations';
import { runChecks } from '../../checks/index';
import { decimal } from '../../math/nombre';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';
import { coinLibre, FORMATS } from '../layout';
import { planchesDuPoste } from '../postes';
import { sheetsDescenteDeCharges } from '../sheets/fondationsCharges';
import { ECHELLES } from '../scale';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';
import { coinsDe, seCroisent, textesSuperposes } from './textesSuperposes';

/**
 * DOSSIER DE FONDATIONS — ce que reçoivent le maçon et l'étude béton.
 *
 * ⚠ Une seule planche portait le plan en haut et les efforts en bas : le plan
 * s'écrasait au 1:200, et le tableau s'arrêtait sans le dire quand la place
 * manquait. Un bâtiment de huit travées perdait ses derniers poteaux et ses
 * potelets.
 */

const P = DEFAULT_PROJECT;
const PORTAIL: Ouverture = { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 };
const PORTE: Ouverture = { id: 'P2', face: 'pignon-est', type: 'porte', position: 6500, largeur: 1000, hauteur: 2200, allege: 0 };
const PERCE: ProjectParams = { ...P, ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items: [PORTAIL, PORTE] } };
const LONG: ProjectParams = { ...P, grid: { ...P.grid, nBays: 16 } };
const COURT: ProjectParams = { ...P, grid: { ...P.grid, nBays: 1 } };
const EUROCODE: ProjectParams = { ...P, site: { ...P.site, mode: 'eurocode' } };
const ENCASTRE: ProjectParams = { ...P, frame: { ...P.frame, baseFixity: 'encastre' } };
/** Ses potelets sortent de la file de 30 mm, pour tenir leurs lisses. */
const LARGES: ProjectParams = { ...P, frame: { ...P.frame, columnProfile: 'HEA 300' } };

const dossier = (p: ProjectParams) => {
  const model = buildProject(p);
  const checks = runChecks(p, model);
  const sheets = buildSheets(model, p, buildBom(p, model), checks);
  const fondations = sheets.filter((s) => s.kind === 'fondations');
  return { p, model, checks, sheets, fondations, parId: (debut: string): Sheet[] => fondations.filter((s) => s.id.startsWith(debut)) };
};
const CAS = (
  [...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]), ['percé', PERCE], ['seize travées', LONG], ['une travée', COURT], ['eurocode', EUROCODE], ['encastré', ENCASTRE], ['larges semelles', LARGES]] as [string, ProjectParams][]
).map(([nom, p]): [string, ReturnType<typeof dossier>] => [nom, dossier(p)]);
const DEFAUT = CAS[0]![1];

const textes = (s: Sheet): string[] => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));
const points = (e: DrawEntity): readonly Pt[] =>
  e.kind === 'ligne' ? [e.a, e.b] : e.kind === 'polyligne' ? e.points : e.kind === 'texte' ? [e.at] : e.kind === 'hachure' || e.kind === 'remplissage' ? e.contour : [e.c];

describe('dossier de fondations', () => {
  it('comprend l’implantation, le scellement et la descente de charges', () => {
    expect(DEFAUT.fondations.map((s) => s.id)).toEqual(['fondations', 'fondations-scellement', 'fondations-charges']);
  });

  it('part en entier au génie civil ; le monteur n’a que faire des charges', () => {
    const chez = (poste: Parameters<typeof planchesDuPoste>[1]) => planchesDuPoste(DEFAUT.sheets, poste).map((x) => x.sheet.id).filter((id) => id.startsWith('fondations'));
    expect(chez('genie-civil')).toEqual(['fondations', 'fondations-scellement', 'fondations-charges']);
    expect(chez('montage')).toEqual(['fondations', 'fondations-scellement']);
  });

  it.each(CAS)('%s : rien ne sort de la feuille, ne passe sous le cartouche ni ne se superpose', (_nom, d) => {
    for (const s of d.fondations) {
      const f = FORMATS[s.format];
      for (const e of s.scene.entities) {
        if (e.layer === 'cartouche' || e.layer === 'cadre') continue;
        for (const q of points(e)) {
          expect(q.x, s.id).toBeGreaterThan(20);
          // À hauteur du cartouche, il ne reste de libre que le coin gauche, avant le tableau des indices.
          expect(q.x, s.id).toBeLessThan(q.y > 50 ? f.largeur - 10 : (coinLibre(s.format)?.max.x ?? 0));
          expect(q.y, s.id).toBeGreaterThan(10);
          expect(q.y, s.id).toBeLessThan(f.hauteur - 10);
        }
      }
      expect(textesSuperposes(s), s.id).toEqual([]);
    }
  });
});

describe('implantation des tiges', () => {
  const plan = (d: ReturnType<typeof dossier>): Sheet => d.fondations.find((s) => s.id === 'fondations')!;

  it.each(CAS)('%s : une tige dessinée par trou de platine, à sa place', (_nom, d) => {
    const s = plan(d);
    expect(ECHELLES).toContain(s.echelle);
    const cercles = s.scene.entities.flatMap((e) => (e.kind === 'cercle' && e.layer === 'contour' ? [e.c] : []));
    const trous = d.model.plates
      .filter((pl) => pl.kind === 'platine-pied')
      .flatMap((pl) => pl.holes.map(({ at }) => ({ x: pl.origin.x + pl.u.x * at.y + pl.v.x * at.z, y: pl.origin.y + pl.u.y * at.y + pl.v.y * at.z })));
    expect(cercles).toHaveLength(trous.length);
    // Même figure, à l'échelle : une translation superpose les cercles aux trous.
    const ordre = (l: readonly Pt[]): Pt[] => [...l].sort((a, b) => a.x - b.x || a.y - b.y);
    const cle = (q: Pt): Pt => ({ x: Math.round(q.x * 1e4) / 1e4, y: Math.round(q.y * 1e4) / 1e4 });
    const c = ordre(cercles.map(cle));
    const t = ordre(trous.map((q) => cle({ x: q.x / s.echelle, y: q.y / s.echelle })));
    for (const [i, q] of c.entries()) {
      expect(q.x - t[i]!.x).toBeCloseTo(c[0]!.x - t[0]!.x, 3);
      expect(q.y - t[i]!.y).toBeCloseTo(c[0]!.y - t[0]!.y, 3);
    }
  });

  it.each(CAS)('%s : chaque pied porte son repère et celui de sa platine', (_nom, d) => {
    const t = textes(plan(d));
    for (const type of scellements(d.model, d.p)) {
      for (const pied of type.pieds) expect(t, pied.repere).toContain(pied.repere);
    }
    const pieds = scellements(d.model, d.p).flatMap((x) => x.pieds.map(() => x.mark));
    for (const mark of new Set(pieds)) expect(t.filter((x) => x === mark), mark).toHaveLength(pieds.filter((x) => x === mark).length);
  });

  it('se lit au 1:100 : un A2 plutôt qu’un A3 au 1:200', () => {
    expect(plan(DEFAUT)).toMatchObject({ format: 'A2', echelle: 100 });
  });

  it('cote les travées, les potelets et l’équerrage', () => {
    const t = textes(plan(DEFAUT));
    expect(t.filter((x) => x === '6000')).toHaveLength(5);
    expect(t).toContain('30000');
    // Trois potelets à 5 m dans chaque pignon.
    expect(t.filter((x) => x === '5000')).toHaveLength(8);
    expect(t).toContain('20000');
    // √(30² + 20²) = 36,056 m.
    expect(t.some((x) => x.includes('A1–B6') && x.includes('36\u00a0056'))).toBe(true);
  });

  it('ne nomme chaque platine qu’une fois dans ses notes', () => {
    const d = CAS.find(([n]) => n === 'percé')![1];
    const ligne = textes(plan(d)).find((x) => x.startsWith('Platines'))!;
    for (const mark of new Set(scellements(d.model, d.p).map((x) => x.mark))) expect(ligne.split(`${mark} :`), mark).toHaveLength(2);
    expect(ligne).toContain('PP3 : 4 pieds de montants d’ouverture, 2 M24');
  });

  it('cote les montants d’ouverture depuis les files', () => {
    const { model, p } = dossier(PERCE);
    const t = textes(plan(CAS.find(([n]) => n === 'percé')![1]));
    // Portail de 4 m entre les files 2 et 3 : les deux montants referment la travée.
    const xs = scellements(model, p)
      .flatMap((x) => x.pieds)
      .filter((x) => x.porteur.role === 'chevetre' && x.platine.origin.y < 0)
      .map((x) => x.platine.origin.x)
      .sort((a, b) => a - b);
    for (const v of [xs[0]! - 6000, xs[1]! - xs[0]!, 12000 - xs[1]!]) expect(t, `${v}`).toContain(String(Math.round(v)));
  });
});

describe('scellement des tiges', () => {
  it.each(CAS)('%s : un bloc par type, avec ses pieds, ses tiges et ses niveaux', (_nom, d) => {
    const t = d.parId('fondations-scellement').flatMap(textes);
    const types = scellements(d.model, d.p);
    expect(types.length).toBeGreaterThan(0);
    for (const x of types) {
      expect(t.some((l) => l.startsWith(`${x.mark} — `)), x.mark).toBe(true);
      expect(t.some((l) => l.includes(`${x.tiges.length} M${x.tige.d} classe ${x.tige.classe} par pied`)), x.mark).toBe(true);
      expect(t).toContain(String(x.scellement));
      expect(t).toContain(String(x.depassement));
      expect(t).toContain(`−${decimal(-x.arase / 1000, 3)}`);
      const reperes = new Set(x.pieds.map((q) => q.repere));
      for (const r of reperes) {
        const cite = t.some((l) => l.split(/[ ,×]+/).includes(r)) || t.includes(listeDeReperes([...reperes]));
        expect(cite, r).toBe(true);
      }
    }
  });

  it('cote chaque tige depuis les axes', () => {
    const t = DEFAUT.parId('fondations-scellement').flatMap(textes);
    // Pied de poteau : ±130 et ±230 ; platine 350 × 550.
    expect(t.filter((x) => x === '130')).toHaveLength(2);
    expect(t.filter((x) => x === '230')).toHaveLength(2);
    expect(t).toContain('350');
    expect(t).toContain('550');
    // Pied de potelet : 45 de part et d'autre de l'âme.
    expect(t.filter((x) => x === '45')).toHaveLength(2);
  });

  it('dit de quel côté tombe un montant d’ouverture, et de combien', () => {
    const d = CAS.find(([n]) => n === 'percé')![1];
    const t = d.parId('fondations-scellement').flatMap(textes);
    const montants = scellements(d.model, d.p).filter((x) => x.deport > 0);
    expect(montants.length).toBeGreaterThan(0);
    for (const x of montants) expect(t).toContain(String(Math.round(x.deport)));
    expect(t.filter((x) => x === 'extérieur')).toHaveLength(montants.length);
    // Deux bandes d'une même platine se distinguent par leur déport.
    const titres = t.filter((x) => /^PP\d+ — /.test(x));
    expect(new Set(titres).size).toBe(titres.length);
  });

  it('montre d’une flèche où est le dehors, même quand le pied n’en est qu’à 30 mm', () => {
    // ⚠ « extérieur » s'écrivait au-dessus du pied : à 30 mm de l'axe, le mot ne montrait aucun côté.
    const fleches = (nom: string): string[] =>
      CAS.find(([n]) => n === nom)![1].parId('fondations-scellement').flatMap((s) => {
        const pleins = s.scene.entities.flatMap((e) => (e.kind === 'remplissage' && e.contour.length === 3 ? [e.contour] : []));
        return s.scene.entities.flatMap((e) => {
          if (e.kind !== 'texte' || e.texte !== 'extérieur') return [];
          const loin = (c: readonly Pt[]): number => Math.hypot(c[0]!.x - e.at.x, c[0]!.y - e.at.y);
          const [pointe, a, b] = pleins.reduce((x, y) => (loin(y) < loin(x) ? y : x)) as [Pt, Pt, Pt];
          const [dx, dy] = [pointe.x - (a.x + b.x) / 2, pointe.y - (a.y + b.y) / 2];
          expect(loin([pointe])).toBeLessThan(8);
          return [Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'droite' : 'gauche') : dy > 0 ? 'haut' : 'bas'];
        });
      });
    // Le portail est sur la file A, la porte sur le pignon est ; les potelets se lisent au pignon ouest.
    expect(fleches('percé')).toEqual(['bas', 'droite']);
    expect(fleches('larges semelles')).toEqual(['gauche']);
  });

  it('n’écrit rien sur la platine ni sur ses tiges', () => {
    // « extérieur » s'écrivait à cheval sur le bord de la platine d'un montant de pignon.
    for (const [nom, d] of CAS) {
      for (const s of d.parId('fondations-scellement')) {
        const platines = s.scene.entities.flatMap((e) => (e.kind === 'polyligne' && e.fermee && e.layer === 'contour' && e.points.length === 4 ? [e.points] : []));
        for (const e of s.scene.entities) {
          if (e.kind !== 'texte' || e.layer === 'cartouche') continue;
          const c = coinsDe(e);
          for (const pl of platines) expect(seCroisent(c, pl, 0), `${nom} ${e.texte}`).toBe(false);
        }
      }
    }
  });
});

describe('descente de charges', () => {
  it.each(CAS)('%s : aucun texte ne déborde de sa colonne', (_nom, d) => {
    // « 1,35 G + 1,50 W (→ cpi +0,2) + 0,75 S » passait à travers le bord du tableau.
    for (const s of d.parId('fondations-charges')) {
      const verticales = s.scene.entities.flatMap((e) => (e.kind === 'ligne' && e.layer === 'contour-fin' && Math.abs(e.a.x - e.b.x) < 1e-9 ? [e] : []));
      for (const e of s.scene.entities) {
        if (e.kind !== 'texte' || e.layer === 'cartouche') continue;
        const [bg, , hd] = coinsDe(e) as [Pt, Pt, Pt, Pt];
        for (const v of verticales) {
          const [bas, haut] = [Math.min(v.a.y, v.b.y), Math.max(v.a.y, v.b.y)];
          const traverse = v.a.x > bg.x && v.a.x < hd.x && bas < hd.y && haut > bg.y;
          expect(traverse, e.texte).toBe(false);
        }
      }
    }
  });

  const lignes = (d: ReturnType<typeof dossier>): string[][] => {
    // Une ligne de tableau : les textes de même hauteur sur la feuille, de gauche à droite.
    return d.parId('fondations-charges').flatMap((s) => {
      const parY = new Map<number, { x: number; t: string }[]>();
      for (const e of s.scene.entities) {
        if (e.kind !== 'texte' || e.layer === 'cartouche') continue;
        const y = Math.round(e.at.y * 10);
        parY.set(y, [...(parY.get(y) ?? []), { x: e.at.x, t: e.texte }]);
      }
      return [...parY].sort((a, b) => b[0] - a[0]).map(([, l]) => l.sort((a, b) => a.x - b.x).map((x) => x.t));
    });
  };
  const n1 = (v: number): string => decimal(v, 1);

  it.each(CAS)('%s : tous les pieds y sont, sous chaque action seule', (_nom, d) => {
    const l = lignes(d);
    const groupes = groupesDAppuis(d.checks.reactions);
    // Les groupes couvrent tous les appuis, sans doublon.
    expect(groupes.flatMap((g) => g.reperes).sort()).toEqual(d.checks.reactions.map((a) => a.repere).sort());
    const aplat = l.flat();
    for (const g of groupes) expect(aplat).toContain(listeDeReperes(g.reperes));
    for (const [i, a] of (groupes[0]?.actions ?? []).entries()) {
      const rangee = l.find((x) => x[0] === a.action);
      expect(rangee, a.action).toBeDefined();
      for (const g of groupes) {
        const t = g.actions[i]!;
        expect(rangee).toContain(n1(t.n));
        expect(rangee).toContain(n1(t.v));
      }
    }
  });

  it.each(CAS)('%s : une ligne d’enveloppe ne porte que des efforts d’une même combinaison', (_nom, d) => {
    const l = lignes(d);
    for (const g of groupesDAppuis(d.checks.reactions)) {
      for (const e of g.enveloppe) {
        const rangee = l.find((x) => x.includes(e.combinaison) && x.includes(e.cas) && x.includes(n1(e.n)) && x.includes(n1(e.v)));
        expect(rangee, `${g.reperes[0]} ${e.cas}`).toBeDefined();
      }
    }
  });

  it('n’envoie pas les notes seules sur une seconde feuille', () => {
    // ⚠ Deux cas de vent de plus, et la légende des signes partait seule au milieu d'un A3 vide.
    const site = (p: ProjectParams): ProjectParams => ({ ...p, site: { ...p.site, mode: 'eurocode' } });
    for (const p of [P, PERCE, ENCASTRE, ...TEMPLATES.map((t) => t.build())].flatMap((x) => [x, site(x)])) {
      const model = buildProject(p);
      const feuilles = sheetsDescenteDeCharges(model, runChecks(p, model), { meta: p.meta });
      for (const s of feuilles) expect(textes(s), `${p.grid.roofType} ${p.grid.span} ${p.site.mode} ${s.id}`).toContain('N (kN)');
    }
  });

  it('n’écrit de colonne M que si un pied est encastré', () => {
    const entete = (d: ReturnType<typeof dossier>): string[] => lignes(d).flat().filter((x) => x === 'M (kN·m)');
    expect(entete(DEFAUT)).toEqual([]);
    expect(entete(CAS.find(([n]) => n === 'encastré')![1]).length).toBeGreaterThan(0);
  });

  it.each(CAS)('%s : les pieds de façade et les palées y sont, sans coefficient et pondérés', (_nom, d) => {
    const l = lignes(d);
    for (const a of d.checks.piedsDeFacade) {
      const pieces = d.model.members.filter((x) => x.role === a.role && x.mark === a.mark).map((x) => x.assemblage);
      const rangee = l.find((x) => pieces.every((r) => x[0]?.split(', ').includes(r)));
      for (const v of [n1(a.poids), `± ${n1(a.ventSeul)}`, n1(a.n), `± ${n1(a.v)}`]) expect(rangee, a.mark).toContain(v);
    }
    for (const x of d.checks.palees) {
      const rangee = l.find((y) => y.some((t) => t.includes(`${x.pieds[0]}–${x.pieds[1]}`)));
      expect(rangee, x.pieds.join('–')).toContain(`± ${n1(x.h)}`);
      expect(rangee).toContain(`± ${n1(x.n)}`);
    }
  });

  it('dit quels pieds se soulèvent, file par file', () => {
    const t = DEFAUT.parId('fondations-charges').flatMap(textes);
    expect(t.some((x) => x.startsWith('Soulèvement : A1 à A6, B1 à B6.'))).toBe(true);
  });

  it('dit avec quel vent se cumulent les palées', () => {
    // En vent saisi, le tableau n'a que des vents de travers : rien à cumuler.
    const dit = (d: ReturnType<typeof dossier>): string => d.parId('fondations-charges').flatMap(textes).join(' ');
    expect(dit(DEFAUT)).toContain('ne se cumulent ni avec W ni avec W⁻');
    const eurocode = CAS.find(([n]) => n === 'eurocode')![1];
    expect(dit(eurocode)).toContain('s’ajoutent aux actions W (pignon');
    expect(eurocode.checks.reactions[0]!.elementaires!.some((a) => a.combinaison.startsWith('W (pignon'))).toBe(true);
  });

  it('donne les efforts de TOUS les pieds scellés, montants d’ouverture compris', () => {
    const d = CAS.find(([n]) => n === 'percé')![1];
    const t = d.parId('fondations-charges').flatMap(textes).join(' ');
    const montants = new Set(scellements(d.model, d.p).flatMap((x) => x.pieds).filter((x) => x.porteur.role === 'chevetre').map((x) => x.repere));
    expect(montants.size).toBeGreaterThan(0);
    for (const r of montants) expect(t).toContain(r);
    expect(t).toContain('Pieds de potelets et de montants d’ouverture');
    expect(t).not.toContain('ne sont pas calculés');
  });
});
