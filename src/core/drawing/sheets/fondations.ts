import type { StructuralModel } from '../../build/types';
import { piedsDuBatiment, scellements, surLeSol, type Pied, type Scellement } from '../../bom/scellements';
import type { ChecksReport } from '../../checks/types';
import { decimal } from '../../math/nombre';
import { buildingLength, frameStations } from '../../model/grid';
import type { ProjectParams } from '../../model/project';
import { chaineDeCotes } from '../dimension';
import { dessinerCadre, fenetreDe, meilleurFormat, type CartoucheData, type SheetFormat } from '../layout';
import { largeurTexte } from '../metriques';
import { ECHELLES } from '../scale';
import { bulleDeFile } from '../reperage';
import { DrawScene, pt, type Bbox, type Pt } from '../scene';
import type { Sheet } from '../sheet';
import { sheetsDescenteDeCharges } from './fondationsCharges';
import { designationDesPieds, sheetsScellement } from './fondationsScellement';

/**
 * DOSSIER DE FONDATIONS : implantation des tiges, scellement, descente de charges.
 *
 * ⚠ C'est le premier document du chantier. Avant qu'une seule pièce d'acier
 * n'arrive, quelqu'un coule des massifs et y scelle des tiges ; il lui faut
 * savoir OÙ elles vont, COMMENT chacune se scelle, et ce que chaque pied REND à
 * son massif. Trois questions, trois planches : réunies sur une seule, le plan
 * s'écrasait au 1:200 et le tableau perdait ses dernières lignes.
 */
export function sheetsFondations(model: StructuralModel, p: ProjectParams, rapport: ChecksReport, opts: FondationsOptions): Sheet[] {
  const types = scellements(model, p);
  if (types.length === 0) return [];
  return [sheetImplantation(model, p, types, opts), ...sheetsScellement(types, p, opts), ...sheetsDescenteDeCharges(model, p, rapport, opts)];
}

export interface FondationsOptions {
  readonly page: number;
  readonly total: number;
  readonly meta: CartoucheData['meta'];
}

/** Lignes de cote depuis le nu des platines (mm papier). */
const LIGNE = { montants: 5, files: 12, total: 19, bulles: 28 } as const;
const RAYON_BULLE = 4;
/** Bande des notes, sous le plan (mm papier). */
const NOTES = 25;

/**
 * Vue en plan des pieds, cotée depuis les axes.
 *
 * ⚠ Les cotes partent des AXES, comme sur un plan de génie civil, et non d'un
 * coin du bâtiment : le maçon tire ses cordeaux sur les files, puis pique les
 * tiges par rapport à eux. Platines et tiges sont lues dans le MODÈLE, là où
 * l'atelier perce ; les redessiner d'après une règle propre à la planche a déjà
 * fait sceller des tiges à côté des trous.
 */
