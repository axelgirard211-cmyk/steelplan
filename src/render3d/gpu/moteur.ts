import * as THREE from 'three';
import type { Fixation } from '../geometrie/boulon';
import { trancher, type Plan } from '../geometrie/tranche';
import type { PieceVue } from '../pieces';
import { SURFACE_BOULON } from '../pieces';
import { Affinage, decalageDe, gainDuCiel, lumieresDe } from './affinage';
import { Contour } from './contour';
import { Boulonnerie } from './fixations';
import { Lot } from './lot';
import { appliquerBoulon, creerUniformes, Matieres, teinteEcran, VERS_SOLEIL } from './matieres';
import { coinsDe, Ombres, pointsVus } from './ombres';
import { TRIANGLE } from './plein';
import { ETAT, Table, type Etat, type Surface } from './table';

/**
 * MOTEUR DE RENDU — met le bâtiment à l'écran, en une image.
 *
 * Il ne connaît ni le modèle, ni la souris : on lui pose des pièces, on lui dit
 * leur état et leur teinte, et il dessine ce que voit une caméra. Une image compte
 * une dizaine d'appels de dessin, quel que soit le nombre de pièces.
 */

/** Teintes du thème, lues dans ses jetons CSS. */
export interface Theme {
  readonly fondHaut: string;
  readonly fondBas: string;
  readonly grilleMajeure: string;
  readonly grilleMineure: string;
  /** Écritures posées par-dessus la vue. */
  readonly texte: string;
  readonly sombre: boolean;
}

/** Une image à emporter ne fait pas attendre plus que cela (ms), une fois nette. */
const ATTENTE_MAX = 8_000;
const PASSES_MIN = 12;

/** Ordre de dessin. Le fond d'abord, ce qui est transparent en dernier. */
const RANG = { fond: 0, pieces: 1, boulons: 2, pochoir: 3, capuchon: 5, sol: 6, aretes: 7, tranche: 8, fantomes: 9 };

/** Le navigateur ne donne pas accès à la carte graphique : aucune vue 3D ne peut s'ouvrir. */
export class CarteRefusee extends Error {}

export class Moteur {
  readonly renderer: THREE.WebGLRenderer;
  /** Emprise des pièces posées. */
  readonly boite = new THREE.Box3();
  /** Portée du sol autour du bâtiment (mm) : au-delà, il s'est fondu dans le fond. */
  portee = 0;
  /** La carte sait-elle sommer des images ? Sans cela, la vue reste à l'image vive. */
  readonly affinable: boolean;

  private readonly u = creerUniformes();
  private readonly matieres: Matieres;
  private readonly table = new Table();
  private readonly lot = new Lot();
  private readonly boulonnerie = new Boulonnerie();
  private readonly ombres = new Ombres(this.u);
  private readonly contour: Contour;
  private readonly batiment = new THREE.Scene();
  private readonly aretes: THREE.LineSegments;
  private readonly fantomes: THREE.Object3D[];
  private readonly dansLaCoupe: THREE.Object3D[] = [];
  private readonly capuchon: THREE.Mesh;
  private readonly tranche: THREE.LineSegments;
  private readonly sol: THREE.Mesh;
  private pieces: readonly PieceVue[] = [];
  private plan: Plan | null = null;
  /** Emprise des pièces et de leur ombre au sol. */
  private readonly eclairee = new THREE.Box3();
  private affinage: Affinage | null = null;
  private readonly grille = { majeure: new THREE.Color(), mineure: new THREE.Color(), visible: true };

