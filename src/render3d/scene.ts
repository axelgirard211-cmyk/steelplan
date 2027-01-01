import * as THREE from 'three';
import type { StructuralModel } from '../core/build/types';
import type { TauxDUnePiece } from '../core/checks/types';
import { etatDePiece, etatQuiSuit, TOUT_VOIR, type Affichage } from './affichage';
import { cadrer, changeDEchelle, horsDeVue } from './cadrage';
import { Calque, type Traceur } from './calque';
import { Champ } from './champ';
import type { ColorMode } from './colorMaps';
import { planDe, type ClipConfig } from './coupe';
import { DIRECTIONS, vueDEnsemble, type Direction, type StandardView } from './ensemble';
import { poserFiles, solDesFiles, TraceDesFiles, type Files } from './files';
import { fixationsDe } from './geometrie/boulon';
import { Moteur, type Theme } from './gpu/moteur';
import { Metre, type Mesure } from './metre';
import type { Geste } from '../render2d/gestes';
import { Navigation } from './navigation';
import { photographier } from './photo';
import { emprise, piecesDuModele, type PieceVue } from './pieces';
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
  /**
   * Un outil tient le pointeur : la scène ne désigne plus rien d'elle-même, les
   * cordons se choisissent, et c'est lui qui dit quel glissé bouge la vue.
   */
  readonly outil?: { geste(e: PointerEvent): Geste | null };
}

/** Au-delà d'un écran 4K, affiner coûte des centaines de mégaoctets pour rien qui se voie. */
const PIXELS_MAX = 9e6;

/**
 * Scène 3D impérative.
 *
 * Volontairement hors de React, qui ne fait qu'instancier cette classe et lui
 * pousser des ordres. Elle tient ensemble le moteur qui dessine, la navigation qui
 * déplace l'œil et le champ où se désignent les pièces ; chacun ignore les autres.
 */
