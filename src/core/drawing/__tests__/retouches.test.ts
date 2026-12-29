import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { buildBom } from '../../bom/index';
import { runChecks } from '../../checks/index';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { buildSheets } from '../buildSheets';
import { translation, transformer } from '../geometrie2d';
import {
  appliquerRetouches,
  cleDeRef,
  elementsEditables,
  empreintes,
  reecrire,
  rendre,
  retouchesVides,
  valider,
  type ElementEditable,
  type EntiteDessin,
  type RefEntite,
  type RetouchesDePlanche,
} from '../retouches';
import { DrawScene, pt, type DrawEntity } from '../scene';
import type { Sheet } from '../sheet';

/**
 * RETOUCHES DU DESSINATEUR.
 *
 * ⚠ La promesse est double : une retouche SURVIT à la régénération du dossier,
 * et une retouche dont le plan a changé sous elle est SIGNALÉE — jamais
 * appliquée à l'aveugle, jamais perdue en silence.
 */

const dossier = (p: ProjectParams): Sheet[] => {
  const m = buildProject(p);
  return buildSheets(m, p, buildBom(p, m), runChecks(p, m));
};
const planche = (p: ProjectParams, id: string): Sheet => {
  const s = dossier(p).find((x) => x.id === id);
  if (!s) throw new Error(`planche ${id} absente`);
  return s;
};

const D = DEFAULT_PROJECT;
const ID = dossier(D).find((s) => s.id.startsWith('detail'))?.id ?? 'plan';
const S = planche(D, ID);
let n = 0;
const id = (): string => `t${++n}`;

const ajouter = (r: RetouchesDePlanche, l: readonly EntiteDessin[]): RetouchesDePlanche => reecrire(r, [], l, id).retouches;
const effacer = (r: RetouchesDePlanche, refs: readonly RefEntite[]): RetouchesDePlanche => reecrire(r, refs.map((ref) => ({ el: { ref }, par: [] })), [], id).retouches;
const modifier = (r: RetouchesDePlanche, l: readonly ElementEditable[], f: (e: EntiteDessin) => EntiteDessin): RetouchesDePlanche =>
  reecrire(r, l.map((el) => ({ el, par: [f(el.source)] })), [], id).retouches;

describe('empreintes des entités générées', () => {
  it('sont STABLES d’une régénération à l’autre', () => {
    // ⚠ Sans cela, chaque modification du modèle — même sans rapport — rendrait
    // toutes les retouches « à revoir ».
    expect(empreintes(planche(D, ID).scene.entities)).toEqual(empreintes(S.scene.entities));
  });

  it('sont uniques sur la planche, doublons compris', () => {
    const e = empreintes(S.scene.entities);
    expect(new Set(e).size).toBe(e.length);
  });
});

describe('composition sur la planche', () => {
  const elements = elementsEditables(S, undefined);
  const texte = elements.find((el) => el.source.kind === 'texte' && el.ref.type === 'generee');

  it('sans retouche, rend la planche telle quelle', () => {
    expect(appliquerRetouches(S, undefined).sheet).toBe(S);
    expect(elements).toHaveLength(S.scene.length);
  });

  it('efface une entité générée, et elle seule', () => {
    if (!texte) throw new Error('aucun texte');
    const r = effacer(retouchesVides(ID), [texte.ref]);
    const out = appliquerRetouches(S, r).sheet;
    expect(out.scene.length).toBe(S.scene.length - 1);
  });

  it('ajoute les tracés du dessinateur par-dessus', () => {
    const r = ajouter(retouchesVides(ID), [{ kind: 'ligne', a: pt(10, 10), b: pt(50, 10), layer: 'contour' }]);
    expect(appliquerRetouches(S, r).sheet.scene.length).toBe(S.scene.length + 1);
  });

  it('modifie une entité générée en la masquant et en gardant son ORIGINE', () => {
    if (!texte) throw new Error('aucun texte');
    const r = modifier(retouchesVides(ID), [texte], (e) => transformer(e, translation(5, 0)));
    expect(r.masques).toHaveLength(1);
    expect(r.ajouts[0]?.origine).toBe(r.masques[0]);
    const out = appliquerRetouches(S, r);
    expect(out.sheet.scene.length).toBe(S.scene.length);
    expect(out.aRevoir).toBe(0);
  });

  it('modifie un ajout sur place, et efface un ajout sans laisser de trace', () => {
    const r1 = ajouter(retouchesVides(ID), [{ kind: 'cercle', c: pt(20, 20), r: 3, layer: 'contour' }]);
    const el = elementsEditables(S, r1).find((x) => x.ref.type === 'ajout');
    if (!el) throw new Error('ajout absent');
    const r2 = modifier(r1, [el], (e) => transformer(e, translation(1, 1)));
    expect(r2.ajouts).toHaveLength(1);
    expect(r2.masques).toHaveLength(0);
    expect(effacer(r2, [el.ref]).ajouts).toHaveLength(0);
  });

  it('dessine ce qui remplace une entité à la place de celle-ci', () => {
    if (!texte) throw new Error('aucun texte');
    const rang = elements.indexOf(texte);
    const r = modifier(retouchesVides(ID), [texte], (e) => transformer(e, translation(5, 0)));
    expect(elementsEditables(S, r)[rang]?.source).toEqual(transformer(texte.source, translation(5, 0)));
  });

  it('dessine une cote avec la longueur RÉELLE, à l’échelle de la vue qu’elle mesure', () => {
    const lus = (echelle: number): string[] =>
      appliquerRetouches(S, ajouter(retouchesVides(ID), [{ kind: 'cote', a: pt(10, 10), b: pt(30, 10), decalage: 5, texte: '', layer: 'cotation', echelle }])).sheet.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));
    expect(lus(7)).toContain('140');
    // ⚠ Un dossier d'avant ne la disait pas : elle se relit là où est la cote.
    expect(lus(0)).toContain(String(20 * S.echelle));
  });
});

