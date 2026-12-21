import * as THREE from 'three';
import type { StructuralModel } from '../core/build/types';
import { changeDEchelle, distanceDeCadrage } from './cadrage';
import { Calque, projection } from './calque';
import type { ColorMode } from './colorMaps';
import { Cueillette, type Touche } from './cueillette';
import { fixationsDe } from './geometrie/boulon';
import type { Plan } from './geometrie/tranche';
import { emprise, Moteur, type Theme } from './gpu/moteur';
import { ETAT, type Etat } from './gpu/table';
import { accrocher, Metre, type Mesure } from './metre';
import { GLISSE, Navigation } from './navigation';
import { piecesDuModele, type PieceVue } from './pieces';
import { CHAMP, Regard } from './regard';
import { Rythme } from './rythme';

/** Vues normalisées du dessinateur. */
export type StandardView = 'iso' | 'face' | 'cote' | 'dessus' | 'arriere';

/** Direction de l'œil, vue du bâtiment. */
const DIRECTIONS: Record<StandardView, readonly [number, number, number]> = {
  iso: [0.8, -0.8, 0.6],
  face: [0, -1, 0],
  arriere: [0, 1, 0],
  cote: [-1, 0, 0],
  dessus: [0, 0, 1],
};

/** Coupe dynamique : un plan qui rabote la scène pour voir l'intérieur. */
export interface ClipConfig {
  readonly axis: 'x' | 'y' | 'z';
  /** Position du plan en mm dans le repère du modèle. */
  readonly position: number;
  readonly flipped: boolean;
}

export interface SceneOptions {
  onSelect(id: string | null): void;
  /** Dernière mesure faite, ou `null` quand elles sont effacées. */
  onMeasure(mesure: Mesure | null): void;
  /** Pièce survolée, et position du pointeur dans la vue (px). */
  onHover(id: string | null, x: number, y: number): void;
}

/** Rayon de rattrapage du pointeur (px) : une tige de douze se saisit de loin. */
const RATTRAPAGE = 5;

/**
 * Scène 3D impérative.
 *
 * Volontairement hors de React, qui ne fait qu'instancier cette classe et lui
 * pousser des ordres. Elle tient ensemble le moteur qui dessine, la navigation qui
 * déplace l'œil et la cueillette qui désigne les pièces ; chacun ignore les autres.
 */
export class SteelScene {
  private readonly moteur = new Moteur();
  private readonly nav: Navigation;
  private readonly cueillette = new Cueillette();
  private readonly calque = new Calque();
  private readonly metre = new Metre();
  private readonly rythme: Rythme;
  private readonly observateur: ResizeObserver;
  private readonly cameras = {
    perspective: new THREE.PerspectiveCamera(CHAMP, 1, 100, 500_000),
    parallele: new THREE.OrthographicCamera(),
  };
  private readonly taille = { l: 1, h: 1 };

  private pieces: readonly PieceVue[] = [];
  /** Rang d'une pièce du modèle dans la liste, par son identifiant. */
  private rangs = new Map<string, number>();
  private colorMode: ColorMode = 'realiste';
  /** Taux de travail par repère, pour le mode de coloration « taux ». */
  private taux: ReadonlyMap<string, number> | null = null;
  private selection: string | null = null;
  private survol: string | null = null;
  private masques: ReadonlySet<string> = new Set();
  private isole: ReadonlySet<string> | null = null;
  private modeMesure = false;
  /** Le cadrage initial appartient à la scène, pas au composant qui l'affiche :
   *  React peut la monter, la démonter et la remonter sans qu'on perde la vue. */
  private cadre = false;
  /**
   * Vue normalisée affichée, tant que l'utilisateur n'a pas bougé la caméra.
   * Elle est REFAITE quand la case change de forme : sans cela, un bâtiment
   * cadré dans une fenêtre large se retrouvait coupé dès qu'on la rétrécissait.
   */
  private vueCourante: StandardView | null = null;