function sheetImplantation(model: StructuralModel, p: ProjectParams, types: readonly Scellement[], opts: FondationsOptions): Sheet {
  const pieds = piedsDuBatiment(model, p);
  const L = buildingLength(p.grid);
  const l = p.grid.span;
  const files = frameStations(p.grid);
  const contours = pieds.map((q) => contourAuSol(q));
  const points = contours.flat();
  // De combien les platines sortent du rectangle des axes, de chaque côté.
  const debord = {
    ouest: Math.max(0, ...points.map((q) => -q.x)),
    est: Math.max(0, ...points.map((q) => q.x - L)),
    sud: Math.max(0, ...points.map((q) => -q.y)),
    nord: Math.max(0, ...points.map((q) => q.y - l)),
  };
  const marge = { ouest: LIGNE.bulles + RAYON_BULLE + 1, est: LIGNE.files + 5, sud: LIGNE.bulles + RAYON_BULLE + 1, nord: LIGNE.montants + 5 };
  const taille = (e: number): { largeur: number; hauteur: number } => ({
    largeur: (L + debord.ouest + debord.est) / e + marge.ouest + marge.est,
    hauteur: (l + debord.sud + debord.nord) / e + marge.sud + marge.nord,
  });
  const place = (f: SheetFormat): { largeur: number; hauteur: number } => {
    const { min, max } = fenetreDe(f);
    return { largeur: max.x - min.x, hauteur: max.y - min.y - NOTES };
  };
  const echelleSur = (f: SheetFormat): number => {
    const { largeur, hauteur } = place(f);
    return ECHELLES.find((e) => taille(e).largeur <= largeur && taille(e).hauteur <= hauteur) ?? (ECHELLES.at(-1) as number);
  };
  const format = meilleurFormat(echelleSur);
  const echelle = echelleSur(format);
  const { min, max } = fenetreDe(format);
  const s = new DrawScene();

  // Le dessin et ses cotes, centrés au-dessus des notes.
  const x0 = min.x + (place(format).largeur - taille(echelle).largeur) / 2 + marge.ouest + debord.ouest / echelle;
  const y0 = min.y + NOTES + (place(format).hauteur - taille(echelle).hauteur) / 2 + marge.sud + debord.sud / echelle;
  const P = (x: number, y: number): Pt => pt(x0 + x / echelle, y0 + y / echelle);
  const bord = {
    ouest: x0 - debord.ouest / echelle,
    est: P(L, 0).x + debord.est / echelle,
    sud: y0 - debord.sud / echelle,
    nord: P(0, l).y + debord.nord / echelle,
  };

  /* --- Axes et bulles --- */
  const yBulle = bord.sud - LIGNE.bulles;
  const xBulle = bord.ouest - LIGNE.bulles;
  for (const [i, x] of files.entries()) {
    s.ligne(pt(P(x, 0).x, yBulle + RAYON_BULLE), pt(P(x, 0).x, bord.nord + 3), 'axe');
    bulleDeFile(s, pt(P(x, 0).x, yBulle), `${i + 1}`);
  }
  for (const [lettre, y] of [['A', 0], ['B', l]] as const) {
    s.ligne(pt(xBulle + RAYON_BULLE, P(0, y).y), pt(bord.est + 3, P(0, y).y), 'axe');
    bulleDeFile(s, pt(xBulle, P(0, y).y), lettre);
  }

  /* --- Platines et tiges --- */
  for (const [i, { platine }] of pieds.entries()) {
    s.polyligne((contours[i] as Pt[]).map((q) => P(q.x, q.y)), true, 'contour-fin');
    for (const { at, d } of platine.holes) {
      const q = surLeSol(platine, at.y, at.z);
      s.cercle(P(q.x, q.y), Math.max(0.5, d / 2 / echelle), 'contour');
    }
  }

  /* --- Cotes --- */
  const chaine = (points: Pt[], v: readonly number[], hauteurTexte: number, pointe = 3.2): void =>
    chaineDeCotes(s, points, 0, v.slice(1).map((x, i) => x - (v[i] as number)), { hauteurTexte, pointe, attaches: false, total: false });
  const enX = (xs: readonly number[], y: number, h: number, pointe?: number): void => chaine(xs.map((x) => pt(P(x, 0).x, y)), xs, h, pointe);
  const enY = (ys: readonly number[], x: number, h: number, pointe?: number): void => chaine(ys.map((y) => pt(x, P(0, y).y)), ys, h, pointe);
  enX(files, bord.sud - LIGNE.files, 2.2);
  if (files.length > 2) enX([0, L], bord.sud - LIGNE.total, 2.2);
  enY([0, l], bord.ouest - LIGNE.total, 2.2);
  for (const est of [false, true]) {
    const x = est ? L : 0;
    const potelets = pieds.filter((q) => q.porteur.role === 'potelet' && Math.abs(q.platine.origin.x - x) < 1000);
    if (potelets.length === 0) continue;
    const xc = est ? bord.est + LIGNE.files : bord.ouest - LIGNE.files;
    for (const { platine } of potelets) s.ligne(pt(P(x, 0).x, P(0, platine.origin.y).y), pt(xc + (est ? 1.5 : -1.5), P(0, platine.origin.y).y), 'axe');
    enY(croissants([0, ...potelets.map((q) => q.platine.origin.y), l]), xc, 2.2);
  }
  // Montants d'ouverture : chacun depuis les pieds qui l'encadrent sur SA façade.
  for (const f of FACES) {
    const surX = f.axe === 'x';
    const montants = pieds.filter((q) => q.porteur.role === 'chevetre' && f.dehors(q.platine.origin, L, l));
    if (montants.length === 0) continue;
    const le = (q: Pied): number => (surX ? q.platine.origin.x : q.platine.origin.y);
    const reperes = surX ? files : croissants([0, ...pieds.filter((q) => q.porteur.role === 'potelet').map(le), l]);
    const ligne = { ouest: bord.ouest - LIGNE.montants, est: bord.est + LIGNE.montants, sud: bord.sud - LIGNE.montants, nord: bord.nord + LIGNE.montants }[f.id];
    for (const [i, a] of reperes.entries()) {
      const b = reperes[i + 1];
      const dedans = montants.map(le).filter((v) => b !== undefined && v > a && v < b);
      if (b === undefined || dedans.length === 0) continue;
      for (const q of montants) {
        const c = P(q.platine.origin.x, q.platine.origin.y);
        s.ligne(c, surX ? pt(c.x, ligne + Math.sign(ligne - c.y) * 1.5) : pt(ligne + Math.sign(ligne - c.x) * 1.5, c.y), 'axe');
      }
      (surX ? enX : enY)([a, ...croissants(dedans), b], ligne, 1.9, 2);
    }
  }

  poserReperes(s, pieds, contours, P, { L, l, files });
  notes(s, model, p, types, { min, max: pt(max.x, min.y + NOTES - 4) });

  const titre = 'Implantation des tiges d’ancrage';
  dessinerCadre(s, format, { meta: opts.meta, titre, echelle, page: opts.page, total: opts.total });
  return { id: 'fondations', kind: 'fondations', titre, format, echelle, scene: s };
}