  constructor(
    /** La carte est revenue après une coupure : l'image est à refaire. */
    surRetour: () => void,
  ) {
    this.renderer = ouvrirCarte();
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.autoClear = false;
    const { extensions } = this.renderer;
    this.affinable = extensions.has('EXT_color_buffer_float') || extensions.has('EXT_color_buffer_half_float');
    this.matieres = new Matieres(this.u, sansCarte(this.renderer.getContext()));
    this.contour = new Contour(this.matieres);

    const { matieres: m, lot, boulonnerie, batiment } = this;
    this.ajouter(batiment, new THREE.Mesh(TRIANGLE, m.fond), RANG.fond);
    this.ajouter(batiment, new THREE.Mesh(lot.surfaces, [m.surface, m.tole]), RANG.pieces);
    for (const g of boulonnerie.formes) this.ajouter(batiment, new THREE.Mesh(g, m.boulons), RANG.boulons);
    m.pochoirs.forEach((p, k) => {
      const mailles = [new THREE.Mesh(lot.surfaces, p.pieces), ...boulonnerie.formes.map((g) => new THREE.Mesh(g, p.boulons))];
      for (const x of mailles) this.dansLaCoupe.push(this.ajouter(batiment, x, RANG.pochoir + k));
    });
    this.capuchon = this.ajouter(batiment, new THREE.Mesh(quadrilatere(), m.capuchon), RANG.capuchon);
    this.sol = this.ajouter(batiment, new THREE.Mesh(quadrilatere(), m.sol), RANG.sol);
    this.aretes = this.ajouter(batiment, new THREE.LineSegments(lot.aretes, m.aretes), RANG.aretes);
    this.tranche = this.ajouter(batiment, new THREE.LineSegments(new THREE.BufferGeometry(), m.tranche), RANG.tranche);
    this.dansLaCoupe.push(this.capuchon, this.tranche);
    this.fantomes = [
      new THREE.Mesh(lot.surfaces, m.fantomeProfondeur),
      new THREE.Mesh(lot.surfaces, m.fantome),
      new THREE.LineSegments(lot.aretes, m.aretesFantomes),
    ].map((x, k) => this.ajouter(batiment, x, RANG.fantomes + k));
    for (const x of [...this.dansLaCoupe, ...this.fantomes]) x.visible = false;

    this.ajouter(this.ombres.scene, new THREE.Mesh(lot.surfaces, m.ombrePieces), 0);
    for (const g of boulonnerie.ombres) this.ajouter(this.ombres.scene, new THREE.Mesh(g, m.ombreBoulons), 0);

    /*
     * ⚠ La carte se coupe quand son pilote redémarre ou que le poste sort de veille,
     * et revient VIDE. three y renvoie la géométrie de lui-même, pas nos images
     * intermédiaires : la vue restait blanche jusqu'au premier geste, puis sans ombres.
     */
    this.renderer.domElement.addEventListener('webglcontextrestored', () => {
      this.ombres.perimer();
      // Lâché sans être libéré : ce qu'il tenait est parti avec la carte.
      this.affinage = null;
      surRetour();
    });

    this.u.uGainCiel.value = gainDuCiel(this.u.uCiel.value.g, this.u.uSol.value.g);
    this.u.uFixations.value = boulonnerie.texture;
    this.u.uTable.value = this.table.texture;
    appliquerBoulon(this.u, SURFACE_BOULON);
  }

  private ajouter<T extends THREE.Object3D>(scene: THREE.Scene, x: T, ordre: number): T {
    x.frustumCulled = false;
    x.renderOrder = ordre;
    x.matrixAutoUpdate = false;
    scene.add(x);
    return x;
  }

  /* ---------------- Contenu ---------------- */

  /** Pose les pièces et leur boulonnerie. Leur teinte et leur état restent à donner. */
  poser(pieces: readonly PieceVue[], fixations: readonly Fixation[]): void {
    this.pieces = pieces;
    if (this.table.reserver(pieces.length)) this.u.uTable.value = this.table.texture;
    this.boite.makeEmpty();
    pieces.forEach((p, k) => {
      this.table.poser(k, p.pose);
      this.table.affiner(k, p.finesse);
      if (p.famille !== 'cordon') this.boite.union(emprise(p));
    });
    const tole = pieces.findIndex((p) => p.famille === 'enveloppe');
    this.lot.composer(pieces.map((p) => p.solide), tole < 0 ? pieces.length : tole);
    if (this.boulonnerie.composer(fixations)) this.u.uFixations.value = this.boulonnerie.texture;
    this.poserSol();
    this.couper(this.plan);
    this.ombres.perimer();
  }

