import { diametreNominal, type BoltPlacement } from '../../core/build/bolts';
import type { Apercu } from '../../core/edition3d/apercu';
import type { Mouvement } from '../../core/edition3d/mouvement';
import { AXES_DU_BATIMENT, LIBELLE_NATURE, type Visee } from '../../core/edition3d/visee';
import { enMm } from '../../core/math/nombre';
import { add, distance, scale, sub, type Vec3 } from '../../core/math/vec3';
import type { Cadre, Fenetre } from '../../render2d/cadre';
import { etiqueter, lettre, marquerFenetre, marquerNature, marquerPoignee, TEINTE, type Px, type SorteDePoignee } from '../../render2d/marques';
import type { Projeter, Traceur } from '../calque';
import type { Champ } from '../champ';
import type { PieceVue } from '../pieces';
import { enVecteur } from './accrochage';
import { barreFuture, cercle, contour, piecesMenees } from './fantome';
import { tracerSegments, traceur, type Segment, type Tracer } from './traits';

/**
 * DESSIN PAR-DESSUS LA VUE, pendant que l'on modifie le modèle.
 *
 * Il ne décide de rien : l'atelier lui dit ce qui est pris, visé, prévu, et il le
 * trace dans l'ordre où cela doit se lire — le fantôme dessous, le point visé dessus.
 */

export interface PoigneeVue {
  readonly p: Vec3;
  readonly sorte: SorteDePoignee;
}

export interface EtatDuDessin {
  readonly selection: readonly string[];
  /** Boulons choisis et survolés : la carte les pose par milliers, elle n'en entoure pas un. */
  readonly boulons: { readonly choisis: readonly BoltPlacement[]; readonly survoles: readonly BoltPlacement[] };
  readonly poignees: readonly PoigneeVue[];
  readonly poigneeSurvolee: PoigneeVue | null;
  /** Celle que l'on tire : elle reste à sa place, en rouge. */
  readonly poigneesPrises: readonly PoigneeVue[];
  readonly fenetre: Fenetre | null;
  /** Point visé, et là où est la main. */
  readonly visee: { readonly v: Visee; readonly souris: Px; readonly nomSous: string | null } | null;
  /** Ce qui se tape en ce moment : il l'emporte sur la mesure. */
  readonly frappe: string;
  /** D'où partent les distances. */
  readonly base: Vec3 | null;
  readonly apercu: Apercu | null;
}

export const RIEN: EtatDuDessin = {
  selection: [],
  boulons: { choisis: [], survoles: [] },
  poignees: [],
  poigneeSurvolee: null,
  poigneesPrises: [],
  fenetre: null,
  visee: null,
  frappe: '',
  base: null,
  apercu: null,
};

/** Longueur des trois axes posés au point de départ (px). */
const TRIEDRE = 46;
/** Une direction suivie se prolonge au-delà du point : on voit où elle mène (mm). */
const PROLONGEMENT = 200_000;

export class Dessin implements Traceur {
  etat: EtatDuDessin = RIEN;

  constructor(
    private readonly champ: Champ,
    /** Le boulon qui porte ce nom, s'il existe. */
    private readonly boulon: (id: string) => BoltPlacement | undefined,
  ) {}

  get utile(): boolean {
    const { boulons, poignees, poigneesPrises, fenetre, visee, base, apercu } = this.etat;
    return poignees.length + poigneesPrises.length + boulons.choisis.length + boulons.survoles.length > 0 || fenetre !== null || visee !== null || base !== null || apercu !== null;
  }

