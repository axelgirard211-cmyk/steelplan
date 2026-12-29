import { boitesSeTouchent, contenuDans, distanceA, emprise, suivreLeTexte, toucheLaFenetre } from '../../core/drawing/geometrie2d';
import { depassee } from '../../core/drawing/planchesAjoutees';
import { regleDe, type Regle } from '../../core/drawing/regle';
import { cleDeRef, elementsEditables, empreintes, traitsDe, type ElementEditable, type EntiteDessin, type RetouchesDePlanche } from '../../core/drawing/retouches';
import { DrawScene, pt, type Bbox, type DrawEntity, type Layer, type Pt } from '../../core/drawing/scene';
import type { Sheet } from '../../core/drawing/sheet';
import type { Changement } from './commandes/conversation';

/**
 * LA PLANCHE SOUS LA MAIN — ses objets tels qu'on les désigne : par une clé, au
 * pointeur, à la fenêtre.
 *
 * ⚠ Un repère porte un fond blanc qui coupe les traits derrière lui. Ce fond ne se voit
 * pas : il ne se désigne pas non plus, mais il suit le texte qu'il porte. Laissé sur
 * place, il ferait un trou dans le dessin.
 */
export interface Objet extends ElementEditable {
  readonly cle: string;
  readonly boite: Bbox;
}

/** Un fond et ce qu'il porte se touchent au centième près. */
const JEU = 0.05;

/** ⚠ Une retouche ne change que quelques objets sur des milliers : la boîte des autres ne se recalcule pas. */
const boites = new WeakMap<EntiteDessin, Bbox>();
function boiteDe(el: ElementEditable): Bbox {
  let b = boites.get(el.source);
  if (!b) boites.set(el.source, (b = emprise(el.traits)));
  return b;
}
const cles = new WeakMap<Sheet, readonly string[]>();
/** Les empreintes de ses entités. */
export function clesDe(s: Sheet): readonly string[] {
  let l = cles.get(s);
  if (!l) cles.set(s, (l = empreintes(s.scene.entities)));
  return l;
}

const grossie = ({ min, max }: Bbox, d: number): Bbox => ({ min: pt(min.x - d, min.y - d), max: pt(max.x + d, max.y + d) });

/**
 * Cet aplat blanc est-il le fond de l'objet dessiné juste après lui ? Il le contient, à peu
 * près. ⚠ À peu près : les planches estiment la largeur d'un texte avant de l'écrire, et un
 * long repère dépasse un peu de son fond.
 */
function porte(fond: Objet, { boite: b }: Objet): boolean {
  if (fond.source.kind !== 'remplissage' || fond.source.gris < 1) return false;
  const [f, jeu] = [fond.boite, Math.max(1, 0.15 * (b.max.x - b.min.x))];
  return f.min.x - jeu <= b.min.x && f.max.x + jeu >= b.max.x && f.min.y - JEU <= b.min.y && f.max.y + JEU >= b.max.y;
}

/** Un fond suit ce qu'il porte : sommet pour sommet s'il en a le contour, sinon en gardant ses marges. */
function leFondSuit(fond: EntiteDessin, x: Objet, neuf: EntiteDessin): EntiteDessin {
  const { source } = x;
  if (fond.kind === 'remplissage' && source.kind === 'polyligne' && neuf.kind === 'polyligne' && source.points.length === fond.contour.length) {
    const memes = source.points.every((p, i) => Math.hypot(p.x - (fond.contour[i] as Pt).x, p.y - (fond.contour[i] as Pt).y) <= JEU);
    if (memes) return { ...fond, contour: neuf.points };
  }
  return suivreLeTexte(fond, x.boite, emprise(traitsDe(neuf)));
}

export class Planche {
  /** Ce que l'on voit et désigne, dans l'ordre où cela se dessine. */
  readonly objets: readonly Objet[];
  /** Combien d'objets porte chaque calque, masqué ou non. */
  readonly calques: ReadonlyMap<Layer, number>;
  private readonly dessines: readonly Objet[];
  private readonly tous: ReadonlyMap<string, Objet>;
  private readonly parCle: ReadonlyMap<string, Objet>;
  /** Fond de chaque objet qui en a un. */
  private readonly fonds: ReadonlyMap<string, Objet>;
  private mesure: Regle | null = null;
  private traces: ReadonlySet<string> | null = null;