export class SteelScene {
  private readonly moteur = new Moteur(() => this.rythme.demander());
  private readonly nav: Navigation;
  /** Ce que la vue montre, et ce qui s'y trouve sous le pointeur. */
  readonly champ: Champ;
  private readonly calque = new Calque();
  private readonly metre = new Metre();
  private readonly files = new TraceDesFiles();
  private readonly traceurs: Traceur[] = [this.files, this.metre];
  private readonly rythme: Rythme;
  private readonly pointeur: Pointeur | null;
  private readonly observateur: ResizeObserver;
  private readonly cameras = {
    perspective: new THREE.PerspectiveCamera(),
    parallele: new THREE.OrthographicCamera(),
  };
  private colorMode: ColorMode = 'realiste';
  /** Taux de travail des pièces, pour le mode de coloration « taux ». */
  private taux: TauxDUnePiece | null = null;
  private selection: readonly string[] = [];
  private survol: readonly string[] = [];
  /** Rangs des pièces choisies : les mêmes tant que la sélection et le modèle ne changent pas. */
  private choisies: readonly number[] = [];
  private affichage: Affichage = TOUT_VOIR;
  private modeMesure = false;
  /** Le cadrage initial appartient à la scène, pas au composant qui l'affiche :
   *  React peut la monter, la démonter et la remonter sans qu'on perde la vue. */
  private cadre = false;
  /** Ce que les files du modèle affiché occupent au sol, là où les paramètres les placent. */
  private trame = new THREE.Box3();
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
      viser: (x, y) => this.champ.viser(x, y)?.point ?? null,
      centre: () => this.centre(),
      surChangement: () => this.rythme.demander(),
      surGeste: (tourne) => this.prendreEnMain(tourne),
      ...(options.outil ? { geste: options.outil.geste } : {}),
    });
    this.champ = new Champ(this.nav.regard, options.outil !== undefined);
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
    this.pointeur = options.outil
      ? null
      : new Pointeur(dom, {
          occupe: () => this.nav.occupee,
          clic: (x, y) => this.cliquer(x, y),
          doubleClic: (x, y) => this.approcher(x, y),
          survol: (x, y) => this.pointer(x, y),
          sortie: () => {
            this.metre.viser(null);
            this.survoler([]);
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

  /** La main tourne-t-elle la vue, ou une transition est-elle en cours ? */
  get occupee(): boolean {
    return this.nav.occupee;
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
    const { l, h } = this.champ.taille;
    this.nav.regard.regler(camera, l / h, this.moteur.boite, this.moteur.portee);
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
    const pieces = [...piecesDuModele(model), ...habillage];
    const [avant, trameAvant, perdu] = [this.moteur.boite.clone(), this.trame, this.perdu()];
    this.trame = solDesFiles(files && { x: files.x, y: files.y });
    this.moteur.poser(pieces, fixationsDe(model), solDesFiles(files));
    this.files.posees = files && poserFiles(files, pieces, this.moteur.boite);
    this.champ.poser(pieces);
    this.survol = [];
    this.reteindre();
    this.appliquerVisibilite();

    const { boite } = this.moteur;
    if (!this.cadre && !boite.isEmpty()) {
      this.setView('iso', true);
      this.cadre = true;
    } else if (this.options.outil ? changeDEchelle(trameAvant, this.trame) || (!perdu && this.perdu()) : changeDEchelle(avant, boite)) {
      /*
       * Recadré sur le nouvel ouvrage, sous le même angle de vue. ⚠ À l'édition, seule la trame
       * saisie recadre : effacer un pignon, tracer une barre au loin ou déplacer le bâtiment
       * emportait la vue loin du nœud où l'on travaillait. Sauf s'il en sort tout entier : poussé de
       * quarante mètres, il laissait un écran vide.
       */
      const { x, y, z } = this.nav.regard.axes().vers;
      this.vuDepuis(this.ensemble ?? [x, y, z]);
    }
  }

  /** Rien du bâtiment ne paraît dans la vue. */
  private perdu(): boolean {
    this.regler();
    return horsDeVue(this.moteur.boite, this.camera);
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
    this.champ.pieces.forEach((p, k) => this.moteur.teinter(k, p.aspect(this.colorMode, this.taux)));
    this.rythme.demander();
  }

  /** Règle ce qu'on veut voir : pièces masquées, repère isolé, enveloppe transparente. */
  montrer(a: Partial<Affichage>): void {
    this.affichage = { ...this.affichage, ...a };
    this.appliquerVisibilite();
  }

  setSelected(id: string | null): void {
    this.choisir(id === null ? [] : [id]);
  }

  /** Pièces et soudures choisies. */
  choisir(ids: readonly string[]): void {
    this.selection = ids;
    this.choisies = [...new Set(ids.flatMap((id) => this.champ.rangsDe(id)))];
    const s = new Set(this.choisies);
    this.champ.pieces.forEach((_, k) => this.moteur.allumer(k, s.has(k) ? 1 : 0));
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
    const etats = this.champ.pieces.map((p) => etatDePiece(p, this.affichage));
    this.moteur.montrer(etats, (f) => etatQuiSuit(f.pieces, this.affichage));
    this.champ.montrer(etats);
    this.choisir(this.selection);
  }

  private entourer(): void {
    this.moteur.marquer(this.choisies, this.survol.flatMap((id) => this.champ.rangsDe(id)));
  }

  /* ---------------- Coupe dynamique ---------------- */

  setClip(config: ClipConfig | null): void {
    const plan = config && planDe(config);
    this.moteur.couper(plan);
    this.champ.couper(plan);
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
      files: this.files.utile ? this.files.posees : null,
      taille: this.champ.taille,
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
    this.survoler([]);
  }

  /**
   * Cadre la vue sur une pièce, assez près pour lire son assemblage.
   *
   * ⚠ Sans cela, un nœud de portique est inatteignable : il faut viser à la
   * molette une jonction large de trente centimètres dans un bâtiment de trente
   * mètres, et on passe à côté vingt fois de suite.
   */
  cadrerSur(id: string): boolean {
    const piece = this.champ.piece(id);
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

  /** Cadre un ensemble de points au plus près, sans changer l'angle de vue. */
  cadrerSurPoints(points: readonly THREE.Vector3[]): void {
    const r = new Regard().copier(this.nav.regard);
    cadrer(r, points, this.champ.taille, { gauche: 60, droite: 60, haut: 60, bas: 60 });
    // Un boulon seul se regarde avec ce qu'il serre.
    r.distance = Math.max(r.distance, 700);
    this.ensemble = null;
    this.nav.allerVers(r);
  }

  /* ---------------- Mesure ---------------- */

  setMeasureMode(actif: boolean): void {
    this.modeMesure = actif;
    this.dom.style.cursor = actif ? 'crosshair' : '';
    if (actif) this.survoler([]);
    else this.effacerMesures();
  }

  effacerMesures(): void {
    this.metre.effacer();
    this.options.onMeasure?.(null);
    this.rythme.demanderCalque();
  }

  /* ---------------- Image à emporter ---------------- */

  /** La vue telle qu'elle est, à la largeur voulue (px), pour l'imprimer ou la joindre à un devis. */
  async image(largeur: number, passes?: number): Promise<HTMLCanvasElement> {
    const camera = this.camera.clone();
    this.regler(camera);
    return photographier(this.moteur, camera, this.nav.regard.cible, this.traceurs, this.champ.taille, largeur, passes);
  }

  /* ---------------- Pointeur ---------------- */

  /** Ce que désigne un pixel : une pièce, ou rien. */
  private sous(x: number, y: number): string | null {
    const t = this.champ.viser(x, y);
    return t ? (this.champ.pieces[t.rang]?.id ?? null) : null;
  }

  private cliquer(x: number, y: number): void {
    if (this.modeMesure) {
      const p = this.metre.chercher(this.champ, x, y);
      const m = p && this.metre.poser(p);
      if (m) this.options.onMeasure?.(m);
      this.rythme.demanderCalque();
      return;
    }
    this.options.onSelect?.(this.sous(x, y));
  }

  private approcher(x: number, y: number): void {
    const id = this.modeMesure ? null : this.sous(x, y);
    if (id === null) return;
    this.options.onSelect?.(id);
    this.approcherDe(x, y);
  }

  /**
   * Cadre sur le POINT visé, pas sur la pièce ; rend faux dans le vide.
   *
   * ⚠ La différence est décisive. Cadrer une panne de six mètres place la vue à
   * six mètres, et une tête de boulon y fait deux pixels. Ce qu'on veut voir, c'est
   * le NŒUD : il est sous le curseur, et à un mètre on distingue les boulons, les
   * pinces et l'ordre d'empilage des tôles.
   */
  approcherDe(x: number, y: number): boolean {
    const t = this.champ.viser(x, y);
    if (t) this.cadrerSurPoint(t.point, 1600);
    return t !== null;
  }

  private pointer(x: number, y: number): void {
    if (this.modeMesure) {
      this.metre.viser(this.metre.chercher(this.champ, x, y));
      this.rythme.demanderCalque();
      return;
    }
    const id = this.sous(x, y);
    this.survoler(id === null ? [] : [id]);
    if (id !== null) this.options.onHover?.(id, x, y);
    this.dom.style.cursor = id ? 'pointer' : '';
  }

  /** Entoure ce que l'on survole. */
  survoler(ids: readonly string[]): void {
    if (ids.length === this.survol.length && ids.every((id, k) => id === this.survol[k])) return;
    if (ids.length === 0) this.options.onHover?.(null, 0, 0);
    this.survol = ids;
    this.entourer();
    this.rythme.demanderCalque();
  }

  private redimensionner(): void {
    const { clientWidth: l, clientHeight: h } = this.conteneur;
    if (l === 0 || h === 0) return;
    this.champ.taille.l = l;
    this.champ.taille.h = h;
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
    this.pointeur?.dispose();
    this.nav.dispose();
    this.moteur.dispose();
    this.dom.remove();
    this.calque.toile.remove();
    this.conteneur.classList.remove('hote-3d');
  }
}