  tracer(ctx: CanvasRenderingContext2D, projeter: Projeter): void {
    const { champ, etat } = this;
    const cadre: Cadre = { x0: 0, y0: 0, x1: champ.taille.l, y1: champ.taille.h };
    const tracer = traceur(champ);
    const trait = (l: Iterable<Segment>, style: Parameters<typeof tracerSegments>[4]): void => tracerSegments(ctx, l, tracer, cadre, style);
    const a = (p: Vec3): Px | null => projeter(enVecteur(p));

    trait(etat.boulons.choisis.flatMap(cernerBoulon), { couleur: TEINTE.choix, largeur: 2.25 });
    trait(etat.boulons.survoles.flatMap(cernerBoulon), { couleur: TEINTE.survol, largeur: 2.25 });
    if (etat.apercu) this.tracerApercu(ctx, etat.apercu, tracer, trait, a);

    if (etat.base) this.tracerDepart(ctx, etat.base, trait, a);
    for (const q of etat.poignees) if (q !== etat.poigneeSurvolee) poser(ctx, a(q.p), q.sorte, 'repos');
    for (const q of etat.poigneesPrises) poser(ctx, a(q.p), q.sorte, 'prise');
    if (etat.poigneeSurvolee) poser(ctx, a(etat.poigneeSurvolee.p), etat.poigneeSurvolee.sorte, 'survolee');
    if (etat.fenetre) marquerFenetre(ctx, etat.fenetre);
    if (etat.visee) {
      const e = a(etat.visee.v.p);
      if (e) marquerNature(ctx, e, etat.visee.v.nature);
      etiqueter(ctx, etat.visee.souris, this.lignes(), cadre);
    }
  }

  /** Ce qui se lit près du pointeur : la valeur que l'on tape, ou la mesure ; puis ce à quoi l'on est accroché. */
  private lignes(): string[] {
    const { visee, frappe, base, apercu } = this.etat;
    if (!visee) return [];
    const { v, nomSous } = visee;
    const l = base ? distance(base, v.p) : 0;
    const mesure = frappe !== '' ? `${frappe}▏` : apercu?.texte ?? (l > 0 ? `${enMm(l)} mm${v.suivi ? ` · ${v.suivi.nom}` : ''}` : null);
    const nature = LIBELLE_NATURE[v.nature];
    const ou = [nature, v.nature === 'libre' || v.nature === 'file' ? null : nomSous].filter((x): x is string => x !== null && x !== '');
    return [mesure, ou.length > 0 ? ou.join(' · ') : null].filter((x): x is string => x !== null);
  }

  private tracerApercu(ctx: CanvasRenderingContext2D, x: Apercu, tracer: Tracer, trait: (l: Iterable<Segment>, style: Parameters<typeof tracerSegments>[4]) => void, a: (p: Vec3) => Px | null): void {
    const style = { couleur: TEINTE.fantome };
    if (x.mouvements && x.mouvements.length > 0) {
      const ids = x.pieces ?? this.etat.selection;
      trait(piecesMenees(this.piecesDe(ids), x.mouvements), { ...style, largeur: 1.25 });
      trait(this.boulonsMenes(ids, x.mouvements), style);
    }
    for (const b of x.barres ?? []) trait(barreFuture(b), style);
    for (const c of x.contours ?? []) {
      if (c.length > 2) remplir(ctx, c, tracer);
      trait(contour(c), { ...style, largeur: 2 });
    }
    trait((x.traits ?? []).map(([p, q]): Segment => [enVecteur(p), enVecteur(q)]), { ...style, largeur: 2 });
    for (const c of x.cercles ?? []) trait(cercle(c.centre, c.axe, c.rayon), { ...style, largeur: 2 });
    for (const p of x.points ?? []) poser(ctx, a(p), 'sommet', 'prise');
  }

  private piecesDe(ids: readonly string[]): PieceVue[] {
    const rangs = new Set(ids.flatMap((id) => this.champ.rangsDe(id)));
    return [...rangs].map((k) => this.champ.pieces[k] as PieceVue);
  }

  private boulonsMenes(ids: readonly string[], mouvements: readonly Mouvement[]): Segment[] {
    const l = ids.flatMap((id) => this.boulon(id) ?? []);
    return mouvements.flatMap((m) => l.flatMap((b) => cernerBoulon({ ...b, at: m.point(b.at), axis: m.direction(b.axis) })));
  }

