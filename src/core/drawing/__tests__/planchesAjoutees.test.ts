import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { piecesDe } from '../../edition3d/lexique';
import { translation } from '../../edition3d/mouvement';
import { deplacer } from '../../edition3d/mouvoir';
import { deserializeProject, serializeProject } from '../../io/serialize';
import { v3 } from '../../math/vec3';
import { DEFAULT_PROJECT as P } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { buildSheets } from '../buildSheets';
import { largeurTexte } from '../metriques';
import { nouvellePlanche } from '../planchesAjoutees';
import { destinataires, planchesDuPoste } from '../postes';
import { valider, type RetouchesDePlanche } from '../retouches';
import { pt } from '../scene';
import type { Sheet } from '../sheet';
import { retouchee, suivre } from '../suiviDesRetouches';

/**
 * PLANCHES AJOUTÉES À LA MAIN — dans le dossier comme les autres, et sans jamais laisser croire
 * qu'elles suivent le modèle.
 */
const FEUILLE = { format: 'A3', echelle: 10, postes: ['montage'] } as const;
const [M, BOM] = [buildProject(P), buildBom(P, buildProject(P))];
const CALCUL = runChecks(P, M);
const dossier = (p: ProjectParams): Sheet[] => buildSheets(buildProject(p), p, BOM, CALCUL);
const avec = (...retouches: RetouchesDePlanche[]): ProjectParams => ({ ...P, retouches });
const textes = (s: Sheet | undefined): string[] => (s?.scene.entities ?? []).flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));
const trait = { id: 'r1', origine: '', entite: { kind: 'ligne', a: pt(50, 100), b: pt(150, 100), layer: 'contour' } } as const;

const AVANT = dossier(P);
const blanche = nouvellePlanche([], FEUILLE);

describe('au dossier', () => {
  it('ferme la marche, avec son cadre et son cartouche : aucune autre ne change de numéro', () => {
    const apres = dossier(avec(blanche));
    expect(apres.map((s) => s.id)).toEqual([...AVANT.map((s) => s.id), 'ajoutee-1']);
    const n = apres.length;
    expect(textes(apres[0])).toContain(`1/${n}`);
    const s = apres.at(-1);
    expect(s).toMatchObject({ kind: 'ajoutee', titre: 'Planche ajoutée 1', format: 'A3', echelle: 10 });
    expect(textes(s)).toEqual(expect.arrayContaining(['Planche ajoutée 1', '1:10', `${n}/${n}`]));
    expect(textes(s).some((t) => t.includes('§'))).toBe(false);
  });

  it('va à ceux que l’on a dits, et au bureau d’études quand on n’a nommé personne', () => {
    const [a, b] = [blanche, { ...blanche, planche: 'ajoutee-2', feuille: { ...FEUILLE, postes: [] } }];
    const l = dossier(avec(a, b)).slice(-2);
    expect(l.map(destinataires)).toEqual([['montage'], ['bureau']]);
    expect(planchesDuPoste(l, 'debit')).toEqual([]);
  });

  it('sans échelle, n’en annonce aucune', () => {
    const s = dossier(avec({ ...blanche, feuille: { ...FEUILLE, echelle: 0 } })).at(-1);
    expect(s).toMatchObject({ sansEchelle: true });
    expect(textes(s)).toContain('—');
  });

  it('un titre trop long rapetisse et reste dans sa case', () => {
    const titre = 'Détail de fixation de la rive haute du bardage sur la lisse, façade ouest, entre les files 3 et 4 (variante demandée par le poseur)';
    const s = dossier(avec({ ...blanche, titre })).at(-1) as Sheet;
    const e = s.scene.entities.find((x) => x.kind === 'texte' && x.texte === titre);
    if (e?.kind !== 'texte') throw new Error('pas de titre');
    expect(e.at.x + largeurTexte(titre, e.hauteur, true)).toBeLessThanOrEqual(420 - 10 - 2 + 1e-9);
    expect(e.hauteur).toBeGreaterThan(2);
  });

  it('chacune a son nom, même quand on en a retiré', () => {
    const l = [blanche];
    l.push(nouvellePlanche(l, FEUILLE), nouvellePlanche([...l, nouvellePlanche(l, FEUILLE)], FEUILLE));
    expect(l.map((r) => r.planche)).toEqual(['ajoutee-1', 'ajoutee-2', 'ajoutee-3']);
    expect(nouvellePlanche([l[2] as RetouchesDePlanche], FEUILLE).planche).toBe('ajoutee-4');
  });
});

describe('le modèle change', () => {
  /** Dessinée sur le modèle d'aujourd'hui. */
  const modele = (dossier(avec(blanche)).at(-1) as Sheet).modele as string;
  const dessinee: RetouchesDePlanche = { ...blanche, feuille: { ...FEUILLE, modele }, ajouts: [trait] };
  const aRevoir = (p: ProjectParams): number => {
    const s = dossier(p).at(-1) as Sheet;
    return retouchee(s, p.retouches.at(-1)).aRevoir;
  };

  it('elle le dit, et le dossier avec elle ; vérifiée, elle se tait', () => {
    expect(aRevoir(avec(dessinee))).toBe(0);
    const plusHaut = { ...avec(dessinee), grid: { ...P.grid, eaveHeight: P.grid.eaveHeight + 500 } };
    expect(aRevoir(plusHaut)).toBe(1);
    const l = dossier(plusHaut);
    expect(suivre(l, new Map([[dessinee.planche, dessinee]]))).toMatchObject({ planches: [{ sheet: { id: 'ajoutee-1' }, nombre: 1 }], orphelines: [] });

    const vue = valider(dessinee, l.at(-1) as Sheet);
    expect(vue.ajouts).toEqual(dessinee.ajouts);
    expect(aRevoir({ ...plusHaut, retouches: [vue] })).toBe(0);
  });

  it('un cartouche corrigé, un prix, une autre retouche de planche ne sont pas le modèle', () => {
    const autre = { ...avec({ planche: 'plan', ajouts: [trait], masques: [] }, dessinee), meta: { ...P.meta, client: 'Un autre' } };
    expect(aRevoir(autre)).toBe(0);
  });

  it('tout le bâtiment mené plus loin d’un bloc, ses planches n’ont pas changé : elle non plus', () => {
    const p = { ...avec(dessinee), ...deplacer(P, M, piecesDe(M), translation(v3(3000, 2000, 0))) };
    expect(p.retouches3d).not.toEqual(P.retouches3d);
    expect(aRevoir(p)).toBe(0);
  });

  it('blanche, ou sans rapport avec lui, elle n’a rien à vérifier', () => {
    const { modele: _, ...sans } = dessinee.feuille as NonNullable<RetouchesDePlanche['feuille']>;
    const large = { ...P, grid: { ...P.grid, span: P.grid.span + 1000 } };
    expect(aRevoir({ ...large, retouches: [{ ...dessinee, ajouts: [] }] })).toBe(0);
    expect(aRevoir({ ...large, retouches: [{ ...dessinee, feuille: sans }] })).toBe(0);
  });
});

describe('dans le fichier', () => {
  it('se relit à l’identique', () => {
    const p = avec({ ...blanche, titre: 'Notice de levage', ajouts: [trait] }, nouvellePlanche([blanche], { format: 'A1', echelle: 0, postes: [] }));
    expect(deserializeProject(serializeProject(p)).project.retouches).toEqual(p.retouches);
  });
});