  constructor(
    private readonly conteneur: HTMLElement,
    private readonly options: SceneOptions,
  ) {
    const dom = this.moteur.renderer.domElement;
    // La vue se pilote aussi au clavier, une fois qu'elle l'a reçu.
    dom.tabIndex = 0;
    dom.setAttribute('role', 'img');
    dom.setAttribute('aria-label', 'Modèle 3D de la charpente. Flèches pour tourner, plus et moins pour zoomer.');
    conteneur.append(dom, this.calque.toile);
    conteneur.classList.add('hote-3d');

    this.nav = new Navigation(dom, {
      viser: (x, y) => this.viser(x, y)?.point ?? null,
      centre: () => (this.moteur.boite.isEmpty() ? this.nav.regard.cible.clone() : this.moteur.boite.getCenter(new THREE.Vector3())),
      surChangement: () => this.rythme.demander(),
      surGeste: () => {
        this.vueCourante = null;
        this.survoler(null, 0, 0);
      },
    });
    this.rythme = new Rythme({
      avancer: (t) => this.nav.avancer(t),
      dessiner: () => {
        this.regler();
        this.moteur.dessiner(this.camera, this.nav.regard.cible);
        this.finir();
      },
      commencer: () => this.moteur.commencerAffinage(),
      affiner: () => {
        const fini = this.moteur.affiner(this.camera);
        this.moteur.presenter();
        this.finir();
        return fini;
      },
      presenter: () => {
        this.moteur.presenter();
        this.finir();
      },
    });

    this.observateur = new ResizeObserver(() => this.redimensionner());
    this.observateur.observe(conteneur);
    this.redimensionner();

    dom.addEventListener('pointerdown', this.surAppui);
    dom.addEventListener('pointerup', this.surClic);
    dom.addEventListener('dblclick', this.surDoubleClic);
    dom.addEventListener('pointermove', this.surDeplacement);
    dom.addEventListener('pointerleave', this.surSortie);
  }

  get renderer(): THREE.WebGLRenderer {
    return this.moteur.renderer;
  }

  /** Repères posés par-dessus l'image par les outils d'édition. */
  get scene(): THREE.Scene {
    return this.moteur.surcouche;
  }

  get camera(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.nav.regard.parallele ? this.cameras.parallele : this.cameras.perspective;
  }

  /** Redessine ce qui est posé par-dessus l'image. */
  demanderRendu(): void {
    this.rythme.demanderCalque();
  }

  /** Règle la caméra sur le regard, juste avant de dessiner. */
  private regler(): void {
    this.nav.regard.regler(this.camera, this.taille.l / this.taille.h, this.moteur.boite, this.moteur.portee);
  }

  private finir(): void {
    this.moteur.surcoucher(this.camera);
    const { l, h } = this.taille;
    this.calque.peindre(this.metre.utile, (ctx) => this.metre.peindre(ctx, projection(this.camera, l, h)));
  }

  /* ---------------- Modèle ---------------- */

  setModel(model: StructuralModel): void {
    this.pieces = piecesDuModele(model);
    this.rangs = new Map(this.pieces.flatMap((p, k) => (p.famille === 'cordon' ? [] : [[p.id, k] as const])));
    const avant = this.moteur.boite.clone();
    this.moteur.poser(this.pieces, fixationsDe(model));
    this.cueillette.poser(this.pieces);
    this.survol = null;
    this.reteindre();
    this.appliquerVisibilite();

    const { boite } = this.moteur;
    if (!this.cadre && !boite.isEmpty()) {
      this.setView('iso', true);
      this.cadre = true;
    } else if (changeDEchelle(avant, boite)) {
      // Recadré sur le nouvel ouvrage, sous le même angle de vue.
      if (this.vueCourante) this.setView(this.vueCourante);
      else this.nav.allerVers(this.regardSurTout(this.nav.regard.axes().vers));
    }
  }

  /* ---------------- Affichage ---------------- */

  /**
   * Change le mode de lecture des couleurs. On REteint, on ne rebâtit pas : les
   * géométries ne dépendent pas de la couleur.
   */
  setColorMode(mode: ColorMode, taux: ReadonlyMap<string, number> | null = null): void {
    this.colorMode = mode;
    this.taux = taux;
    this.reteindre();
  }

