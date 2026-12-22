import * as THREE from 'three';
import type { StructuralModel } from '../core/build/types';
import type { TauxDUnePiece } from '../core/checks/types';
import { etatDePiece, etatQuiSuit, TOUT_VOIR, type Affichage } from './affichage';
import { changeDEchelle } from './cadrage';
import { Calque, projection, tracerTous, type Traceur } from './calque';
import type { ColorMode } from './colorMaps';
import { planDe, type ClipConfig } from './coupe';
import { Cueillette, type Touche } from './cueillette';
import { DIRECTIONS, vueDEnsemble, type Direction, type StandardView } from './ensemble';
import { TraceDesFiles, type Files } from './files';
import { fixationsDe } from './geometrie/boulon';
import { emprise, Moteur, type Theme } from './gpu/moteur';
import { ETAT } from './gpu/table';
import { accrocher, Metre, type Mesure, type PointMesure } from './metre';
import { Navigation } from './navigation';
import { piecesDuModele, type PieceVue } from './pieces';
import { Pointeur } from './pointeur';
import { Regard, type Axes } from './regard';
import { Rythme } from './rythme';

export interface SceneOptions {
  onSelect?(id: string | null): void;
  /** Dernière mesure faite, ou `null` quand elles sont effacées. */
  onMeasure?(mesure: Mesure | null): void;
  /** Pièce survolée, et position du pointeur dans la vue (px). */
  onHover?(id: string | null, x: number, y: number): void;
  /** L'œil a bougé : ses axes, et s'il voit en perspective. */
  onRegard?(axes: Axes, parallele: boolean): void;
  /** Place prise par les commandes au coin supérieur droit (px) : on ne cadre pas dessous. */
  readonly coin?: { readonly l: number; readonly h: number };
}

/** Rayon de rattrapage du pointeur (px) : une tige de douze se saisit de loin. */
const RATTRAPAGE = 5;
/** Au-delà d'un écran 4K, affiner coûte des centaines de mégaoctets pour rien qui se voie. */
const PIXELS_MAX = 9e6;

/** Rend la main au navigateur, le temps d'une réponse à l'écran. */
const souffler = (): Promise<void> => new Promise((r) => setTimeout(r));

/**
 * Scène 3D impérative.
 *
 * Volontairement hors de React, qui ne fait qu'instancier cette classe et lui
 * pousser des ordres. Elle tient ensemble le moteur qui dessine, la navigation qui
 * déplace l'œil et la cueillette qui désigne les pièces ; chacun ignore les autres.
 */
export class SteelScene {
  private readonly moteur = new Moteur(() => this.rythme.demander());
  private readonly nav: Navigation;
  private readonly cueillette = new Cueillette();
  private readonly calque = new Calque();
  private readonly metre = new Metre();
  private readonly files = new TraceDesFiles(this.moteur.boite);
  private readonly traceurs: Traceur[] = [this.files, this.metre];
  private readonly rythme: Rythme;
  private readonly pointeur: Pointeur;
  private readonly observateur: ResizeObserver;
  private readonly cameras = {
    perspective: new THREE.PerspectiveCamera(),
    parallele: new THREE.OrthographicCamera(),
  };
  private readonly taille = { l: 1, h: 1 };

  private pieces: readonly PieceVue[] = [];
  /** Rang d'une pièce du modèle dans la liste, par son identifiant. */
  private rangs = new Map<string, number>();
  private colorMode: ColorMode = 'realiste';
  /** Taux de travail des pièces, pour le mode de coloration « taux ». */
  private taux: TauxDUnePiece | null = null;
  private selection: string | null = null;
  private survol: string | null = null;
  private affichage: Affichage = TOUT_VOIR;
  private modeMesure = false;
  /** Le cadrage initial appartient à la scène, pas au composant qui l'affiche :
   *  React peut la monter, la démonter et la remonter sans qu'on perde la vue. */
  private cadre = false;
  /**
   * Direction de la vue d'ensemble affichée, tant que l'utilisateur n'a pas bougé
   * la caméra. Elle est REFAITE quand la case change de forme : sans cela, un
   * bâtiment cadré dans une fenêtre large se retrouvait coupé dès qu'on la
   * rétrécissait.
   */
  private ensemble: Direction | null = null;
  /** L'utilisateur a demandé une vue sans perspective. */
  private sansFuite = false;