  /** Le point de départ : ses trois axes, et la direction que l'on suit. */
  private tracerDepart(ctx: CanvasRenderingContext2D, o: Vec3, trait: (l: Iterable<Segment>, style: Parameters<typeof tracerSegments>[4]) => void, a: (p: Vec3) => Px | null): void {
    const v = this.etat.visee?.v;
    if (v) {
      const axe = v.suivi?.axe;
      const couleur = axe ? TEINTE.axe[axe] : v.suivi ? TEINTE.fantome : TEINTE.libre;
      if (v.suivi) {
        const sens = Math.sign((v.p.x - o.x) * v.suivi.dir.x + (v.p.y - o.y) * v.suivi.dir.y + (v.p.z - o.z) * v.suivi.dir.z) || 1;
        trait([[enVecteur(o), enVecteur(add(o, scale(v.suivi.dir, sens * PROLONGEMENT)))]], { couleur, largeur: 1, tirets: [2, 5], lisere: false });
      }
      if (distance(o, v.p) > 0.5) trait([[enVecteur(o), enVecteur(v.p)]], { couleur, largeur: 1.75, tirets: v.suivi ? [] : [6, 4] });
    }
    const l = TRIEDRE * this.champ.maille(enVecteur(o));
    for (const { dir, nom, axe } of AXES_DU_BATIMENT) {
      const bout = add(o, scale(dir, l));
      const [p, q] = [a(o), a(bout)];
      // Un axe qui fuit droit dans l'œil ne se dessine pas : sa lettre tomberait sur le point.
      if (!axe || !p || !q || Math.hypot(q.x - p.x, q.y - p.y) < TRIEDRE / 6) continue;
      trait([[enVecteur(o), enVecteur(bout)]], { couleur: TEINTE.axe[axe], largeur: 2 });
      const c = a(add(o, scale(dir, l * 1.22)));
      if (c) lettre(ctx, c, nom, TEINTE.axe[axe]);
    }
  }
}

function poser(ctx: CanvasRenderingContext2D, e: Px | null, sorte: SorteDePoignee, etat: 'repos' | 'survolee' | 'prise'): void {
  if (e) marquerPoignee(ctx, e, sorte, etat);
}

/** Un anneau autour de la tête et de l'écrou. */
function cernerBoulon(b: BoltPlacement): Segment[] {
  const r = 1.05 * diametreNominal(b);
  const l = Math.hypot(b.axis.x, b.axis.y, b.axis.z) || 1;
  return [b.at, add(b.at, scale(b.axis, b.grip / l))].flatMap((p) => [...cercle(p, b.axis, r)]);
}

/** Teinte légère d'un contour plan ; rien s'il passe en partie derrière l'œil. */
function remplir(ctx: CanvasRenderingContext2D, c: readonly Vec3[], tracer: Tracer): void {
  const pts: Px[] = [];
  for (let i = 0; i < c.length; i++) {
    const [p, q] = [c[i] as Vec3, c[(i + 1) % c.length] as Vec3];
    const t = distance(p, q) > 0 ? tracer(enVecteur(p), enVecteur(q)) : null;
    if (t && !t.entier) return;
    if (t) pts.push({ x: t.ax, y: t.ay });
  }
  if (pts.length < 3 || pts.some((q) => Math.abs(q.x) > 1e5 || Math.abs(q.y) > 1e5)) return;
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = TEINTE.fantome;
  ctx.beginPath();
  pts.forEach((q, k) => (k === 0 ? ctx.moveTo(q.x, q.y) : ctx.lineTo(q.x, q.y)));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Écart entre deux points, pour la barre d'état : « ΔX 0 · ΔY 1 250 · ΔZ 0 ». */
export const ecartLisible = (a: Vec3, b: Vec3): string => {
  const d = sub(b, a);
  return `ΔX ${enMm(d.x)} · ΔY ${enMm(d.y)} · ΔZ ${enMm(d.z)}`;
};
