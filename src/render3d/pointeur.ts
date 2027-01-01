import { GLISSE } from '../render2d/gestes';

/**
 * POINTEUR — ce que la main désigne, quand elle ne déplace pas la vue.
 *
 * Il sépare le clic du glissé, et le survol du geste ; ce qu'on en fait regarde la
 * scène. Les positions sont en pixels dans la vue.
 */
export interface SurPointeur {
  /** Un geste est-il en cours ? Le survol attend qu'il finisse. */
  occupe(): boolean;
  clic(x: number, y: number): void;
  doubleClic(x: number, y: number): void;
  survol(x: number, y: number): void;
  sortie(): void;
}

export class Pointeur {
  private depart: { x: number; y: number } | null = null;

  constructor(
    private readonly dom: HTMLElement,
    private readonly sur: SurPointeur,
  ) {
    dom.addEventListener('pointerdown', this.surAppui);
    dom.addEventListener('pointerup', this.surLacher);
    dom.addEventListener('dblclick', this.surDoubleClic);
    dom.addEventListener('pointermove', this.surDeplacement);
    dom.addEventListener('pointerleave', this.surSortie);
  }

  private position(e: MouseEvent): [number, number] {
    const r = this.dom.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  private readonly surAppui = (e: PointerEvent): void => {
    this.depart = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
  };

  private readonly surLacher = (e: PointerEvent): void => {
    const d = this.depart;
    this.depart = null;
    // Un glissé fait tourner la scène : ce n'est pas une sélection.
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > GLISSE) return;
    this.sur.clic(...this.position(e));
  };

  private readonly surDoubleClic = (e: MouseEvent): void => this.sur.doubleClic(...this.position(e));

  private readonly surDeplacement = (e: PointerEvent): void => {
    if (e.pointerType !== 'touch' && !this.sur.occupe()) this.sur.survol(...this.position(e));
  };

  private readonly surSortie = (): void => this.sur.sortie();

  dispose(): void {
    const d = this.dom;
    d.removeEventListener('pointerdown', this.surAppui);
    d.removeEventListener('pointerup', this.surLacher);
    d.removeEventListener('dblclick', this.surDoubleClic);
    d.removeEventListener('pointermove', this.surDeplacement);
    d.removeEventListener('pointerleave', this.surSortie);
  }
}