  constructor(
    private readonly conteneur: HTMLElement,
    private readonly options: SceneOptions = {},
  ) {
    const dom = this.dom;
    // La vue se pilote aussi au clavier, une fois qu'elle l'a reçu.
    dom.tabIndex = 0;
    dom.setAttribute('role', 'img');
    dom.setAttribute('aria-label', 'Modèle 3D de la charpente. Flèches pour tourner, plus et moins pour zoomer.');
    conteneur.append(dom, this.calque.toile);
    conteneur.classList.add('hote-3d');

    this.nav = new Navigation(dom, {
      viser: (x, y) => this.viser(x, y)?.point ?? null,
      centre: () => this.centre(),
      surChangement: () => this.rythme.demander(),
      surGeste: (tourne) => this.prendreEnMain(tourne),
    });
    this.rythme = new Rythme({
      avancer: (t) => this.nav.avancer(t),
      dessiner: () => {
        this.regler();
        this.moteur.dessiner(this.camera, this.nav.regard.cible);
        this.options.onRegard?.(this.nav.regard.axes(), this.nav.regard.parallele);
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
    }, this.moteur.affinable);
    this.pointeur = new Pointeur(dom, {
      occupe: () => this.nav.occupee,
      clic: (x, y) => this.cliquer(x, y),
      doubleClic: (x, y) => this.approcher(x, y),
      survol: (x, y) => this.pointer(x, y),
      sortie: () => {
        this.metre.viser(null);
        this.survoler(null, 0, 0);
        this.rythme.demanderCalque();
      },
    });

    this.observateur = new ResizeObserver(() => this.redimensionner());
    this.observateur.observe(conteneur);
    this.redimensionner();
  }

  get dom(): HTMLCanvasElement {
    return this.moteur.renderer.domElement;
  }

  get camera(): THREE.PerspectiveCamera | THREE.OrthographicCamera {
    return this.nav.regard.parallele ? this.cameras.parallele : this.cameras.perspective;
  }

  /** Un outil trace par-dessus la vue ; rend de quoi l'en retirer. */
  ajouterTraceur(t: Traceur): () => void {
    this.traceurs.push(t);
    return () => {
      this.traceurs.splice(this.traceurs.indexOf(t), 1);
      this.rythme.demanderCalque();
    };
  }

  /** Ce qui est tracé par-dessus l'image a changé. */
  demanderCalque(): void {
    this.rythme.demanderCalque();
  }

  private centre(): THREE.Vector3 {
    const { boite } = this.moteur;
    return boite.isEmpty() ? this.nav.regard.cible.clone() : boite.getCenter(new THREE.Vector3());
  }

  /** Règle la caméra sur le regard, juste avant de dessiner. */
  private regler(camera = this.camera): void {
    this.nav.regard.regler(camera, this.taille.l / this.taille.h, this.moteur.boite, this.moteur.portee);
  }

  private finir(): void {
    this.moteur.surligner(this.camera);
    this.calque.peindre(this.traceurs, this.camera);
  }

  /* ---------------- Modèle ---------------- */

  /**
   * Pose le bâtiment. `files` : ses portiques et ses longs pans, à nommer au sol ;
   * `habillage` : sa couverture et son bardage, quand on les montre.
   */
  setModel(model: StructuralModel, files: Files | null = null, habillage: readonly PieceVue[] = []): void {
    this.files.files = files;
    this.pieces = [...piecesDuModele(model), ...habillage];
    this.rangs = new Map(this.pieces.flatMap((p, k) => (p.suit.length > 0 ? [] : [[p.id, k] as const])));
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
      const { x, y, z } = this.nav.regard.axes().vers;
      this.vuDepuis(this.ensemble ?? [x, y, z]);
    }
  }

  /* ---------------- Affichage ---------------- */

  /**
   * Change le mode de lecture des couleurs. On REteint, on ne rebâtit pas : les
   * géométries ne dépendent pas de la couleur.
   */
  setColorMode(mode: ColorMode, taux: TauxDUnePiece | null = null): void {
    this.colorMode = mode;
    this.taux = taux;
    this.reteindre();
  }

  private reteindre(): void {
    this.pieces.forEach((p, k) => this.moteur.teinter(k, p.aspect(this.colorMode, this.taux)));
    this.rythme.demander();
  }

  /** Règle ce qu'on veut voir : pièces masquées, repère isolé, enveloppe transparente. */
  montrer(a: Partial<Affichage>): void {
    this.affichage = { ...this.affichage, ...a };
    this.appliquerVisibilite();
  }

  setSelected(id: string | null): void {
    this.selection = id;
    const rang = id === null ? undefined : this.rangs.get(id);
    this.pieces.forEach((_, k) => this.moteur.allumer(k, k === rang ? 1 : 0));
    this.entourer();
    this.rythme.demander();
  }

  /** Grille du sol, et files du bâtiment. */
  setGridVisible(visible: boolean): void {
    this.moteur.montrerGrille(visible);
    this.files.visible = visible;
    this.rythme.demander();
  }

  /** Teintes du décor, lues dans les jetons CSS : le thème ne se définit qu'à un endroit. */
  habiller(theme: Theme): void {
    this.moteur.habiller(theme);
    this.files.teintes = { trait: theme.grilleMajeure, texte: theme.texte, fond: theme.fondHaut };
    this.rythme.demander();
  }

