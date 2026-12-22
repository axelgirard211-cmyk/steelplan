import * as THREE from 'three';
import { Regard } from './regard';

/**
 * NAVIGATION — ce que la main fait à la vue.
 *
 *  - glisser : tourner autour du point saisi ;
 *  - clic droit, clic milieu, ou majuscule et glisser : déplacer ;
 *  - molette ou pincement : zoomer vers le pointeur ;
 *  - flèches, + et − quand la vue a le clavier.
 *
 * Là où l'on dessine, le bouton gauche est à l'outil : `geste` en décide.
 *
 * Un geste vif se prolonge un peu et s'éteint ; un changement de vue se parcourt
 * au lieu de sauter — on sait alors d'où l'on vient. L'un et l'autre s'effacent si
 * le système demande moins d'animations.
 */

export interface Rappels {
  /** Point du modèle sous le pointeur (pixels dans la vue), ou rien. */
  viser(x: number, y: number): THREE.Vector3 | null;
  /** Centre de rotation quand on saisit le vide. */
  centre(): THREE.Vector3;
  /** Le regard a changé, ou doit continuer de changer : redessiner. */
  surChangement(): void;
  /** L'utilisateur prend la main, pour tourner ou non. */
  surGeste(tourne: boolean): void;
  /** Ce que fait à la vue le glissé qui commence ; `null` : rien, il est à un autre. */
  geste?(e: PointerEvent): Geste | null;
}

/** Un glissé de moins de quatre pixels est un clic. */
export const GLISSE = 4;
/** Radians par pixel de glissé. */
const ROTATION = 0.0052;
/** Temps d'extinction d'un geste, et d'un cran de molette (ms). */
const INERTIE = 110;
const MOLETTE = 55;
const TRANSITION = 480;
/** Temps que met la perspective à paraître ou à s'effacer (ms). */
const FUITE = 260;

export type Geste = 'tourner' | 'glisser';

/** Dans une vue que l'on regarde : le bouton gauche tourne, les autres déplacent. */
const gesteOrdinaire = (e: PointerEvent): Geste => (e.shiftKey || e.ctrlKey || (e.buttons & 1) === 0 ? 'glisser' : 'tourner');

interface Vol {
  readonly de: Regard;
  readonly vers: Regard;
  readonly debut: number;
}

export class Navigation {
  readonly regard = new Regard();
  /** Fuite vers laquelle la vue va : 1, en perspective ; 0, sans. */
  private fuite = 1;
  private readonly doigts = new Map<number, { x: number; y: number }>();
  private depart = { x: 0, y: 0 };
  private geste: Geste | null = null;
  /** Le glissé en cours est à un outil : la vue n'y touche pas, quoi qu'il devienne. */
  private cede = false;
  private pivot = new THREE.Vector3();
  /** Vitesse de rotation (rad/ms) au lâcher. */
  private readonly elan = { azimut: 0, site: 0, t: 0 };
  /** Zoom encore à parcourir, en logarithme. */
  private zoom = 0;
  private vol: Vol | null = null;
  private t = 0;

  constructor(
    private readonly dom: HTMLElement,
    private readonly r: Rappels,
  ) {
    // Sans cela, un doigt ferait défiler la page au lieu de tourner la vue.
    dom.style.touchAction = 'none';
    dom.addEventListener('pointerdown', this.surAppui);
    dom.addEventListener('pointermove', this.surMouvement);
    dom.addEventListener('pointerup', this.surLacher);
    dom.addEventListener('pointercancel', this.surLacher);
    dom.addEventListener('wheel', this.surMolette, { passive: false });
    dom.addEventListener('contextmenu', empecher);
    dom.addEventListener('keydown', this.surTouche);
  }

  /** Un geste est-il en cours ? Le survol attend qu'il finisse. */
  get occupee(): boolean {
    return this.geste !== null || this.vol !== null;
  }