  constructor(
    readonly sheet: Sheet,
    readonly retouches: RetouchesDePlanche | undefined,
    readonly masques: ReadonlySet<Layer> = new Set(),
  ) {
    const tous = elementsEditables(sheet, retouches, clesDe(sheet)).map((el): Objet => ({ ...el, cle: cleDeRef(el.ref), boite: boiteDe(el) }));
    const calques = new Map<Layer, number>();
    for (const x of tous) calques.set(x.source.layer, (calques.get(x.source.layer) ?? 0) + 1);
    this.calques = calques;
    const fonds = new Map<string, Objet>();
    tous.forEach((x, i) => {
      const suivant = tous[i + 1];
      if (suivant && porte(x, suivant)) fonds.set(suivant.cle, x);
    });
    this.fonds = fonds;
    // Le fond suit son texte jusque dans l'oubli : son calque ne compte pas.
    const portes = new Map([...fonds].map(([cle, fond]) => [fond.cle, cle]));
    this.tous = new Map(tous.map((x) => [x.cle, x]));
    const visible = (x: Objet): boolean => !masques.has((this.tous.get(portes.get(x.cle) ?? '') ?? x).source.layer);
    this.dessines = tous.filter(visible);
    this.objets = this.dessines.filter((x) => !portes.has(x.cle));
    this.parCle = new Map(this.objets.map((x) => [x.cle, x]));
  }

  /** Ce que vaut en vrai ce que l'on y mesure : chaque vue a son échelle. */
  get regle(): Regle {
    return (this.mesure ??= regleDe(this.sheet, this.retouches, clesDe(this.sheet)));
  }

  /** Ajoutée à la main, elle montre un modèle qui a changé depuis. */
  get depassee(): boolean {
    return this.retouches !== undefined && depassee(this.sheet, this.retouches);
  }

  /** Dessiné par la main, et non repris de ce que montrait la planche. */
  trace(cle: string): boolean {
    this.traces ??= new Set(this.retouches?.ajouts.flatMap((a) => (a.origine === '' ? [cleDeRef({ type: 'ajout', id: a.id })] : [])));
    return this.traces.has(cle);
  }

  /** Du cadre ou du cartouche de la feuille, et non de ce que l'on y dessine. */
  duCadre({ cle, source: { layer } }: Objet): boolean {
    return (layer === 'cadre' || layer === 'cartouche') && !this.trace(cle);
  }

  /** Un objet que l'on voit. */
  objet(cle: string | undefined): Objet | undefined {
    return cle === undefined ? undefined : this.parCle.get(cle);
  }

  /** Un objet, un fond, ou ce qu'un calque masqué cache. */
  element(cle: string): Objet | undefined {
    return this.tous.get(cle);
  }

  /** Ces objets, chacun suivi de son fond. */
  avecLeurFond(l: Iterable<string>): Objet[] {
    return [...l].flatMap((cle) => {
      const [x, fond] = [this.parCle.get(cle), this.fonds.get(cle)];
      return x ? (fond ? [fond, x] : [x]) : [];
    });
  }

  fondDe(cle: string): Objet | undefined {
    return this.fonds.get(cle);
  }

  /** Un objet change sur place : ce qu'il devient, et ce que devient son fond. */
  change(cle: string, neuf: EntiteDessin): Changement[] {
    const [x, fond] = [this.parCle.get(cle), this.fonds.get(cle)];
    if (!x) return [];
    return [...(fond ? [{ cle: fond.cle, par: [leFondSuit(fond.source, x, neuf)] }] : []), { cle, par: [neuf] }];
  }

  /** La planche telle qu'on la voit : retouchée, sans les calques masqués. */
  get affichee(): Sheet {
    const scene = new DrawScene();
    for (const x of this.dessines) for (const t of x.traits) scene.entite(t);
    return { ...this.sheet, scene };
  }

  /** Traits qui passent à moins de `portee` d'un point. */
  pres(p: Pt, portee: number): DrawEntity[] {
    const autour = grossie({ min: p, max: p }, portee);
    return this.objets.flatMap((x) => (boitesSeTouchent(x.boite, autour) ? x.traits : []));
  }

  /** L'objet sous le pointeur ; de deux également proches, celui qui est dessiné par-dessus. */
  sous(p: Pt, portee: number): Objet | null {
    const autour = grossie({ min: p, max: p }, portee);
    let [mieux, dMin]: [Objet | null, number] = [null, portee];
    for (const x of this.objets) {
      if (!boitesSeTouchent(x.boite, autour)) continue;
      for (const t of x.traits) {
        const d = distanceA(p, t);
        if (d <= dMin) [mieux, dMin] = [x, d];
      }
    }
    return mieux;
  }

  /** Objets que prend une fenêtre : ceux qu'elle contient ou, si elle capture, ceux qu'elle touche. */
  dansLaFenetre(f: Bbox, capture: boolean): string[] {
    return this.objets.filter((x) => boitesSeTouchent(x.boite, f) && (capture ? toucheLaFenetre(x.traits, f) : contenuDans(x.traits, f))).map((x) => x.cle);
  }

  /** Traits qui peuvent en couper un autre : ceux du dessin, pas ceux des cotes. */
  coupants(sauf: Iterable<string> = []): DrawEntity[] {
    const exclus = new Set(sauf);
    return this.objets.flatMap((x) => (exclus.has(x.cle) || x.source.layer === 'cotation' ? [] : x.traits));
  }
}