  setEdgesVisible(visible: boolean): void {
    this.moteur.montrerAretes(visible);
    this.rythme.demander();
  }

  /** Projection parallèle, sans fuite : les longueurs se comparent à l'œil. */
  setParallel(oui: boolean): void {
    this.sansFuite = oui;
    this.nav.fuir(!oui);
  }

  private appliquerVisibilite(): void {
    const etats = this.pieces.map((p) => etatDePiece(p, this.affichage));
    this.moteur.montrer(etats, (f) => etatQuiSuit(f.pieces, this.affichage));
    // On désigne une pièce, jamais ce qui la suit : cordon ou façonné.
    this.cueillette.filtrer((k) => etats[k] === ETAT.opaque && this.pieces[k]?.suit.length === 0);
    this.setSelected(this.selection);
  }

  private entourer(): void {
    const rang = (id: string | null): number | null => (id === null ? null : (this.rangs.get(id) ?? null));
    this.moteur.marquer(rang(this.selection), rang(this.survol));
  }

  /* ---------------- Coupe dynamique ---------------- */

  setClip(config: ClipConfig | null): void {
    const plan = config && planDe(config);
    this.moteur.couper(plan);
    this.cueillette.couper(plan);
    this.rythme.demander();
  }

  /** Coupe au milieu du bâtiment, qui retire la moitié d'où l'on regarde. */
  coupeDevant(axis: ClipConfig['axis']): ClipConfig {
    const { min, max } = this.extent(axis);
    return { axis, position: (min + max) / 2, flipped: this.nav.regard.axes().vers[axis] < 0 };
  }

  /** Étendue du modèle selon un axe, pour borner le curseur de coupe. */
  extent(axis: 'x' | 'y' | 'z'): { min: number; max: number } {
    const { boite } = this.moteur;
    if (boite.isEmpty()) return { min: 0, max: 1 };
    return { min: boite.min[axis], max: boite.max[axis] };
  }

  /* ---------------- Vues et cadrage ---------------- */

  /** Montre tout le bâtiment, et ses files, vu depuis une direction. */
  vuDepuis(direction: Direction, saut = false): void {
    const r = vueDEnsemble(this.nav.regard, direction, this.sansFuite, {
      boite: this.moteur.boite,
      files: this.files.utile ? this.files.files : null,
      taille: this.taille,
      coin: this.options.coin,
    });
    this.nav.allerVers(r, saut);
    this.ensemble = direction;
  }

  setView(vue: StandardView, saut = false): void {
    this.vuDepuis(DIRECTIONS[vue], saut);
  }

  recadrer(): void {
    this.setView('iso');
  }

  /** Tourne autour du bâtiment, d'un glissé de tant de pixels sur le cube de vues. */
  tourner(dx: number, dy: number): void {
    this.prendreEnMain(true);
    this.nav.pousser(this.centre(), dx, dy);
  }

  /** L'utilisateur bouge la vue. Sortie d'une élévation en tournant, elle reprend sa fuite. */
  private prendreEnMain(tourne: boolean): void {
    this.ensemble = null;
    if (tourne) this.nav.fuir(!this.sansFuite);
    this.survoler(null, 0, 0);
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
    if (piece.famille === 'enveloppe') {
      // Un pan se regarde de face, avec le bâtiment qu'il ferme.
      const { x, y, z } = piece.pose.x;
      this.vuDepuis([x, y, z]);
      return true;
    }
    const boite = emprise(piece);
    // Une barre de dix mètres cadrée sur toute sa longueur ne montre rien de son
    // assemblage : on borne la distance pour rester à l'échelle d'un nœud.
    const taille = boite.getSize(new THREE.Vector3()).length();
    this.cadrerSurPoint(boite.getCenter(new THREE.Vector3()), THREE.MathUtils.clamp(taille * 1.9, 1200, 8000));
    return true;
  }

  /** Amène la vue à `distance` d'un point, sans changer l'angle de vue. */
  cadrerSurPoint(point: THREE.Vector3, distance: number): void {
    const r = new Regard().copier(this.nav.regard);
    r.cible.copy(point);
    r.distance = distance;
    this.ensemble = null;
    this.nav.allerVers(r);
  }

  /* ---------------- Mesure ---------------- */

  setMeasureMode(actif: boolean): void {
    this.modeMesure = actif;
    this.dom.style.cursor = actif ? 'crosshair' : '';
    if (actif) this.survoler(null, 0, 0);
    else this.effacerMesures();
  }

  effacerMesures(): void {
    this.metre.effacer();
    this.options.onMeasure?.(null);
    this.rythme.demanderCalque();
  }