  /** Fait paraître la perspective, ou l'efface, autour de ce qu'on regarde. */
  fuir(oui: boolean): void {
    if (this.fuite === Number(oui)) return;
    this.fuite = Number(oui);
    if (this.vol) this.vol.vers.fuite = this.fuite;
    this.r.surChangement();
  }

  /** Amène la vue à un autre regard, en le parcourant sauf si `saut`. */
  allerVers(vers: Regard, saut = false): void {
    this.arreter();
    this.fuite = vers.fuite;
    if (saut || moinsDAnimations()) this.regard.copier(vers);
    else this.vol = { de: new Regard().copier(this.regard), vers, debut: performance.now() };
    this.r.surChangement();
  }

  /** Tourne autour d'un point, d'un glissé de tant de pixels fait ailleurs que sur la vue. */
  pousser(pivot: THREE.Vector3, dx: number, dy: number): void {
    this.arreter();
    this.regard.jalonner(pivot);
    this.regard.tourner(pivot, -dx * ROTATION, dy * ROTATION);
    this.r.surChangement();
  }

  /** Avance les mouvements en cours jusqu'à l'instant `t`. Rend vrai s'il en reste. */
  avancer(t: number): boolean {
    const dt = Math.min(64, Math.max(0, t - this.t));
    this.t = t;
    if (this.vol) {
      const { de, vers, debut } = this.vol;
      const x = THREE.MathUtils.clamp((t - debut) / TRANSITION, 0, 1);
      this.regard.entre(de, vers, x * x * (3 - 2 * x));
      if (x >= 1) {
        this.regard.copier(vers);
        this.vol = null;
      }
      return this.vol !== null;
    }
    let reste = this.suivreLaFuite(dt);
    if (Math.abs(this.zoom) > 1e-3) {
      const pas = this.zoom * (1 - Math.exp(-dt / MOLETTE));
      this.regard.zoomer(this.pivot, Math.exp(pas));
      this.zoom -= pas;
      reste = true;
    } else this.zoom = 0;
    if (this.geste === null && Math.hypot(this.elan.azimut, this.elan.site) > 2e-5) {
      this.regard.tourner(this.pivot, this.elan.azimut * dt, this.elan.site * dt);
      const k = Math.exp(-dt / INERTIE);
      this.elan.azimut *= k;
      this.elan.site *= k;
      reste = true;
    }
    return reste;
  }

  private suivreLaFuite(dt: number): boolean {
    const ecart = this.fuite - this.regard.fuite;
    const pas = moinsDAnimations() ? 1 : dt / FUITE;
    this.regard.fuite = Math.abs(ecart) <= pas ? this.fuite : this.regard.fuite + Math.sign(ecart) * pas;
    return this.regard.fuite !== this.fuite;
  }

  private arreter(): void {
    this.vol = null;
    this.zoom = 0;
    this.elan.azimut = 0;
    this.elan.site = 0;
  }