/** Les quatre façades : la direction qu'elles suivent, et ce qui se trouve devant leur axe. */
const FACES: readonly { readonly id: 'ouest' | 'est' | 'sud' | 'nord'; readonly axe: 'x' | 'y'; dehors(q: { x: number; y: number }, L: number, l: number): boolean }[] = [
  { id: 'sud', axe: 'x', dehors: (q) => q.y < 0 },
  { id: 'nord', axe: 'x', dehors: (q, _L, l) => q.y > l },
  { id: 'ouest', axe: 'y', dehors: (q) => q.x < 0 },
  { id: 'est', axe: 'y', dehors: (q, L) => q.x > L },
];

const croissants = (v: readonly number[]): number[] => [...new Set(v)].sort((a, b) => a - b);

const contourAuSol = ({ platine }: Pied): Pt[] => platine.outline.map((c) => surLeSol(platine, c.y, c.z));

/* ------------------------------------------------------------------ */

/**
 * Repère du pied et marque de sa platine, à côté d'elle, vers l'intérieur du
 * bâtiment : l'extérieur appartient aux cotes. Une place déjà prise fait passer
 * de l'autre côté de la platine.
 */
function poserReperes(
  s: DrawScene,
  pieds: readonly Pied[],
  contours: readonly (readonly Pt[])[],
  P: (x: number, y: number) => Pt,
  g: { readonly L: number; readonly l: number; readonly files: readonly number[] },
): void {
  const boite = (l: readonly Pt[], jeu = 0): Bbox => ({
    min: pt(Math.min(...l.map((q) => q.x)) - jeu, Math.min(...l.map((q) => q.y)) - jeu),
    max: pt(Math.max(...l.map((q) => q.x)) + jeu, Math.max(...l.map((q) => q.y)) + jeu),
  });
  const occupe: Bbox[] = [
    ...contours.map((c) => boite(c.map((q) => P(q.x, q.y)), 0.4)),
    ...g.files.map((x) => boite([P(x, 0), P(x, g.l)], 0.2)),
    ...[0, g.l].map((y) => boite([P(0, y), P(g.L, y)], 0.2)),
  ];
  const libre = (b: Bbox): boolean => occupe.every((o) => b.max.x <= o.min.x || b.min.x >= o.max.x || b.max.y <= o.min.y || b.min.y >= o.max.y);

  for (const [i, { repere, platine, porteur }] of pieds.entries()) {
    const { x, y } = platine.origin;
    // Sur un pignon la platine se repère à sa hauteur ; sur un long pan, un cran au-dessus de l'axe.
    const pignon = porteur.role !== 'poteau' && y > 0 && y < g.l;
    const axe = P(Math.min(Math.max(x, 0), g.L), Math.min(Math.max(y, 0), g.l));
    const b = boite([...(contours[i] as Pt[]).map((q) => P(q.x, q.y)), axe]);
    const l = Math.max(largeurTexte(repere, 2.6, true), largeurTexte(platine.mark, 2));
    const h = 5.6;
    const [vx, vy] = [x < g.L / 2 ? 1 : -1, y < g.l / 2 ? 1 : -1];
    const enX = (cote: number): number => (cote > 0 ? b.max.x + 1.2 : b.min.x - 1.2 - l);
    const enY = (cote: number): number => (cote > 0 ? axe.y + 1.2 : axe.y - 1.2 - h);
    const centre = axe.y - h / 2;
    const candidats: [number, number][] = pignon
      ? [[enX(vx), centre], [enX(vx), centre + 4], [enX(vx), centre - 4], [enX(vx), centre + 8], [enX(vx), centre - 8]]
      : [[enX(vx), enY(vy)], [enX(-vx), enY(vy)], [enX(vx), enY(vy) + vy * 6.5], [enX(-vx), enY(vy) + vy * 6.5], [enX(vx), enY(-vy)]];
    const en = ([gauche, bas]: [number, number]): Bbox => ({ min: pt(gauche, bas), max: pt(gauche + l, bas + h) });
    const choix = en(candidats.find((c) => libre(en(c))) ?? (candidats[0] as [number, number]));
    occupe.push(choix);
    s.texte(pt(choix.min.x, choix.min.y + 2.9), repere, { hauteur: 2.6, gras: true, layer: 'reperage' });
    s.texte(choix.min, platine.mark, { hauteur: 2, layer: 'reperage' });
  }
}

