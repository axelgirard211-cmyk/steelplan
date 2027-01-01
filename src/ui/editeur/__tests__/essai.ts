import { inscription, type Annotation } from '../../../core/drawing/annotations';
import type { EntiteDessin, RetouchesDePlanche } from '../../../core/drawing/retouches';
import { DrawScene, pt, type Bbox, type DrawEntity, type Layer, type Pt } from '../../../core/drawing/scene';
import type { Sheet } from '../../../core/drawing/sheet';
import type { NatureSurLaPlanche } from '../../../core/drawing/viseur2d';
import type { Visee2d } from '../commandes/index';
import type { Planche } from '../planche';
import { Session, type Depot, type VueDeSession } from '../session';

/** Des retouches tenues en mémoire, avec leur historique : ce qu'est le magasin de l'application, sans elle. */
export class DepotDEssai implements Depot {
  private etat: ReadonlyMap<string, RetouchesDePlanche> = new Map();
  private readonly passes: { readonly etat: ReadonlyMap<string, RetouchesDePlanche>; readonly libelle: string }[] = [];
  private readonly futurs: { readonly etat: ReadonlyMap<string, RetouchesDePlanche>; readonly libelle: string }[] = [];

  retouches(planche: string): RetouchesDePlanche | undefined {
    return this.etat.get(planche);
  }

  ecrire(sheet: Sheet, libelle: string, r: RetouchesDePlanche): void {
    this.passes.push({ etat: this.etat, libelle });
    this.futurs.length = 0;
    this.etat = new Map(this.etat).set(sheet.id, r);
  }

  private passer(de: typeof this.passes, vers: typeof this.passes): string | null {
    const x = de.pop();
    if (!x) return null;
    vers.push({ etat: this.etat, libelle: x.libelle });
    this.etat = x.etat;
    return x.libelle;
  }

  annuler(): string | null {
    return this.passer(this.passes, this.futurs);
  }

  retablir(): string | null {
    return this.passer(this.futurs, this.passes);
  }

  /** Les retouches faites, dans l'ordre. */
  faites(): string[] {
    return this.passes.map((x) => x.libelle);
  }
}

export class VueDEssai implements VueDeSession {
  readonly appels: (Bbox | null)[] = [];
  cadrer(b: Bbox | null): void {
    this.appels.push(b);
  }
}

export const ligne = (x0: number, y0: number, x1: number, y1: number, layer: Layer = 'contour'): Extract<DrawEntity, { kind: 'ligne' }> => ({ kind: 'ligne', a: pt(x0, y0), b: pt(x1, y1), layer });
export const rond = (x: number, y: number, r: number, layer: Layer = 'contour'): Extract<DrawEntity, { kind: 'cercle' }> => ({ kind: 'cercle', c: pt(x, y), r, layer });
export const cadre = (x0: number, y0: number, x1: number, y1: number, layer: Layer = 'contour'): Extract<DrawEntity, { kind: 'polyligne' }> => ({
  kind: 'polyligne',
  points: [pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)],
  fermee: true,
  layer,
});
export const mot = (x: number, y: number, texte: string, layer: Layer = 'texte'): Extract<DrawEntity, { kind: 'texte' }> => ({ kind: 'texte', at: pt(x, y), texte, hauteur: 2.5, ancrage: 'gauche', ligneDeBase: 'bas', rotation: 0, gras: false, layer });

/** Une planche, au 1:20 : 1 mm de papier y fait 20 mm. */
export function feuille(entites: readonly DrawEntity[] = [], echelle = 20, id = 'essai'): Sheet {
  const scene = new DrawScene();
  for (const e of entites) scene.entite(e);
  return { id, kind: 'detail', titre: id, format: 'A3', echelle, scene };
}

export interface Essai {
  readonly s: Session;
  readonly depot: DepotDEssai;
  readonly vue: VueDEssai;
  readonly planche: () => Planche;
  /** Ce qui est dessiné, dans l'ordre. */
  readonly dessin: () => readonly EntiteDessin[];
  /** Le dernier objet tracé. */
  readonly dernier: () => EntiteDessin | undefined;
  /** Tape des lignes, l'une après l'autre ; « » est Entrée. */
  readonly tape: (...lignes: string[]) => void;
  /** Clique ce point exactement ; l'objet qui s'y trouve est sous le pointeur. */
  readonly clic: (x: number, y: number, m?: { readonly maj?: boolean; readonly nature?: NatureSurLaPlanche }) => void;
  /** Mène le pointeur là, sans cliquer. */
  readonly vise: (x: number, y: number, m?: { readonly maj?: boolean }) => Visee2d;
  /** Tire une fenêtre d'un coin à l'autre : vers la gauche, elle capture. */
  readonly fenetre: (x0: number, y0: number, x1: number, y1: number) => void;
  /** Choisit les objets de ces rangs, dans l'ordre du dessin. */
  readonly choisir: (...rangs: number[]) => void;
  readonly journal: () => string;
}

export function essai(...feuilles: readonly (Sheet | readonly DrawEntity[])[]): Essai {
  const depot = new DepotDEssai();
  const vue = new VueDEssai();
  const s = new Session(depot, vue);
  const [premiere = []] = feuilles;
  s.ouvrir('id' in premiere ? premiere : feuille(premiere));
  const planche = (): Planche => s.planche();
  const visee = (x: number, y: number, { maj = false, nature = 'extremite' }: { readonly maj?: boolean; readonly nature?: NatureSurLaPlanche } = {}): Visee2d => {
    const p = pt(x, y);
    return { p, brut: p, nature, suivi: null, sous: planche().sous(p, 0.5), maj };
  };
  return {
    s,
    depot,
    vue,
    planche,
    dessin: () => planche().objets.map((x) => x.source),
    dernier: () => planche().objets.at(-1)?.source,
    tape: (...lignes) => lignes.forEach((l) => s.taper(l)),
    clic: (x, y, m) => s.cliquer(visee(x, y, m), 'ajouter'),
    vise: (x, y, m) => {
      const v = visee(x, y, m);
      s.viser(v);
      return v;
    },
    fenetre: (x0, y0, x1, y1) => s.fenetre({ min: pt(Math.min(x0, x1), Math.min(y0, y1)), max: pt(Math.max(x0, x1), Math.max(y0, y1)) }, x1 < x0, 'ajouter'),
    choisir: (...rangs) => s.choisir(rangs.map((k) => (planche().objets[k] as { cle: string }).cle)),
    journal: () => s.lire().journal.join('\n'),
  };
}

/** Ce que lit une cote prise de là à là (mm papier) ; elle ne reste pas. */
export function coteLue(e: Essai, x0: number, y0: number, x1: number, y1: number): number {
  e.tape('COT', `#${x0},${y0}`, `#${x1},${y1}`);
  e.clic((x0 + x1) / 2 + 9, (y0 + y1) / 2 + 9);
  const lu = Number(inscription(e.dernier() as Annotation));
  e.s.annuler();
  return lu;
}

/** Deux points au millième de millimètre près. */
export const pres = (a: Pt | undefined, x: number, y: number): boolean => a !== undefined && Math.hypot(a.x - x, a.y - y) < 1e-6;