  private position(e: MouseEvent): { x: number; y: number } {
    const r = this.dom.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  /**
   * Prend le point visé pour pivot, et la vue s'accorde à sa profondeur. Dans le
   * vide, on tourne autour du bâtiment, mais on zoome bien sous le pointeur.
   */
  private saisir(x: number, y: number, tourne = false): void {
    this.arreter();
    let p = this.r.viser(x, y);
    if (!p) {
      const { clientWidth: l, clientHeight: h } = this.dom;
      p = this.r.centre();
      if (!tourne) p = this.regard.sous((2 * x) / l - 1, 1 - (2 * y) / h, l / h, p);
    }
    this.pivot = p;
    this.regard.jalonner(p);
    this.r.surGeste(tourne);
  }

  private readonly surAppui = (e: PointerEvent): void => {
    const p = this.position(e);
    this.doigts.set(e.pointerId, p);
    this.depart = p;
    this.cede = false;
    this.arreter();
    if (this.doigts.size === 2) {
      const m = this.milieu();
      this.saisir(m.x, m.y);
      this.geste = 'glisser';
    }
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
      this.glisser(m1.x - m0.x, m1.y - m0.y);
      if (l0 > 0 && l1 > 0) this.regard.zoomer(this.pivot, l0 / l1);
      this.r.surChangement();
      return;
    }
    if (!this.geste) {
      if (this.cede || Math.hypot(p.x - this.depart.x, p.y - this.depart.y) <= GLISSE) return;
      const geste = (this.r.geste ?? gesteOrdinaire)(e);
      if (!geste) {
        this.cede = true;
        return;
      }
      this.saisir(this.depart.x, this.depart.y, geste === 'tourner');
      this.geste = geste;
      this.dom.setPointerCapture(e.pointerId);
      this.dom.style.cursor = geste === 'glisser' ? 'move' : 'grabbing';
    }
    const [dx, dy] = [p.x - avant.x, p.y - avant.y];
    this.doigts.set(e.pointerId, p);
    if (this.geste === 'glisser') this.glisser(dx, dy);
    else {
      const [a, s] = [-dx * ROTATION, dy * ROTATION];
      this.regard.tourner(this.pivot, a, s);
      const dt = Math.max(1, e.timeStamp - this.elan.t);
      this.elan.azimut += (a / dt - this.elan.azimut) * 0.5;
      this.elan.site += (s / dt - this.elan.site) * 0.5;
      this.elan.t = e.timeStamp;
    }
    this.r.surChangement();
  };

  private readonly surLacher = (e: PointerEvent): void => {
    this.doigts.delete(e.pointerId);
    if (this.dom.hasPointerCapture(e.pointerId)) this.dom.releasePointerCapture(e.pointerId);
    if (this.doigts.size > 0) {
      // Un doigt levé sur deux : l'autre reprend la main sans à-coup.
      this.geste = null;
      this.depart = [...this.doigts.values()][0] as { x: number; y: number };
      return;
    }
    // Un geste arrêté avant d'être lâché n'a plus d'élan.
    const fige = e.timeStamp - this.elan.t > 60 || moinsDAnimations();
    if (this.geste !== 'tourner' || fige) this.arreter();
    if (this.geste) this.dom.style.cursor = '';
    this.geste = null;
    this.r.surChangement();
  };

  private readonly surMolette = (e: WheelEvent): void => {
    e.preventDefault();
    const { x, y } = this.position(e);
    const unite = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
    // Un pincement de pavé tactile arrive comme une molette, à petits pas.
    const pas = THREE.MathUtils.clamp(e.deltaY * unite * (e.ctrlKey ? 0.01 : 0.0016), -0.6, 0.6);
    if (this.zoom === 0) this.saisir(x, y);
    this.zoom = THREE.MathUtils.clamp(this.zoom + pas, -2.5, 2.5);
    if (moinsDAnimations()) {
      this.regard.zoomer(this.pivot, Math.exp(this.zoom));
      this.zoom = 0;
    }
    this.r.surChangement();
  };

  private readonly surTouche = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tour = Math.PI / 24;
    const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key] ?? [0, 0];
    const zoom = { '+': 0.8, '=': 0.8, '-': 1.25 }[e.key];
    if (!dx && !dy && !zoom) return;
    e.preventDefault();
    const { clientWidth: l, clientHeight: h } = this.dom;
    this.saisir(l / 2, h / 2, !zoom && !e.shiftKey);
    if (zoom) this.regard.zoomer(this.pivot, zoom);
    else if (e.shiftKey) this.glisser(-(dx as number) * 40, (dy as number) * 40);
    else this.regard.tourner(this.pivot, (dx as number) * tour, (dy as number) * tour);
    this.r.surChangement();
  };

  private glisser(dx: number, dy: number): void {
    const m = this.regard.maille(this.pivot, this.dom.clientHeight);
    this.regard.glisser(dx * m, -dy * m);
  }

  private milieu(): { x: number; y: number } {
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
    d.removeEventListener('contextmenu', empecher);
    d.removeEventListener('keydown', this.surTouche);
  }
}

const empecher = (e: Event): void => e.preventDefault();

const moinsDAnimations = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