  /** Point de mesure sous le pointeur, accroché à ce qui l'entoure. */
  private accroche(x: number, y: number): PointMesure | null {
    const t = this.viser(x, y);
    const piece = t && this.pieces[t.rang];
    if (!piece) return null;
    const vers = projection(this.camera, this.taille.l, this.taille.h);
    const recul = (p: THREE.Vector3): number | null => {
      const e = vers(p);
      if (!e) return null;
      const r = this.nav.regard.tirer(e.x, e.y, this.taille);
      const d = p.clone().sub(r.origin).dot(r.direction);
      return this.cueillette.toucher(r, d - 2) === null ? d : null;
    };
    this.metre.face = this.nav.regard.axeDeFace();
    return accrocher(piece, t, { x, y }, vers, recul);
  }

  /* ---------------- Image à emporter ---------------- */

  /**
   * La vue telle qu'elle est, affinée jusqu'au bout, cotes et files comprises, à la
   * largeur voulue. Elle ne dépend pas de l'écran : on l'imprime ou on la joint à
   * un devis.
   */
  async image(largeur: number, passes?: number): Promise<HTMLCanvasElement> {
    const { l, h } = this.taille;
    const hauteur = Math.round((largeur * h) / l);
    const camera = this.camera.clone();
    this.regler(camera);
    const toile = document.createElement('canvas');
    toile.width = largeur;
    toile.height = hauteur;
    const ctx = toile.getContext('2d');
    if (!ctx) throw new Error('Image 3D : ce navigateur ne donne pas de toile de dessin.');
    if (this.moteur.affinable) {
      ctx.putImageData(await this.moteur.photographier(camera, largeur, hauteur, souffler, passes), 0, 0);
    } else {
      this.moteur.dessiner(camera, this.nav.regard.cible);
      ctx.drawImage(this.dom, 0, 0, largeur, hauteur);
    }
    ctx.scale(largeur / l, largeur / l);
    tracerTous(ctx, this.traceurs, camera, l, h);
    return toile;
  }

  /* ---------------- Pointeur ---------------- */

  private viser(x: number, y: number): Touche | null {
    return this.cueillette.viser((dx, dy) => this.nav.regard.tirer(x + dx, y + dy, this.taille), RATTRAPAGE);
  }

  private cliquer(x: number, y: number): void {
    if (this.modeMesure) {
      const p = this.accroche(x, y);
      const m = p && this.metre.poser(p);
      if (m) this.options.onMeasure?.(m);
      this.rythme.demanderCalque();
      return;
    }
    const t = this.viser(x, y);
    this.options.onSelect?.(t ? (this.pieces[t.rang]?.id ?? null) : null);
  }

  /**
   * Double-clic : on cadre sur le POINT visé, pas sur la pièce.
   *
   * ⚠ La différence est décisive. Cadrer une panne de six mètres place la vue à
   * six mètres, et une tête de boulon y fait deux pixels. Ce qu'on veut voir, c'est
   * le NŒUD : il est sous le curseur, et à un mètre on distingue les boulons, les
   * pinces et l'ordre d'empilage des tôles.
   */
  private approcher(x: number, y: number): void {
    const t = this.modeMesure ? null : this.viser(x, y);
    if (!t) return;
    this.options.onSelect?.(this.pieces[t.rang]?.id ?? null);
    this.cadrerSurPoint(t.point, 1600);
  }

  private pointer(x: number, y: number): void {
    if (this.modeMesure) {
      this.metre.viser(this.accroche(x, y));
      this.rythme.demanderCalque();
      return;
    }
    const t = this.viser(x, y);
    this.survoler(t ? (this.pieces[t.rang]?.id ?? null) : null, x, y);
  }

  private survoler(id: string | null, x: number, y: number): void {
    if (id === null && this.survol === null) return;
    this.options.onHover?.(id, x, y);
    if (id === this.survol) return;
    this.survol = id;
    this.dom.style.cursor = id ? 'pointer' : '';
    this.entourer();
    this.rythme.demanderCalque();
  }

  private redimensionner(): void {
    const { clientWidth: l, clientHeight: h } = this.conteneur;
    if (l === 0 || h === 0) return;
    this.taille.l = l;
    this.taille.h = h;
    const densite = Math.min(2, window.devicePixelRatio);
    this.moteur.dimensionner(l, h, Math.min(densite, Math.sqrt(PIXELS_MAX / (l * h))));
    this.calque.dimensionner(l, h, densite);
    if (this.ensemble) this.vuDepuis(this.ensemble, true);
    // Redimensionner le canevas l'efface : il faut redessiner aussitôt.
    this.rythme.demander();
  }

  dispose(): void {
    this.rythme.arreter();
    this.observateur.disconnect();
    this.pointeur.dispose();
    this.nav.dispose();
    this.moteur.dispose();
    this.dom.remove();
    this.calque.toile.remove();
    this.conteneur.classList.remove('hote-3d');
  }
}