describe('réécriture', () => {
  const ligne = (y: number): DrawEntity => ({ kind: 'ligne', a: pt(0, y), b: pt(10, y), layer: 'contour' });
  const scene = new DrawScene();
  for (const y of [1, 2, 3]) scene.entite(ligne(y));
  const feuille = { ...S, id: 'essai', scene };
  const [un, deux] = elementsEditables(feuille, undefined) as [ElementEditable, ElementEditable, ElementEditable];
  const tracees = (r: RetouchesDePlanche): number[] => elementsEditables(feuille, r).map((el) => (el.source as Extract<DrawEntity, { kind: 'ligne' }>).a.y);

  it('dit où est passé chaque objet, pour que la sélection le suive', () => {
    const a = reecrire(retouchesVides('essai'), [{ el: un, par: [ligne(1.2), ligne(1.4)] }], [ligne(9)], id);
    expect(a.suite.get(cleDeRef(un.ref))).toHaveLength(2);
    expect(a.neuves).toHaveLength(1);
    expect(tracees(a.retouches)).toEqual([1.2, 1.4, 2, 3, 9]);
    // Les deux moitiés viennent du même trait.
    expect(a.retouches.ajouts.map((x) => x.origine !== '')).toEqual([true, true, false]);

    // Repris, un ajout garde son nom : sa clé ne change pas.
    const [cle] = a.suite.get(cleDeRef(un.ref)) as [string, string];
    const el = elementsEditables(feuille, a.retouches).find((x) => cleDeRef(x.ref) === cle);
    if (!el) throw new Error('morceau perdu');
    const b = reecrire(a.retouches, [{ el, par: [ligne(1.3), ligne(1.35)] }], [], id);
    expect(b.suite.get(cle)?.[0]).toBe(cle);
    expect(tracees(b.retouches)).toEqual([1.3, 1.35, 1.4, 2, 3, 9]);
    expect(b.retouches.ajouts[1]?.origine).toBe(b.retouches.ajouts[0]?.origine);
  });

  it('efface sans reste, et dit que l’objet n’est plus nulle part', () => {
    const a = reecrire(retouchesVides('essai'), [{ el: deux, par: [] }], [], id);
    expect(a.suite.get(cleDeRef(deux.ref))).toEqual([]);
    expect(tracees(a.retouches)).toEqual([1, 3]);
  });

  it('rend l’entité générée, et retire tout ce qui la remplaçait', () => {
    const a = reecrire(retouchesVides('essai'), [{ el: un, par: [ligne(1.2), ligne(1.4)] }, { el: deux, par: [] }], [ligne(9)], id).retouches;
    const cle = (el: ElementEditable): string => (el.ref as { readonly cle: string }).cle;
    expect(tracees(rendre(a, [cle(un)]))).toEqual([1, 3, 9]);
    expect(tracees(rendre(a, [cle(un), cle(deux)]))).toEqual([1, 2, 3, 9]);
  });
});

describe('après régénération', () => {
  it('signale une retouche dont l’entité d’origine a changé, et la garde', () => {
    /*
     * ⚠ Le dessinateur a déplacé la cote de portée ; puis la portée change et
     * la cote générée porte une autre valeur. Sa version déplacée reste — on ne
     * jette pas son travail — mais elle est signalée : le plan a bougé sous elle.
     */
    const plan = planche(D, 'plan');
    const cible = elementsEditables(plan, undefined).find((el) => el.source.kind === 'texte' && el.source.texte === String(D.grid.span));
    if (!cible) throw new Error('cote de portée absente du plan');
    const r: RetouchesDePlanche = modifier(retouchesVides('plan'), [cible], (e) => transformer(e, translation(2, 2)));
    const autre = planche({ ...D, grid: { ...D.grid, span: D.grid.span + 2000 } }, 'plan');
    const out = appliquerRetouches(autre, r);
    // Le texte déplacé cache celui d'origine : il ne se compte qu'une fois.
    expect(out.aRevoir).toBe(1);
    // Et sur la planche inchangée, rien à revoir.
    expect(appliquerRetouches(plan, r).aRevoir).toBe(0);
    // Une fois vérifiée, la retouche devient un ajout ordinaire.
    const v = valider(r, autre);
    expect(appliquerRetouches(autre, v).aRevoir).toBe(0);
    expect(v.masques).toEqual([]);
  });

  it('garde intactes les retouches d’une planche que la modification ne touche pas', () => {
    const r = ajouter(retouchesVides(ID), [{ kind: 'ligne', a: pt(10, 10), b: pt(50, 10), layer: 'contour' }]);
    const autre = planche({ ...D, finition: { ...D.finition, note: 'autre consigne' } }, ID);
    expect(appliquerRetouches(autre, r).aRevoir).toBe(0);
  });
});
