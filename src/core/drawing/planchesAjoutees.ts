import type { StructuralModel } from '../build/types';
import type { ProjectMeta } from '../model/project';
import { dessinerCadre, type SheetFormat } from './layout';
import type { Poste } from './postes';
import type { RetouchesDePlanche } from './retouches';
import { SANS_ECHELLE } from './scale';
import { DrawScene } from './scene';
import type { Sheet } from './sheet';

/**
 * PLANCHES AJOUTÉES À LA MAIN — une feuille blanche, son cadre et son cartouche, que le
 * dessinateur remplit : un détail que le modèle ne dessine pas, une notice, un croquis de pose.
 *
 * ⚠ Elles ferment le dossier : glissées au milieu, elles auraient renuméroté des planches déjà
 * parties à l'atelier.
 *
 * ⚠⚠ Le reste du dossier est tiré du modèle, et le suit. Pas elles : ce que l'on y a tracé ou
 * collé reste quand le bâtiment change, et peut devenir faux. Chacune retient donc le modèle
 * qu'elle montrait, et se dit « à revoir » dès que ce n'est plus lui.
 */
export interface FeuilleAjoutee {
  readonly format: SheetFormat;
  /** Dénominateur de l'échelle du cartouche ; 0 : sans échelle. */
  readonly echelle: number;
  /** Ceux qui la reçoivent, avec leurs autres planches. */
  readonly postes: readonly Poste[];
  /** Empreinte du modèle qu'elle montre ; vide tant qu'elle est blanche. Absente : ce que l'on y écrit ne dépend pas de lui. */
  readonly modele?: string;
}

const NOM = 'ajoutee-';

/** Une planche blanche de plus. Son nom ne sert à aucune autre. */
export function nouvellePlanche(retouches: readonly RetouchesDePlanche[], feuille: Omit<FeuilleAjoutee, 'modele'>): RetouchesDePlanche {
  const rangs = retouches.flatMap(({ planche }) => (planche.startsWith(NOM) ? [Number(planche.slice(NOM.length)) || 0] : []));
  const n = Math.max(0, ...rangs) + 1;
  return { planche: `${NOM}${n}`, titre: `Planche ajoutée ${n}`, feuille: { ...feuille, modele: '' }, ajouts: [], masques: [] };
}

export function planchesAjoutees(retouches: readonly RetouchesDePlanche[], model: StructuralModel, meta: ProjectMeta): Sheet[] {
  return retouches.flatMap(({ planche: id, titre = id, feuille }): Sheet[] => {
    if (!feuille) return [];
    const { format, postes } = feuille;
    const echelle = feuille.echelle === 0 ? SANS_ECHELLE : { echelle: feuille.echelle };
    const scene = new DrawScene();
    dessinerCadre(scene, format, { meta, titre, ...echelle, page: 0, total: 0 });
    return [{ id, kind: 'ajoutee', titre, format, ...echelle, scene, postes, modele: empreinteDuModele(model) }];
  });
}

const connues = new WeakMap<StructuralModel, string>();
/**
 * Ce que l'on a pu dessiner du modèle : ses pièces, leur place, leur repère. ⚠ Au centième de
 * millimètre : une barre menée puis ramenée ne retombe pas toujours sur le même dernier chiffre.
 */
export function empreinteDuModele(m: StructuralModel): string {
  let e = connues.get(m);
  if (e === undefined) {
    const ecrit = JSON.stringify([m.members, m.haunches, m.plates, m.welds], (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 100) / 100 + 0 : v));
    // FNV-1a sur 32 bits : deux modèles se confondent une fois sur quatre milliards.
    let h = 0x811c9dc5;
    for (let i = 0; i < ecrit.length; i++) h = Math.imul(h ^ ecrit.charCodeAt(i), 0x01000193);
    connues.set(m, (e = (h >>> 0).toString(16).padStart(8, '0')));
  }
  return e;
}

/** Une planche ajoutée où l'on a dessiné, et que le modèle a laissée derrière lui. */
export const depassee = (sheet: Sheet, r: RetouchesDePlanche): boolean =>
  r.ajouts.length > 0 && r.feuille?.modele !== undefined && sheet.modele !== undefined && r.feuille.modele !== sheet.modele;

/** Cette planche ajoutée montre le modèle d'aujourd'hui : elle vient d'être vérifiée, ou commencée. */
export const aJour = (sheet: Sheet, r: RetouchesDePlanche): RetouchesDePlanche =>
  r.feuille?.modele === undefined || sheet.modele === undefined ? r : { ...r, feuille: { ...r.feuille, modele: sheet.modele } };