  /** Sol sous les pièces, et emprise de l'ombre qu'elles y portent. */
  private poserSol(): void {
    const b = this.boite;
    this.sol.visible = !b.isEmpty();
    if (b.isEmpty()) return;
    const z = b.min.z - 1;
    this.eclairee.copy(b).expandByPoint(new THREE.Vector3(b.min.x, b.min.y, z));
    for (const p of coinsDe(b)) this.eclairee.expandByPoint(p.addScaledVector(VERS_SOLEIL, -(p.z - z) / VERS_SOLEIL.z));
    const c = b.getCenter(new THREE.Vector3());
    const rayon = b.getSize(new THREE.Vector3()).length() / 2;
    const loin = rayon * 4 + 30_000;
    this.portee = loin;
    this.u.uEtendue.value.set(c.x, c.y, rayon * 1.6 + 8_000, loin);
    etendre(this.sol.geometry, [
      new THREE.Vector3(c.x - loin, c.y - loin, z),
      new THREE.Vector3(c.x + loin, c.y - loin, z),
      new THREE.Vector3(c.x + loin, c.y + loin, z),
      new THREE.Vector3(c.x - loin, c.y + loin, z),
    ]);
  }

  teinter(rang: number, s: Surface): void {
    this.table.teinter(rang, s);
  }

  /** Donne à chaque pièce son état, puis à chaque fixation le sien. */
  montrer(etats: readonly Etat[], fixation: (f: Fixation) => Etat): void {
    etats.forEach((e, k) => this.table.montrer(k, e));
    this.boulonnerie.montrer(fixation);
    for (const f of this.fantomes) f.visible = etats.includes(ETAT.fantome);
    this.ombres.perimer();
    this.cerner();
  }

  allumer(rang: number, lueur: number): void {
    this.table.allumer(rang, lueur);
  }

  /** Pièces à entourer d'un contour : les choisies, les survolées. */
  marquer(choisies: readonly number[], survolees: readonly number[]): void {
    this.contour.marquer(this.lot, choisies, survolees);
  }

  /* ---------------- Coupe ---------------- */

  couper(plan: Plan | null): void {
    this.plan = plan;
    this.matieres.couper(plan !== null);
    for (const x of this.dansLaCoupe) x.visible = plan !== null;
    this.ombres.perimer();
    if (!plan || this.boite.isEmpty()) return;
    const { n, d } = plan;
    this.u.uCoupe.value.set(n.x, n.y, n.z, d);

    // Le capuchon couvre l'emprise du bâtiment, dans le plan de coupe.
    const normale = new THREE.Vector3(n.x, n.y, n.z);
    const u = Math.abs(n.z) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
    const v = new THREE.Vector3().crossVectors(normale, u);
    const r = this.boite.getSize(new THREE.Vector3()).length() / 2 + 500;
    const c = this.boite.getCenter(new THREE.Vector3());
    c.addScaledVector(normale, d - c.dot(normale));
    const coin = (a: number, b: number): THREE.Vector3 => c.clone().addScaledVector(u, a * r).addScaledVector(v, b * r);
    etendre(this.capuchon.geometry, [coin(-1, -1), coin(1, -1), coin(1, 1), coin(-1, 1)]);
    const diagonale = u.add(v).normalize();
    this.u.uDiagonale.value.set(diagonale.x, diagonale.y, diagonale.z, this.u.uDiagonale.value.w);
    this.cerner();
  }

  /** Trace le contour des pièces tranchées, hormis celles qu'on ne voit pas. */
  private cerner(): void {
    const { plan } = this;
    if (!plan) return;
    const traits: number[] = [];
    this.pieces.forEach((p, k) => {
      if (p.famille !== 'cordon' && this.table.etatDe(k) === ETAT.opaque) trancher(p.solide, p.pose, plan, traits);
    });
    this.tranche.geometry.dispose();
    this.tranche.geometry.setAttribute('position', new THREE.Float32BufferAttribute(traits, 3));
  }

  /* ---------------- Apparence ---------------- */

  habiller(t: Theme): void {
    teinteEcran(this.u.uFondHaut.value, t.fondHaut);
    teinteEcran(this.u.uFondBas.value, t.fondBas);
    teinteEcran(this.grille.majeure, t.grilleMajeure);
    teinteEcran(this.grille.mineure, t.grilleMineure);
    this.montrerGrille(this.grille.visible);
    this.u.uEclaircie.value = t.sombre ? 1.5 : 1;
    this.u.uTrait.value.set(0.05, 0.065, 0.085, t.sombre ? 0.75 : 0.62);
    teinteEcran(this.u.uTeinteFantome.value, t.sombre ? 0x8fa3bb : 0x5d7087);
    teinteEcran(this.u.uMatiere.value, t.sombre ? 0xc05b4d : 0xe2826f);
    teinteEcran(this.u.uHachure.value, t.sombre ? 0x5a1f18 : 0x7d2a1f);
  }

