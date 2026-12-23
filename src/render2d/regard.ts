import { pt, type Bbox, type Pt } from '../core/drawing/scene';
import type { Px } from './marques';
import { auxProportions, deplacer, mmParPixel, versFeuille, vueEtendue, vueSur, zoomer, type Cadrage, type Vue } from './vue';

/**
 * REGARD SUR UNE FEUILLE — la part que l'on en voit, et le passage de l'écran au papier.
 *
 * ⚠ Hors de React : un glissé le change soixante fois par seconde. Qui dessine l'écoute.
 */
export class RegardSurLaFeuille {
  private vue: Vue = { x: 0, y: 0, w: 1, h: 1 };
  private feuille = { largeur: 1, hauteur: 1 };
  private cadre = { l: 0, h: 0 };
  /** Ce qu'il faudra montrer dès que le cadre aura une taille : un rectangle, ou la feuille. */
  private attend: { readonly b: Bbox | null; readonly cadrage: Cadrage } | null = { b: null, cadrage: 'juste' };
  private readonly oreilles = new Set<() => void>();

  readonly ecouter = (f: () => void): (() => void) => {
    this.oreilles.add(f);
    return () => this.oreilles.delete(f);
  };

  private changer(v: Vue): void {
    this.vue = v;
    for (const f of this.oreilles) f();
  }

  /** Une autre feuille : on la voit d'abord entière. */
  poser(feuille: { readonly largeur: number; readonly hauteur: number }): void {
    this.feuille = feuille;
    this.cadrer(null);
  }

  /** Le cadre où elle se montre a pris cette taille (px). */
  mesurer(l: number, h: number): void {
    if (l <= 0 || h <= 0 || (l === this.cadre.l && h === this.cadre.h)) return;
    this.cadre = { l, h };
    const a = this.attend;
    if (a) this.cadrer(a.b, a.cadrage);
    else this.changer(auxProportions(this.vue, l, h));
  }

  /** Montre ce rectangle de la feuille, seul ou avec ce qui l'entoure ; ou la feuille entière. */
  cadrer(b: Bbox | null, cadrage: Cadrage = 'juste'): void {
    const [{ largeur, hauteur }, { l, h }] = [this.feuille, this.cadre];
    this.attend = l === 0 ? { b, cadrage } : null;
    if (l > 0) this.changer(b ? vueSur(b, hauteur, l, h, cadrage) : vueEtendue(largeur, hauteur, l, h));
  }

  glisser(dx: number, dy: number): void {
    this.changer(deplacer(this.vue, dx, dy, this.cadre.l));
  }

  /** Éloigne (f > 1) ou rapproche ; le point sous ce pixel y reste. */
  zoomer(f: number, x: number, y: number): void {
    const q = versFeuille(this.vue, x, y, this.cadre.l, this.cadre.h);
    this.changer(zoomer(this.vue, f, q.x, q.y));
  }

  /** Un pixel, en millimètres de papier. */
  get k(): number {
    return mmParPixel(this.vue, this.cadre.l);
  }

  get taille(): { readonly l: number; readonly h: number } {
    return this.cadre;
  }

  /** Pour l'image de la feuille. */
  get viewBox(): string {
    const { x, y, w, h } = this.vue;
    return `${x} ${y} ${w} ${h}`;
  }

  /** Le point du papier sous ce pixel. */
  auPapier(x: number, y: number): Pt {
    const q = versFeuille(this.vue, x, y, this.cadre.l, this.cadre.h);
    return pt(q.x, this.feuille.hauteur - q.y);
  }

  aLEcran(p: Pt): Px {
    const { x, y, w, h } = this.vue;
    return { x: ((p.x - x) / w) * this.cadre.l, y: ((this.feuille.hauteur - p.y - y) / h) * this.cadre.h };
  }

  /** Ce que l'on voit de la feuille, et un peu autour. */
  get champ(): Bbox {
    const [a, b] = [this.auPapier(0, this.cadre.h), this.auPapier(this.cadre.l, 0)];
    return { min: a, max: b };
  }
}