  private reteindre(): void {
    this.pieces.forEach((p, k) => this.moteur.teinter(k, p.aspect(this.colorMode, this.taux)));
    this.rythme.demander();
  }

  setHidden(ids: ReadonlySet<string>): void {
    this.masques = new Set(ids);
    this.appliquerVisibilite();
  }

  /** N'isole pas en effaçant le reste, mais en l'estompant : on garde ses repères. */
  setIsolated(ids: ReadonlySet<string> | null): void {
    this.isole = ids;
    this.appliquerVisibilite();
  }

  setSelected(id: string | null): void {
    this.selection = id;
    this.pieces.forEach((p, k) => this.moteur.allumer(k, id !== null && p.id === id && p.famille !== 'cordon' ? 1 : 0));
    this.entourer();
    this.rythme.demander();
  }

  setGridVisible(visible: boolean): void {
    this.moteur.montrerGrille(visible);
    this.rythme.demander();
  }

  /** Teintes du décor, lues dans les jetons CSS : le thème ne se définit qu'à un endroit. */
  habiller(theme: Theme): void {
    this.moteur.habiller(theme);
    this.rythme.demander();
  }

  setEdgesVisible(visible: boolean): void {
    this.moteur.montrerAretes(visible);
    this.rythme.demander();
  }

  /** Projection parallèle, sans fuite : les longueurs se comparent à l'œil. */
  setParallel(oui: boolean): void {
    if (this.nav.regard.parallele === oui) return;
    this.nav.regard.parallele = oui;
    this.rythme.demander();
  }

  private etatDe(id: string): Etat {
    if (this.masques.has(id)) return ETAT.cache;
    return this.isole === null || this.isole.has(id) ? ETAT.opaque : ETAT.fantome;
  }

  private appliquerVisibilite(): void {
    const suivre = (ids: readonly string[]): Etat =>
      ids.some((id) => this.etatDe(id) === ETAT.opaque) ? ETAT.opaque : ETAT.cache;
    const etats = this.pieces.map((p) => (p.suit.length > 0 ? suivre(p.suit) : this.etatDe(p.id)));
    etats.forEach((e, k) => this.moteur.montrer(k, e));
    this.moteur.montrerFixations((f) => suivre(f.pieces));
    this.moteur.estomper(etats.includes(ETAT.fantome));
    this.cueillette.filtrer((k) => etats[k] === ETAT.opaque && this.pieces[k]?.famille !== 'cordon');
    this.setSelected(this.selection);
  }

  private entourer(): void {
    const rang = (id: string | null): number | null => (id === null ? null : (this.rangs.get(id) ?? null));
    this.moteur.marquer(rang(this.selection), rang(this.survol));
  }

  /* ---------------- Coupe dynamique ---------------- */

  setClip(config: ClipConfig | null): void {
    let plan: Plan | null = null;
    if (config) {
      const s = config.flipped ? -1 : 1;
      const sur = (axe: 'x' | 'y' | 'z'): number => (config.axis === axe ? s : 0);
      plan = { n: { x: sur('x'), y: sur('y'), z: sur('z') }, d: s * config.position };
    }
    this.moteur.couper(plan);
    this.cueillette.couper(plan);
    this.rythme.demander();
  }

  /** Étendue du modèle selon un axe, pour borner le curseur de coupe. */
  extent(axis: 'x' | 'y' | 'z'): { min: number; max: number } {
    const { boite } = this.moteur;
    if (boite.isEmpty()) return { min: 0, max: 1 };
    return { min: boite.min[axis], max: boite.max[axis] };
  }

  /* ---------------- Vues et cadrage ---------------- */

  /** Regard qui prend tout le bâtiment, depuis une direction. */
  private regardSurTout(vers: THREE.Vector3): Regard {
    const { boite } = this.moteur;
    const r = new Regard().copier(this.nav.regard);
    r.orienter(vers);
    if (boite.isEmpty()) return r;
    boite.getCenter(r.cible);
    r.distance = distanceDeCadrage(boite, vers, r.axes().haut, CHAMP, this.taille.l / this.taille.h, 1.08, r.parallele);
    return r;
  }