  montrerGrille(oui: boolean): void {
    this.grille.visible = oui;
    const { majeure: a, mineure: b } = this.grille;
    // En retrait de la charpente, toujours : c'est un repère, pas un dessin.
    this.u.uGrilleMajeure.value.set(a.r, a.g, a.b, oui ? 0.6 : 0);
    this.u.uGrilleMineure.value.set(b.r, b.g, b.b, oui ? 0.7 : 0);
  }

  montrerAretes(oui: boolean): void {
    this.aretes.visible = oui;
  }

  /* ---------------- Images ---------------- */

  dimensionner(largeur: number, hauteur: number, densite: number): void {
    this.renderer.setPixelRatio(densite);
    this.renderer.setSize(largeur, hauteur, false);
    const { width, height } = this.renderer.domElement;
    this.contour.dimensionner(width, height, densite);
    this.affinage?.dispose();
    this.affinage = null;
  }

  /** Image en mouvement, droit à l'écran. */
  dessiner(camera: THREE.Camera, cible: THREE.Vector3): void {
    const vus = this.preparer(camera, this.renderer.domElement);
    this.hachurer(camera, cible);
    this.ombres.soleil(this.renderer, VERS_SOLEIL, vus, this.boite);
    this.u.uAffinage.value = 0;
    this.renderer.setRenderTarget(null);
    this.renderer.clear();
    this.renderer.render(this.batiment, camera);
  }

  /**
   * Pas de la hachure : une dizaine de pixels à la profondeur de ce qu'on regarde,
   * par puissances de deux — elle ne glisse pas pendant qu'on zoome.
   */
  private hachurer(camera: THREE.Camera, cible: THREE.Vector3): void {
    const w = new THREE.Vector4(cible.x, cible.y, cible.z, 1)
      .applyMatrix4(camera.matrixWorldInverse)
      .applyMatrix4(camera.projectionMatrix).w;
    this.u.uDiagonale.value.w = 2 ** Math.round(Math.log2((11 * Math.max(w, 1)) / this.u.uEchelle.value));
  }

  /** Pose sur l'image finie le contour des pièces marquées. */
  surligner(camera: THREE.Camera): void {
    this.contour.dessiner(this.renderer, camera, null);
  }

  /** Commence l'affinage de l'image qui vient d'être dessinée à l'écran. */
  commencerAffinage(): void {
    const { width, height } = this.renderer.domElement;
    this.affinage ??= new Affinage(width, height);
    this.affinage.repartir(this.renderer, true);
  }

  /** Ajoute une image à l'affinage. Rend vrai quand il est complet. */
  affiner(camera: THREE.Camera, a = this.affinage): boolean {
    if (!a || a.fini) return true;
    const { width, height } = a.passe;
    const vus = this.preparer(camera, a.passe);
    this.ombres.quatre(this.renderer, lumieresDe(a.n, VERS_SOLEIL), vus, this.boite);
    this.u.uAffinage.value = 1;
    const p = camera.projectionMatrix;
    const garde = p.clone();
    const [dx, dy] = decalageDe(a.n);
    // Un décalage d'une fraction de pixel : en perspective il porte sur la
    // profondeur, en projection parallèle c'est une translation.
    const k = p.elements[15] === 0 ? 8 : 12;
    p.elements[k] = (p.elements[k] as number) + (2 * dx) / width;
    p.elements[k + 1] = (p.elements[k + 1] as number) + (2 * dy) / height;
    this.renderer.setRenderTarget(a.passe);
    this.renderer.clear();
    this.renderer.render(this.batiment, camera);
    p.copy(garde);
    a.sommer(this.renderer);
    return a.fini;
  }

  presenter(): void {
    this.affinage?.presenter(this.renderer, null);
  }

