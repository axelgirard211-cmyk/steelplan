import { GLISSE, type Geste } from './gestes';
import type { Px } from './marques';
import type { RegardSurLaFeuille } from './regard';

/**
 * NAVIGATION SUR UNE FEUILLE — ce que la main fait à la vue.
 *
 *  - molette, ou pincement : zoomer vers le pointeur ; un pavé tactile fait glisser ;
 *  - clic droit ou milieu, glissé : déplacer ;
 *  - un doigt déplace, deux doigts déplacent et zooment.
 *
 * Le bouton gauche est à l'outil : `geste` en décide, comme dans la vue 3D.
 */
export class NavigationSurLaFeuille {
  private readonly doigts = new Map<number, Px>();
  private depart: Px = { x: 0, y: 0 };
  private glisse = false;
  /** Le glissé en cours est à l'outil : la vue n'y touche pas, quoi qu'il devienne. */
  private cede = false;
  /** Le dernier coup de molette : zoomait-il, et quand ? */
  private molette = { zoome: false, t: -Infinity };

  constructor(
    private readonly dom: HTMLElement,
    private readonly regard: RegardSurLaFeuille,
    private readonly geste: (e: PointerEvent) => Geste | null,
  ) {
    // Sans cela, un doigt ferait défiler la page au lieu de la feuille.
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.surAppui);
    dom.addEventListener('pointermove', this.surMouvement);
    dom.addEventListener('pointerup', this.surLacher);
    dom.addEventListener('pointercancel', this.surLacher);
    // ⚠ Non passive : la page ne doit ni défiler ni zoomer avec la feuille.
    dom.addEventListener('wheel', this.surMolette, { passive: false });
  }

  /** Un geste est-il en cours ? Le survol attend qu'il finisse. */
  get occupee(): boolean {
    return this.glisse;
  }

  private position(e: MouseEvent): Px {
    const r = this.dom.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private readonly surAppui = (e: PointerEvent): void => {
    this.depart = this.position(e);
    this.doigts.set(e.pointerId, this.depart);
    this.cede = false;
    this.glisse = this.doigts.size === 2;
    // Le clic milieu ouvrirait le défilement automatique du navigateur.
    if (e.button === 1) e.preventDefault();
  };

  private readonly surMouvement = (e: PointerEvent): void => {
    const avant = this.doigts.get(e.pointerId);
    if (!avant) return;
    // Appuyé au bord et lâché dehors : la vue ne l'a pas su, et suivrait la main.
    if (e.buttons === 0) return this.surLacher(e);
    const p = this.position(e);
    if (this.doigts.size === 2) {
      const [m0, l0] = [this.milieu(), this.ecart()];
      this.doigts.set(e.pointerId, p);
      const [m1, l1] = [this.milieu(), this.ecart()];
      this.regard.glisser(m1.x - m0.x, m1.y - m0.y);
      if (l0 > 0 && l1 > 0) this.regard.zoomer(l0 / l1, m1.x, m1.y);
      return;
    }
    if (!this.glisse) {
      if (this.cede || Math.hypot(p.x - this.depart.x, p.y - this.depart.y) <= GLISSE) return;
      if (this.geste(e) === null) {
        this.cede = true;
        return;
      }
      this.glisse = true;
      this.dom.setPointerCapture(e.pointerId);
      this.dom.style.cursor = 'grabbing';
    }
    this.doigts.set(e.pointerId, p);
    this.regard.glisser(p.x - avant.x, p.y - avant.y);
  };

  private readonly surLacher = (e: PointerEvent): void => {
    this.doigts.delete(e.pointerId);
    if (this.dom.hasPointerCapture(e.pointerId)) this.dom.releasePointerCapture(e.pointerId);
    if (this.glisse) this.dom.style.cursor = '';
    this.glisse = false;
    // Un doigt levé sur deux : l'autre reprend la main sans à-coup.
    const [reste] = this.doigts.values();
    if (reste) this.depart = reste;
  };

  private readonly surMolette = (e: WheelEvent): void => {
    e.preventDefault();
    const { x, y } = this.position(e);
    const unite = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    // Une molette va par crans, de haut en bas ; un pavé tactile, à petits pas et en tous sens.
    // ⚠ Lancé vite, lui aussi fait de grands pas : ce qui a commencé en glissant glisse jusqu'au bout.
    const suite = e.timeStamp - this.molette.t < 160;
    const zoome = suite ? this.molette.zoome : e.deltaMode !== 0 || (e.deltaX === 0 && Math.abs(e.deltaY) >= 50);
    this.molette = { zoome, t: e.timeStamp };
    if (e.ctrlKey || e.metaKey || zoome) this.regard.zoomer(Math.exp(e.deltaY * unite * (e.ctrlKey ? 0.01 : 0.0015)), x, y);
    else this.regard.glisser(-e.deltaX, -e.deltaY);
  };

  private milieu(): Px {
    const d = [...this.doigts.values()];
    return { x: d.reduce((s, q) => s + q.x, 0) / d.length, y: d.reduce((s, q) => s + q.y, 0) / d.length };
  }

  private ecart(): number {
    const [a, b] = [...this.doigts.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  dispose(): void {
    const d = this.dom;
    d.removeEventListener('pointerdown', this.surAppui);
    d.removeEventListener('pointermove', this.surMouvement);
    d.removeEventListener('pointerup', this.surLacher);
    d.removeEventListener('pointercancel', this.surLacher);
    d.removeEventListener('wheel', this.surMolette);
  }
}