  setView(vue: StandardView, saut = false): void {
    this.nav.allerVers(this.regardSurTout(new THREE.Vector3(...DIRECTIONS[vue]).normalize()), saut);
    this.vueCourante = vue;
  }

  recadrer(): void {
    this.setView('iso');
  }

  /**
   * Cadre la vue sur une pièce, assez près pour lire son assemblage.
   *
   * ⚠ Sans cela, un nœud de portique est inatteignable : il faut viser à la
   * molette une jonction large de trente centimètres dans un bâtiment de trente
   * mètres, et on passe à côté vingt fois de suite.
   */
  cadrerSur(id: string): boolean {
    const piece = this.pieces[this.rangs.get(id) ?? -1];
    if (!piece) return false;
    const boite = emprise(piece);
    // Une barre de dix mètres cadrée sur toute sa longueur ne montre rien de son
    // assemblage : on borne la distance pour rester à l'échelle d'un nœud.
    const taille = boite.getSize(new THREE.Vector3()).length();
    this.cadrerSurPoint(boite.getCenter(new THREE.Vector3()), THREE.MathUtils.clamp(taille * 1.4, 900, 6000));
    return true;
  }

  /** Amène la vue à `distance` d'un point, sans changer l'angle de vue. */
  cadrerSurPoint(point: THREE.Vector3, distance: number): void {
    const r = new Regard().copier(this.nav.regard);
    r.cible.copy(point);
    r.distance = distance;
    this.vueCourante = null;
    this.nav.allerVers(r);
  }

  /* ---------------- Mesure ---------------- */

  setMeasureMode(actif: boolean): void {
    this.modeMesure = actif;
    this.moteur.renderer.domElement.style.cursor = actif ? 'crosshair' : '';
    if (actif) this.survoler(null, 0, 0);
    else this.effacerMesures();
  }

  effacerMesures(): void {
    this.metre.effacer();
    this.options.onMeasure(null);
    this.rythme.demanderCalque();
  }

  /** Point de mesure sous le pointeur, accroché à ce qui l'entoure. */
  private accroche(x: number, y: number): ReturnType<typeof accrocher> | null {
    const t = this.viser(x, y);
    const piece = t && this.pieces[t.rang];
    if (!piece) return null;
    const { l, h } = this.taille;
    const vers = projection(this.camera, l, h);
    const voit = (p: THREE.Vector3): boolean => {
      const e = vers(p);
      if (!e) return false;
      const r = this.rayon(e.x, e.y);
      const d = p.clone().sub(r.origin).dot(r.direction);
      return this.cueillette.toucher(r, d - 2) === null;
    };
    return accrocher(piece, t, { x, y }, vers, voit);
  }

  /* ---------------- Image à emporter ---------------- */

  /**
   * La vue telle qu'elle est, affinée jusqu'au bout et cotes comprises, à la
   * largeur voulue. Elle ne dépend pas de l'écran : on l'imprime ou on la joint à
   * un devis.
   */
  async image(largeur: number, passes?: number): Promise<HTMLCanvasElement> {
    const { l, h } = this.taille;
    const hauteur = Math.round((largeur * h) / l);
    const camera = this.camera.clone();
    this.nav.regard.regler(camera, l / h, this.moteur.boite, this.moteur.portee);
    const pixels = await this.moteur.photographier(camera, largeur, hauteur, () => new Promise((r) => setTimeout(r)), passes);
    const toile = document.createElement('canvas');
    toile.width = largeur;
    toile.height = hauteur;
    const ctx = toile.getContext('2d');
    if (!ctx) throw new Error('Image 3D : ce navigateur ne donne pas de toile de dessin.');
    ctx.putImageData(pixels, 0, 0);
    ctx.scale(largeur / l, largeur / l);
    this.metre.peindre(ctx, projection(camera, l, h));
    return toile;
  }

  /* ---------------- Interaction ---------------- */

  private rayon(x: number, y: number): THREE.Ray {
    const { l, h } = this.taille;
    return this.nav.regard.rayon((2 * x) / l - 1, 1 - (2 * y) / h, l / h);
  }

