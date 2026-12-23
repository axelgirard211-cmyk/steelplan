import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { buildSheets } from '../buildSheets';
import { dessinerCadre, fenetreDe, objetTientAuTableau } from '../layout';
import { largeurTexte } from '../metriques';
import { sheetsBordereau } from '../postes';
import { DrawScene } from '../scene';
import type { Sheet } from '../sheet';

/* ================================================================== */
/* Tableau des indices du cartouche                                    */
/* ================================================================== */

describe('tableau des indices', () => {
  const meta = {
    ...DEFAULT_PROJECT.meta,
    indice: 'H',
    revisions: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((indice, k) => ({
      indice,
      date: `2026-0${(k % 9) + 1}-01`,
      objet: `Modification ${indice}`,
      auteur: 'LM',
    })),
  };
  const s = new DrawScene();
  dessinerCadre(s, 'A3', { meta, titre: 'Essai', echelle: 100, page: 1, total: 1 });
  const textes = s.entities.flatMap((e) => (e.kind === 'texte' ? [e] : []));
  const yDe = (t: string): number | undefined => textes.find((e) => e.texte === t)?.at.y;

  it('porte les CINQ dernières diffusions, pas les plus anciennes', () => {
    for (const i of ['D', 'E', 'F', 'G', 'H']) expect(yDe(`Modification ${i}`), i).toBeDefined();
    for (const i of ['A', 'B', 'C']) expect(yDe(`Modification ${i}`), i).toBeUndefined();
  });

  it('pose la plus RÉCENTE en haut, au-dessus des précédentes', () => {
    // Une nouvelle diffusion s'ajoute au-dessus, sans déplacer celles déjà lues.
    expect(yDe('Modification H')!).toBeGreaterThan(yDe('Modification G')!);
    expect(yDe('Modification G')!).toBeGreaterThan(yDe('Modification D')!);
  });

  it('reste dans la bande basse, sans mordre sur la fenêtre de dessin', () => {
    /*
     * ⚠ Le tableau occupe la bande que la fenêtre de dessin laisse vide : il ne
     * doit pas dépasser la hauteur du cartouche, sans quoi il recouvrirait le
     * coin bas-droit de chaque vue, là où tombent les cotations.
     */
    const plafond = fenetreDe('A3').min.y;
    for (const e of textes.filter((t) => /^Modification /.test(t.texte))) {
      expect(e.at.y).toBeLessThan(plafond);
    }
  });

  it('imprime un objet long sur deux lignes, sans toucher à la colonne de l’auteur', () => {
    const objet = 'entraxe des pannes 1 800 → 1 500 mm ; platine de pied, épaisseur 25 mm → 30 mm et 2 autres réglages';
    const long = new DrawScene();
    const revisions = [{ indice: 'B', date: '2026-12-22', objet: `${objet} ${objet}`, auteur: 'AG' }];
    dessinerCadre(long, 'A3', { meta: { ...meta, revisions }, titre: 'Essai', echelle: 100, page: 1, total: 1 });
    const t = long.entities.flatMap((e) => (e.kind === 'texte' ? [e] : []));
    const auteur = t.find((e) => e.texte === 'AUTEUR')!;
    const lignes = t.filter((e) => e.at.x === t.find((x) => x.texte.startsWith('entraxe'))!.at.x && e.hauteur === 2.1);
    expect(lignes).toHaveLength(2);
    for (const l of lignes) expect(l.at.x + largeurTexte(l.texte, 2.1)).toBeLessThan(auteur.at.x);
    // Ce qui ne tient pas se voit : la dernière ligne finit par « … ».
    expect(lignes.map((l) => l.texte).sort((a, b) => Number(a.endsWith('…')) - Number(b.endsWith('…'))).at(-1)).toMatch(/…$/);
    expect([objetTientAuTableau(objet), objetTientAuTableau(`${objet} ${objet}`)]).toEqual([true, false]);
  });

  it('se contente de l’indice du cartouche quand aucune diffusion n’est inscrite', () => {
    const vide = new DrawScene();
    dessinerCadre(vide, 'A3', {
      meta: { ...DEFAULT_PROJECT.meta, revisions: [] },
      titre: 'Essai',
      echelle: 100,
      page: 1,
      total: 1,
    });
    const t = vide.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));
    expect(t).toContain('OBJET DE LA MODIFICATION');
    // Rien d'inventé : pas d'« édition originale » que personne n'a écrite.
    expect(t.some((x) => /originale|première diffusion/i.test(x))).toBe(false);
  });
});

/* ================================================================== */
/* Échelle annoncée                                                    */
/* ================================================================== */

describe('échelle annoncée au cartouche', () => {
  const p = DEFAULT_PROJECT;
  const m = buildProject(p);
  const dossier = buildSheets(m, p, buildBom(p, m), runChecks(p, m));
  /** Ce qui est écrit sous le mot « ÉCHELLE ». */
  const annoncee = (s: Sheet): string | undefined => {
    const t = s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e] : []));
    const case_ = t.find((e) => e.texte === 'ÉCHELLE')!;
    return t.find((e) => e.at.x === case_.at.x && e.at.y < case_.at.y)?.texte;
  };

  it('un tableau, ou des tôles chacune à la sienne, n’en annoncent aucune', () => {
    /*
     * ⚠ « ÉCHELLE 1:1 » sur le plan de découpe : une tôle de 600 mm dessinée sur
     * 60 mm s'y serait mesurée à la règle.
     */
    const familles = ['commande', 'calepinage', 'toles-a-plat', 'montage-ordre', 'nomenclature-', 'note-', 'colisage', 'gammes', 'controle'];
    for (const f of familles) {
      const planches = dossier.filter((x) => x.id.startsWith(f));
      expect(planches.length, f).toBeGreaterThan(0);
      for (const s of planches) expect(annoncee(s), s.id).toBe('—');
    }
    for (const s of sheetsBordereau('debit', dossier, p.meta)) expect(annoncee(s)).toBe('—');
  });

  it('un dessin annonce la sienne, grandeur nature comprise', () => {
    expect(annoncee(dossier.find((x) => x.id === 'debit-PO1')!)).toMatch(/^1:\d+$/);
    const nature = dossier.find((x) => x.kind === 'debit' && x.echelle === 1)!;
    expect(annoncee(nature), nature.id).toBe('1:1');
    // Le bordereau la répète telle quelle : il écrivait « — » pour cette planche.
    const lignes = sheetsBordereau('debit', dossier, p.meta).flatMap((s) => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e] : [])));
    const y = lignes.find((e) => e.texte === nature.titre)!.at.y;
    expect(lignes.filter((e) => e.at.y === y).map((e) => e.texte)).toContain('1:1');
  });
});