/* ------------------------------------------------------------------ */

/** Ce que le plan ne dit pas en traits : référence des niveaux, équerrage, platines, gabarit. */
function notes(s: DrawScene, model: StructuralModel, p: ProjectParams, types: readonly Scellement[], zone: Bbox): void {
  const n = p.grid.nBays + 1;
  const diagonale = Math.hypot(buildingLength(p.grid), p.grid.span);
  const jeux = model.plates.filter((pl) => pl.kind === 'platine-pied').flatMap((pl) => pl.holes.map((h) => (h.d - p.connections.columnBase.anchorDiameter) / 2));
  const platines = [...new Set(types.map((t) => t.mark))].map((mark) => {
    const memes = types.filter((t) => t.mark === mark);
    const t = memes[0] as Scellement;
    return `${mark} : ${designationDesPieds(t, memes.reduce((n, x) => n + x.pieds.length, 0))}, ${t.tiges.length} M${t.tige.d}`;
  });
  const lignes = [
    'Cotes en mm, prises aux axes des files et des façades. Niveau 0,000 : dessus des platines de poteaux.',
    `Équerrage : les deux diagonales A1–B${n} et B1–A${n} mesurent ${milliers(diagonale)} mm.`,
    `Platines  —  ${platines.join('  ·  ')}. Position des tiges et niveaux sur la planche de scellement.`,
    `Sceller au gabarit : une tige n’a que ${decimal(Math.min(...jeux), 0)} mm de jeu dans le trou de sa platine, qui est percée avant que le béton ne soit coulé.`,
  ];
  s.ligne(pt(zone.min.x, zone.max.y), zone.max, 'contour-fin');
  for (const [i, t] of lignes.entries()) s.texte(pt(zone.min.x, zone.max.y - 5 - i * 4.4), t, { hauteur: 2.3, gras: i === 1 });
}

/** « 36 056 » : une longueur de chantier se lit par tranches de trois chiffres. */
const milliers = (mm: number): string => String(Math.round(mm)).replace(/\B(?=(\d{3})+$)/g, ' ');
