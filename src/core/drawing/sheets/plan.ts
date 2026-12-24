import type { StructuralModel } from '../../build/types';
import type { Member } from '../../geometry/member';
import { decimal } from '../../math/nombre';
import { buildingLength, frameStations } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { cadrerSurFeuille, type Marges } from '../cadrage';
import { traitDeCoupe } from '../coupeRepere';
import { chaineDeCotes, coteLineaire, coteRepetee } from '../dimension';
import { dessinerCadre } from '../layout';
import { bulleDeFile } from '../reperage';
import { DrawScene, pt } from '../scene';
import type { Sheet } from '../sheet';
import { coinsDeSection, embrasser, emprise, silhouette, tracer } from '../silhouette';
import { appliquer, VUE_PLAN } from '../view';
import { sectionCoupee, type EnsembleOptions } from './ensemble';
import { axesDansLaVue } from './habillage';

/**
 * VUE EN PLAN — la première planche du dossier, celle qui situe toutes les autres.
 *
 * ⚠ Au 1:200 sur un A3, une halle de 30 m tenait dans un tiers de la feuille. Les
 * potelets de pignon n'y étaient pas, faute de projection horizontale, et le trait
 * de coupe passait sous la bulle de sa file.
 */

/** Une coupe du dossier, telle qu'elle doit se repérer sur la vue en plan. */
export interface CoupeRepere {
  readonly lettre: string;
  /** Abscisse longitudinale du plan de coupe (mm). */
  readonly x: number;
}

/** Du bord du dessin, vers l'extérieur (mm papier). */
const COUPE = 9;
const COTES = { files: 18, potelets: 9, portee: 17 } as const;
const BULLES = { files: 27, longPans: 20 } as const;
const RAYON = 4;
const MARGES: Marges = { gauche: BULLES.longPans + RAYON + 1, droite: COTES.portee + 4, haut: COUPE + 4, bas: BULLES.files + RAYON + 1 };

/** Toiture, lisses et contreventements ont leurs propres plans. */
const AILLEURS: ReadonlySet<Member['role']> = new Set(['lisse', 'lierne', 'contreventement']);
const PORTEURS: ReadonlySet<Member['role']> = new Set(['poteau', 'potelet', 'chevetre']);

export function sheetPlan(
  model: StructuralModel,
  p: ProjectParams,
  coupes: readonly CoupeRepere[],
  opts: EnsembleOptions,
): Sheet {
  const g = p.grid;
  const L = buildingLength(g);
  const estDebout = (m: Member): boolean => Math.hypot(m.end.x - m.start.x, m.end.y - m.start.y) < 1;
  const porteurs = model.members.filter((m) => PORTEURS.has(m.role) && estDebout(m));
  const couches = model.members.filter((m) => !AILLEURS.has(m.role) && !estDebout(m));

  const objet = embrasser(emprise(couches, VUE_PLAN), [...porteurs.flatMap((m) => coinsDeSection(m, VUE_PLAN)), ...axesDansLaVue(g, VUE_PLAN)]);
  const { format, echelle, t, dessin, fenetre } = cadrerSurFeuille(objet, MARGES, opts.format);
  const s = new DrawScene();
  dessinerCadre(s, format, { meta: opts.meta, titre: 'Vue en plan', echelle, page: opts.page, total: opts.total });

  // Pannes et traverses au trait fin, porteurs en section : ce sont eux qui
  // situent la trame, ils doivent ressortir.
  for (const m of couches) tracer(s, t, silhouette(m, VUE_PLAN), 'contour-fin');
  for (const m of porteurs) sectionCoupee(s, t, m, VUE_PLAN);

  /* --- Files : chiffres en travers, lettres en long --- */
  const X = (x: number): number => appliquer(t, pt(x, 0)).x;
  const Y = (y: number): number => appliquer(t, pt(0, y)).y;
  const yBulle = dessin.min.y - BULLES.files;
  const xBulle = dessin.min.x - BULLES.longPans;
  for (const [i, x] of frameStations(g).entries()) {
    s.ligne(pt(X(x), yBulle + RAYON), pt(X(x), dessin.max.y + 4), 'axe');
    bulleDeFile(s, pt(X(x), yBulle), `${i + 1}`);
  }
  for (const [lettre, y] of [['A', 0], ['B', g.span]] as const) {
    s.ligne(pt(xBulle + RAYON, Y(y)), pt(dessin.max.x + COTES.portee + 2, Y(y)), 'axe');
    bulleDeFile(s, pt(xBulle, Y(y)), lettre);
  }

  /* --- Cotes : entraxes des files, potelets, portée --- */
  const yCote = dessin.min.y - COTES.files;
  coteRepetee(s, pt(X(0), yCote), pt(X(L), yCote), 0, g.nBays, g.baySpacing, { attaches: false });
  const potelets = porteurs.filter((m) => m.role === 'potelet' && m.start.x > L / 2).map((m) => m.start.y);
  const ys = [...new Set([0, ...potelets.map(Math.round), g.span])].sort((a, b) => a - b);
  if (ys.length > 2) {
    const x = dessin.max.x + COTES.potelets;
    for (const y of ys.slice(1, -1)) s.ligne(pt(X(L), Y(y)), pt(x + 1.5, Y(y)), 'axe');
    chaineDeCotes(s, ys.map((y) => pt(x, Y(y))), 0, ys.slice(1).map((y, i) => y - (ys[i] as number)), { attaches: false, total: false });
  }
  const xPortee = dessin.max.x + COTES.portee;
  coteLineaire(s, pt(xPortee, Y(0)), pt(xPortee, Y(g.span)), 0, g.span, { attaches: false });

  /*
   * ⚠ TRAITS DE COUPE. Sans eux, une planche intitulée « Coupe — file 3 » oblige
   * à compter les files sur ce dessin pour savoir ce qu'on regarde. Le trait et
   * le titre portent la même lettre : le lien se lit sans réfléchir.
   *
   * Le sens du regard est celui du repère transversal employé par les coupes —
   * on regarde vers les x DÉCROISSANTS — et il doit rester cohérent avec lui,
   * sans quoi un bâtiment dissymétrique serait dessiné en miroir.
   */
  for (const c of coupes) traitDeCoupe(s, pt(X(c.x), dessin.min.y - COUPE), pt(X(c.x), dessin.max.y + COUPE), c.lettre, { x: -1, y: 0 });

  s.texte(pt(fenetre.min.x, fenetre.max.y - 5), `Emprise ${decimal(L / 1000, 2)} × ${decimal(g.span / 1000, 2)} m`, { hauteur: 2.5 });
  return { id: 'plan', kind: 'ensemble', titre: 'Vue en plan', format, echelle, scene: s };
}