  private viser(x: number, y: number): Touche | null {
    return this.cueillette.viser((dx, dy) => this.rayon(x + dx, y + dy), RATTRAPAGE);
  }

  private position(e: MouseEvent): { x: number; y: number } {
    const r = this.moteur.renderer.domElement.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private depart: { x: number; y: number } | null = null;

  private readonly surAppui = (e: PointerEvent): void => {
    this.depart = e.button === 0 && e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
  };

  private readonly surClic = (e: PointerEvent): void => {
    const d = this.depart;
    this.depart = null;
    // Un glissé fait tourner la scène : ce n'est pas une sélection.
    if (!d || e.button !== 0 || Math.hypot(e.clientX - d.x, e.clientY - d.y) > GLISSE) return;
    const { x, y } = this.position(e);
    if (this.modeMesure) {
      const p = this.accroche(x, y);
      const m = p && this.metre.poser(p);
      if (m) this.options.onMeasure(m);
      this.rythme.demanderCalque();
      return;
    }
    const t = this.viser(x, y);
    this.options.onSelect(t ? (this.pieces[t.rang]?.id ?? null) : null);
  };

  /**
   * Double-clic : on cadre sur le POINT visé, pas sur la pièce.
   *
   * ⚠ La différence est décisive. Cadrer une panne de six mètres place la vue à
   * six mètres, et une tête de boulon y fait deux pixels. Ce qu'on veut voir, c'est
   * le NŒUD : il est sous le curseur, et à un mètre on distingue les boulons, les
   * pinces et l'ordre d'empilage des tôles.
   */
  private readonly surDoubleClic = (e: MouseEvent): void => {
    if (this.modeMesure) return;
    const { x, y } = this.position(e);
    const t = this.viser(x, y);
    if (!t) return;
    this.options.onSelect(this.pieces[t.rang]?.id ?? null);
    this.cadrerSurPoint(t.point, 1200);
  };

  private readonly surDeplacement = (e: PointerEvent): void => {
    if (this.nav.occupee || e.pointerType === 'touch') return;
    const { x, y } = this.position(e);
    if (this.modeMesure) {
      this.metre.viser(this.accroche(x, y));
      this.rythme.demanderCalque();
      return;
    }
    const t = this.viser(x, y);
    this.survoler(t ? (this.pieces[t.rang]?.id ?? null) : null, x, y);
  };

  private readonly surSortie = (): void => {
    this.metre.viser(null);
    this.survoler(null, 0, 0);
    this.rythme.demanderCalque();
  };

  private survoler(id: string | null, x: number, y: number): void {
    if (id === null && this.survol === null) return;
    this.options.onHover(id, x, y);
    if (id === this.survol) return;
    this.survol = id;
    this.moteur.renderer.domElement.style.cursor = id ? 'pointer' : '';
    this.entourer();
    this.rythme.demanderCalque();
  }

  private redimensionner(): void {
    const { clientWidth: l, clientHeight: h } = this.conteneur;
    if (l === 0 || h === 0) return;
    this.taille.l = l;
    this.taille.h = h;
    const densite = Math.min(2, window.devicePixelRatio);
    this.moteur.dimensionner(l, h, densite);
    this.calque.dimensionner(l, h, densite);
    if (this.vueCourante) this.setView(this.vueCourante, true);
    // Redimensionner le canevas l'efface : il faut redessiner aussitôt.
    this.rythme.demander();
  }

  dispose(): void {
    this.rythme.arreter();
    this.observateur.disconnect();
    this.nav.dispose();
    const dom = this.moteur.renderer.domElement;
    dom.removeEventListener('pointerdown', this.surAppui);
    dom.removeEventListener('pointerup', this.surClic);
    dom.removeEventListener('dblclick', this.surDoubleClic);
    dom.removeEventListener('pointermove', this.surDeplacement);
    dom.removeEventListener('pointerleave', this.surSortie);
    this.moteur.dispose();
    dom.remove();
    this.calque.toile.remove();
    this.conteneur.classList.remove('hote-3d');
  }
}
