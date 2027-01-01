import { GLISSE, type Geste } from '../../render2d/gestes';

/**
 * SOURIS — ce que fait la main quand le bouton gauche dessine.
 *
 *  - gauche : désigner, pointer ; glissé : tirer une fenêtre ou une poignée ;
 *  - droit ou milieu, glissés : tourner et déplacer la vue ; molette : zoomer ;
 *  - Alt et gauche : tourner, pour une souris sans milieu ou un pavé tactile ;
 *  - droit, sans glisser : Entrée, ou le menu ;
 *  - au doigt : toucher désigne, un doigt tourne, deux doigts déplacent et zooment.
 */
export interface Touches {
  readonly maj: boolean;
  readonly ctrl: boolean;
  /** Au doigt : ni survol, ni touche tenue. */
  readonly doigt: boolean;
}

/** Un glissé de l'outil, de l'appui au lâcher. */
export interface Glisse {
  suivre(x: number, y: number, t: Touches): void;
  lacher(x: number, y: number, t: Touches): void;
  abandonner(): void;
}

export interface SurSouris {
  /** La vue bouge : le survol attend. */
  occupe(): boolean;
  survol(x: number, y: number, t: Touches): void;
  sortie(): void;
  clic(x: number, y: number, t: Touches): void;
  /** Le second de deux clics ; faux s'il n'y a rien à en faire : c'est alors un clic comme un autre. */
  doubleClic(x: number, y: number): boolean;
  clicDroit(x: number, y: number): void;
  /** Le bouton gauche glisse depuis ce point ; `null` s'il n'y a rien à tirer. */
  prend(x: number, y: number, t: Touches): Glisse | null;
  /** Double-clic du milieu. */
  toutCadrer(): void;
}

/** Ce que fait à la vue un glissé qui commence ; `null` : il est à l'outil. */
export function gesteDeVue(e: Pick<PointerEvent, 'pointerType' | 'buttons' | 'shiftKey' | 'altKey'>): Geste | null {
  const inverse = (g: Geste): Geste => (e.shiftKey ? (g === 'tourner' ? 'glisser' : 'tourner') : g);
  if (e.pointerType === 'touch') return 'tourner';
  if (e.buttons & 4) return inverse('glisser');
  if (e.buttons & 2) return inverse('tourner');
  return e.altKey ? inverse('tourner') : null;
}

/** Deux clics au même endroit en moins de temps que cela n'en font qu'un (ms). */
const DOUBLE = 450;

interface Appui {
  readonly x: number;
  readonly y: number;
  readonly touches: Touches;
}

/** Reconnaît le second de deux clics rapprochés. */
class Doublet {
  private avant = { t: -Infinity, x: 0, y: 0 };

  est({ timeStamp }: Event, p: { readonly x: number; readonly y: number }): boolean {
    const double = timeStamp - this.avant.t < DOUBLE && ecart(p, this.avant) <= GLISSE;
    // Le troisième clic en commence un autre.
    this.avant = { t: double ? -Infinity : timeStamp, x: p.x, y: p.y };
    return double;
  }
}

const touches = (e: MouseEvent): Touches => ({ maj: e.shiftKey, ctrl: e.ctrlKey || e.metaKey, doigt: (e as Partial<PointerEvent>).pointerType === 'touch' });

export class Souris {
  private gauche: Appui | null = null;
  private droit: Appui | null = null;
  private readonly clics = new Doublet();
  private readonly milieux = new Doublet();
  private glisse: Glisse | null = null;

  constructor(
    private readonly dom: HTMLElement,
    private readonly sur: SurSouris,
  ) {
    dom.addEventListener('pointerdown', this.surAppui);
    dom.addEventListener('pointermove', this.surMouvement);
    dom.addEventListener('pointerup', this.surLacher);
    dom.addEventListener('pointercancel', this.surAbandon);
    dom.addEventListener('pointerleave', this.surSortie);
    dom.addEventListener('contextmenu', this.surMenu);
  }

  /** Lâche ce que la main tirait, sans le poser. */
  abandonner(): boolean {
    const g = this.glisse;
    this.glisse = null;
    this.gauche = null;
    g?.abandonner();
    return g !== null;
  }

  private position(e: MouseEvent): { x: number; y: number } {
    const r = this.dom.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private readonly surAppui = (e: PointerEvent): void => {
    // Un second doigt : ce n'est plus un toucher.
    if (!e.isPrimary) {
      this.gauche = null;
      return;
    }
    const p = this.position(e);
    if (e.button === 0) this.gauche = { ...p, touches: touches(e) };
    else if (e.button === 2) this.droit = { ...p, touches: touches(e) };
    else if (e.button === 1 && this.milieux.est(e, p)) this.sur.toutCadrer();
  };

  private readonly surMouvement = (e: PointerEvent): void => {
    if (!e.isPrimary) return;
    const p = this.position(e);
    if (this.glisse) return this.glisse.suivre(p.x, p.y, touches(e));
    const a = this.gauche;
    if (a && ecart(p, a) > GLISSE) {
      this.gauche = null;
      if (gesteDeVue(e) !== null || (e.buttons & 1) === 0) return;
      this.glisse = this.sur.prend(a.x, a.y, a.touches);
      if (!this.glisse) return;
      // La main peut sortir de la vue : le geste continue.
      this.dom.setPointerCapture(e.pointerId);
      return this.glisse.suivre(p.x, p.y, touches(e));
    }
    if (e.pointerType !== 'touch' && e.buttons === 0 && !this.sur.occupe()) this.sur.survol(p.x, p.y, touches(e));
  };

  private readonly surLacher = (e: PointerEvent): void => {
    const p = this.position(e);
    if (e.button === 0) {
      const [g, a] = [this.glisse, this.gauche];
      this.glisse = null;
      this.gauche = null;
      if (g) return g.lacher(p.x, p.y, touches(e));
      // Alt appuyé, c'est la vue que l'on tenait.
      if (!a || e.altKey) return;
      // ⚠ Le premier clic a choisi l'objet, et ses poignées sont apparues : le second en
      // attraperait une. Il va d'abord au double-clic.
      if (!(this.clics.est(e, a) && this.sur.doubleClic(a.x, a.y))) this.sur.clic(a.x, a.y, touches(e));
    } else if (e.button === 2) {
      const a = this.droit;
      this.droit = null;
      if (a && ecart(p, a) <= GLISSE) this.sur.clicDroit(p.x, p.y);
    }
  };

  private readonly surAbandon = (): void => {
    this.droit = null;
    this.abandonner();
  };

  private readonly surSortie = (): void => {
    if (!this.glisse) this.sur.sortie();
  };

  /** Ctrl et clic sur un Mac : le système demande le menu, sans bouton droit. */
  private readonly surMenu = (e: MouseEvent): void => {
    e.preventDefault();
    if (!this.gauche) return;
    this.gauche = null;
    const p = this.position(e);
    this.sur.clicDroit(p.x, p.y);
  };

  dispose(): void {
    const d = this.dom;
    this.abandonner();
    d.removeEventListener('pointerdown', this.surAppui);
    d.removeEventListener('pointermove', this.surMouvement);
    d.removeEventListener('pointerup', this.surLacher);
    d.removeEventListener('pointercancel', this.surAbandon);
    d.removeEventListener('pointerleave', this.surSortie);
    d.removeEventListener('contextmenu', this.surMenu);
  }
}

const ecart = (a: { readonly x: number; readonly y: number }, b: { readonly x: number; readonly y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
