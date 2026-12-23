import type { DrawEntity, Pt } from '../core/drawing/scene';
import { enMm } from '../core/math/nombre';
import { HORIZONTALE, LIBELLE_NATURE_2D, VERTICALE, type PointVise } from '../core/drawing/viseur2d';
import type { Cadre, Fenetre } from './cadre';
import { aUnDedans, figurer, tracer } from './calque';
import { etiqueter, marquerFenetre, marquerNature, marquerPoignee, passer, TEINTE, type Px } from './marques';
import type { RegardSurLaFeuille } from './regard';

/**
 * DESSIN PAR-DESSUS LA FEUILLE, pendant que l'on dessine.
 *
 * Il ne décide de rien : l'atelier lui dit ce qui est pris, visé, prévu, et il le trace
 * dans l'ordre où cela doit se lire — le fantôme dessous, le point visé dessus.
 */
export interface Fantome {
  readonly traces: readonly DrawEntity[];
  /** À la place de ce qui serait trop long à mener à la main. */
  readonly boites: readonly (readonly Pt[])[];
}

export interface PoigneeVue {
  readonly p: Pt;
  /** Au milieu d'un côté : elle le tire tout entier. */
  readonly cote?: true;
  /** Sur un contour : le plus long des côtés qui y touchent (mm papier). */
  readonly trait?: number;
}

/** En deçà, deux poignées n'en font qu'une pour la main (px). */
const SERREES = 10;

/** ⚠ Un arrondi est fait de dizaines de petits côtés : leurs poignées ne paraissent qu'assez près pour les séparer. `k` : un pixel, en mm de papier. */
export const separable = ({ trait, cote }: PoigneeVue, k: number): boolean => trait === undefined || trait >= SERREES * k * (cote ? 2 : 1);

export interface EtatDuDessin {
  readonly aRevoir: readonly DrawEntity[];
  readonly choisis: readonly DrawEntity[];
  readonly survoles: readonly DrawEntity[];
  readonly fantome: Fantome;
  /** Ce qui s'en irait : la feuille l'efface déjà à demi. */
  readonly retires: readonly DrawEntity[];
  readonly aides: readonly (readonly [Pt, Pt])[];
  readonly poignees: readonly PoigneeVue[];
  readonly poigneeSurvolee: PoigneeVue | null;
  /** Celles que l'on tire : elles restent à leur place, en rouge. */
  readonly poigneesPrises: readonly PoigneeVue[];
  readonly fenetre: Fenetre | null;
  /** Point visé, et là où est la main. Un objet que l'on désigne n'a pas de point à marquer. */
  readonly visee: { readonly v: PointVise; readonly souris: Px; readonly marque: boolean } | null;
  /** Ce qui se tape en ce moment : il l'emporte sur la mesure. */
  readonly frappe: string;
  /** Ce que la commande dit d'elle-même. */
  readonly texte: string | null;
  /** D'où partent les distances. */
  readonly base: Pt | null;
  readonly echelle: number;
}

export const RIEN: EtatDuDessin = {
  aRevoir: [],
  choisis: [],
  survoles: [],
  fantome: { traces: [], boites: [] },
  retires: [],
  aides: [],
  poignees: [],
  poigneeSurvolee: null,
  poigneesPrises: [],
  fenetre: null,
  visee: null,
  frappe: '',
  texte: null,
  base: null,
  echelle: 1,
};