  /**
   * Image affinée, hors de l'écran, à la taille voulue : `souffler` rend la main
   * au navigateur entre deux passes. Sur une machine lente, elle s'arrête après
   * quelques secondes : elle est déjà nette, il ne lui manque que du moelleux.
   */
  async photographier(
    camera: THREE.Camera,
    largeur: number,
    hauteur: number,
    souffler: () => Promise<void>,
    passes?: number,
  ): Promise<ImageData> {
    const a = new Affinage(largeur, hauteur, passes);
    const cible = new THREE.WebGLRenderTarget(largeur, hauteur, { depthBuffer: false });
    try {
      a.repartir(this.renderer, false);
      const debut = performance.now();
      while (!this.affiner(camera, a)) {
        if (a.n >= PASSES_MIN && performance.now() - debut > ATTENTE_MAX) break;
        await souffler();
      }
      a.presenter(this.renderer, cible);
      const lu = new Uint8Array(largeur * hauteur * 4);
      this.renderer.readRenderTargetPixels(cible, 0, 0, largeur, hauteur, lu);
      // La carte range ses lignes du bas vers le haut.
      const image = new ImageData(largeur, hauteur);
      for (let y = 0; y < hauteur; y++) {
        image.data.set(lu.subarray(y * largeur * 4, (y + 1) * largeur * 4), (hauteur - 1 - y) * largeur * 4);
      }
      return image;
    } finally {
      a.dispose();
      cible.dispose();
    }
  }

  /** Règle ce qui dépend de la caméra, et rend ce qu'elle voit du bâtiment. */
  private preparer(camera: THREE.Camera, image: { width: number; height: number }): THREE.Vector3[] {
    camera.updateMatrixWorld();
    const e = camera.projectionMatrix.elements;
    const parallele = e[15] === 1;
    const echelle = ((e[5] as number) * image.height) / 2;
    this.u.uEchelle.value = echelle;
    this.u.uTaille.value.set(image.width, image.height);
    const z = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 2);
    this.u.uVue.value.set(z.x, z.y, z.z, parallele ? 1 : 0);
    this.boulonnerie.trier(camera, echelle);
    return this.boite.isEmpty() ? [] : pointsVus(this.eclairee, camera);
  }

  dispose(): void {
    this.affinage?.dispose();
    this.contour.dispose();
    this.ombres.dispose();
    this.boulonnerie.dispose();
    this.lot.dispose();
    this.table.dispose();
    this.matieres.dispose();
    for (const m of [this.capuchon, this.sol, this.tranche]) m.geometry.dispose();
    this.renderer.dispose();
    // Rend le contexte WebGL sur-le-champ : le navigateur n'en tolère qu'une
    // poignée, et aperçu, vue 3D et édition en ouvrent chacun un.
    this.renderer.forceContextLoss();
  }
}

/** Boîte d'une pièce dans l'espace, à partir de celle de sa forme. */
export function emprise({ solide: s, pose: { x, y, z, o } }: Pick<PieceVue, 'solide' | 'pose'>): THREE.Box3 {
  const milieu = new THREE.Vector3(o.x, o.y, o.z);
  const demi = new THREE.Vector3();
  [x, y, z].forEach((axe, c) => {
    const [a, b] = [s.min[c] as number, s.max[c] as number];
    milieu.addScaledVector(axe as THREE.Vector3, (a + b) / 2);
    demi.x += (Math.abs(axe.x) * (b - a)) / 2;
    demi.y += (Math.abs(axe.y) * (b - a)) / 2;
    demi.z += (Math.abs(axe.z) * (b - a)) / 2;
  });
  return new THREE.Box3(milieu.clone().sub(demi), milieu.clone().add(demi));
}

function ouvrirCarte(): THREE.WebGLRenderer {
  try {
    /*
     * ⚠ `stencil` est demandé pour la coupe : c'est le pochoir qui compte les parois
     * traversées et dit où la matière est tranchée. Sans lui, on verrait des pièces
     * creuses, comme des coques.
     */
    return new THREE.WebGLRenderer({ antialias: true, alpha: true, stencil: true });
  } catch (e) {
    throw new CarteRefusee(e instanceof Error ? e.message : String(e));
  }
}

/** Le navigateur dessine-t-il sans carte graphique — machine virtuelle, bureau à distance ? */
function sansCarte(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info !== null && /swiftshader|llvmpipe|software|basic render/i.test(String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)));
}

function quadrilatere(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

function etendre(g: THREE.BufferGeometry, coins: readonly THREE.Vector3[]): void {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  coins.forEach((c, k) => p.setXYZ(k, c.x, c.y, c.z));
  p.needsUpdate = true;
}