export function dessiner(ctx: CanvasRenderingContext2D, regard: RegardSurLaFeuille, d: EtatDuDessin, papier: string): void {
  const { l, h } = regard.taille;
  const cadre: Cadre = { x0: 0, y0: 0, x1: l, y1: h };
  // Un texte et un aplat se teintent ; un trait se repasse.
  const marquer = (t: readonly DrawEntity[], couleur: string, largeur: number): void => {
    tracer(ctx, t.filter(aUnDedans), regard, { couleur, largeur: 1, fond: 0.2, lisere: false });
    tracer(ctx, t.filter((e) => !aUnDedans(e)), regard, { couleur, largeur });
  };
  marquer(d.aRevoir, TEINTE.aRevoir, 1.75);
  marquer(d.choisis, TEINTE.choix, 2);
  marquer(d.survoles, TEINTE.survol, 2);
  if (d.retires.length > 0) {
    ctx.save();
    ctx.globalAlpha = 0.78;
    tracer(ctx, d.retires, regard, { couleur: papier, largeur: 4, lisere: false });
    tracer(ctx, d.retires.filter(aUnDedans), regard, { couleur: papier, largeur: 1, fond: 1, lisere: false });
    ctx.restore();
  }
  suivre(ctx, regard, d);
  const droites = (s: Iterable<readonly Pt[]>, fermees: boolean): void => {
    ctx.beginPath();
    for (const pts of s) {
      pts.forEach((p, k) => {
        const q = regard.aLEcran(p);
        if (k === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      });
      if (fermees) ctx.closePath();
    }
  };
  if (d.aides.length > 0) {
    droites(d.aides, false);
    passer(ctx, { couleur: TEINTE.fantome, largeur: 1.25, tirets: [6, 4] });
  }
  figurer(ctx, d.fantome.traces, regard, { couleur: TEINTE.fantome, largeur: 1.75 });
  if (d.fantome.boites.length > 0) {
    droites(d.fantome.boites, true);
    passer(ctx, { couleur: TEINTE.fantome, largeur: 1.75, tirets: [6, 4] });
  }

  const poser = (q: PoigneeVue, etat: 'repos' | 'survolee' | 'prise'): void => marquerPoignee(ctx, regard.aLEcran(q.p), q.cote ? 'bord' : 'bout', etat);
  for (const q of d.poignees) if (q !== d.poigneeSurvolee && separable(q, regard.k)) poser(q, 'repos');
  for (const q of d.poigneesPrises) poser(q, 'prise');
  if (d.poigneeSurvolee) poser(d.poigneeSurvolee, 'survolee');
  if (d.fenetre) marquerFenetre(ctx, d.fenetre);
  if (d.visee) {
    if (d.visee.marque) marquerNature(ctx, regard.aLEcran(d.visee.v.p), d.visee.v.nature);
    etiqueter(ctx, d.visee.souris, lignes(d), cadre);
  }
}

/** Du point de départ au pointeur : la direction que l'on suit, prolongée, puis ce que l'on a parcouru. */
function suivre(ctx: CanvasRenderingContext2D, regard: RegardSurLaFeuille, { base, visee }: EtatDuDessin): void {
  if (!base || !visee) return;
  const { p, suivi } = visee.v;
  const [o, q] = [regard.aLEcran(base), regard.aLEcran(p)];
  const couleur = suivi === HORIZONTALE ? TEINTE.axe.x : suivi === VERTICALE ? TEINTE.axe.y : suivi ? TEINTE.fantome : TEINTE.libre;
  const loin = Math.hypot(q.x - o.x, q.y - o.y);
  if (loin < 0.5) return;
  if (suivi) {
    // On voit où elle mène, au-delà du point.
    const t = (regard.taille.l + regard.taille.h) / loin;
    ctx.beginPath();
    ctx.moveTo(o.x, o.y);
    ctx.lineTo(q.x + (q.x - o.x) * t, q.y + (q.y - o.y) * t);
    passer(ctx, { couleur, largeur: 1, tirets: [2, 5], lisere: false });
  }
  ctx.beginPath();
  ctx.moveTo(o.x, o.y);
  ctx.lineTo(q.x, q.y);
  passer(ctx, { couleur, largeur: 1.5, tirets: suivi ? [] : [6, 4] });
}

/** Ce qui se lit près du pointeur : la valeur que l'on tape, ou la mesure ; puis ce à quoi l'on est accroché. */
function lignes({ visee, frappe, texte, base, echelle }: EtatDuDessin): string[] {
  if (!visee) return [];
  const { p, nature, suivi } = visee.v;
  const l = base ? Math.hypot(p.x - base.x, p.y - base.y) * echelle : 0;
  const mesure = frappe !== '' ? `${frappe}▏` : (texte ?? (l > 0 ? `${enMm(l)} mm${suivi ? `, ${suivi.nom}` : ''}` : ''));
  return [mesure, visee.marque ? LIBELLE_NATURE_2D[nature] : ''].filter((x) => x !== '');
}
