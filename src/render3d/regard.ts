import * as THREE from 'three';
import type { Projeter } from './calque';

/**
 * REGARD — d'où l'on voit le bâtiment, et ce qu'un geste y change.
 *
 * La vue tourne comme une maquette sur une table : l'azimut autour de la
 * verticale, le site au-dessus de l'horizon. La verticale du bâtiment reste celle
 * de l'écran, et l'on ne perd jamais le haut.
 *
 * ⚠ Trois règles, vérifiées par les tests, tiennent la vue sous la main :
 *  - on tourne autour du point SAISI, qui reste sous le pointeur ;
 *  - on zoome vers le point visé, qui n'y bouge pas non plus ;
 *  - on déplace la matière avec le pointeur, à la même vitesse que lui.
 * Tourner autour du centre du bâtiment, comme avant, envoyait hors de l'écran le
 * nœud qu'on examinait dès qu'on penchait la tête.
 */

/**
 * Champ vertical (degrés). ⚠ Resserré : à quarante-cinq degrés, un bâtiment cadré
 * en entier avait des poteaux penchés de dix degrés sur les bords de la vue.
 */
const CHAMP = 34;
/** Demi-hauteur vue à l'unité de distance. */
export const DEMI_CHAMP = Math.tan((CHAMP * Math.PI) / 360);

const PLUS_PRES = 60;
const PLUS_LOIN = 2_000_000;
/** D'où partent les rayons d'une projection parallèle (mm). */
const RECUL = 500_000;
/** Fuite en dessous de laquelle la projection est parallèle : l'œil serait à l'infini. */
const SANS_FUITE = 0.01;

export interface Axes {
  readonly droite: THREE.Vector3;
  readonly haut: THREE.Vector3;
  /** De la cible vers l'œil. */
  readonly vers: THREE.Vector3;
}

export class Regard {
  readonly cible = new THREE.Vector3();
  /** Angle de l'œil autour de la verticale, depuis +X (rad). */
  azimut = -Math.PI / 4;
  /** Angle de l'œil au-dessus de l'horizon (rad). */
  site = 0.5;
  /**
   * Échelle de la vue : on voit, à hauteur de la cible, ce qu'on en verrait à cette
   * distance (mm) au champ ordinaire.
   */
  distance = 24_000;
  /**
   * Part de perspective : 1, celle d'un œil ; 0, une projection parallèle, sans
   * fuite. Entre les deux, l'œil recule et le champ se resserre d'autant : ce qui
   * est à hauteur de la cible ne bouge pas, et l'on passe de la perspective à
   * l'élévation sans saut.
   */
  fuite = 1;

  get parallele(): boolean {
    return this.fuite < SANS_FUITE;
  }

  /**
   * Axe du bâtiment que l'on regarde de face et sans fuite. La vue est alors une
   * élévation, ou un plan : ce qu'on y mesure se lit dans son plan.
   */
  axeDeFace(): THREE.Vector3 | null {
    if (!this.parallele) return null;
    const { vers } = this.axes();
    const axe = vers.clone().round();
    return axe.distanceTo(vers) < 1e-4 ? axe : null;
  }

  axes(): Axes {
    const [ca, sa, cs, ss] = [Math.cos(this.azimut), Math.sin(this.azimut), Math.cos(this.site), Math.sin(this.site)];
    // Écrit en entier : à la verticale, un produit vectoriel n'aurait plus de sens.
    return {
      droite: new THREE.Vector3(-sa, ca, 0),
      haut: new THREE.Vector3(-ss * ca, -ss * sa, cs),
      vers: new THREE.Vector3(cs * ca, cs * sa, ss),
    };
  }

  oeil(): THREE.Vector3 {
    return this.axes().vers.multiplyScalar(this.parallele ? this.distance : this.distance / this.fuite).add(this.cible);
  }

  /** Oriente l'œil dans une direction donnée, de la cible vers lui. */
  orienter(vers: THREE.Vector3): void {
    const d = vers.clone().normalize();
    this.site = Math.asin(THREE.MathUtils.clamp(d.z, -1, 1));
    // À la verticale, l'azimut est libre : X vers la droite et Y vers le haut,
    // comme sur la vue en plan du dossier.
    this.azimut = Math.hypot(d.x, d.y) < 1e-6 ? -Math.PI / 2 : Math.atan2(d.y, d.x);
  }

  /** Rayon qui passe par un point de l'écran (−1 à 1, y vers le haut). */
  rayon(x: number, y: number, aspect: number): THREE.Ray {
    const { droite, haut, vers } = this.axes();
    const [u, v] = [x * DEMI_CHAMP * aspect, y * DEMI_CHAMP];
    if (!this.parallele) {
      const d = vers.negate().addScaledVector(droite, u * this.fuite).addScaledVector(haut, v * this.fuite);
      return new THREE.Ray(this.oeil(), d.normalize());
    }
    // Parti de très loin : en projection parallèle, l'œil peut être DANS le bâtiment.
    const o = this.cible.clone().addScaledVector(droite, u * this.distance).addScaledVector(haut, v * this.distance);
    return new THREE.Ray(o.addScaledVector(vers, RECUL), vers.negate());
  }

  /** Rayon qui passe par un pixel de la vue, compté du coin supérieur gauche. */
  tirer(x: number, y: number, { l, h }: { readonly l: number; readonly h: number }): THREE.Ray {
    return this.rayon((2 * x) / l - 1, 1 - (2 * y) / h, l / h);
  }

  /** Profondeur d'un point devant l'œil (mm) ; négative s'il est derrière. Sans fuite, tout est devant. */
  profondeur(): (p: THREE.Vector3) => number {
    if (this.parallele) return () => 1;
    const [{ vers }, o] = [this.axes(), this.oeil()];
    const k = vers.dot(o);
    return (p) => k - vers.dot(p);
  }

  /**
   * Où se voit un point, en pixels : l'inverse de `tirer`. Les axes du regard ne sont
   * calculés qu'une fois ; on y passe ensuite des milliers de points.
   */
  projection({ l, h }: { readonly l: number; readonly h: number }): Projeter {
    const { droite, haut } = this.axes();
    const [devant, o] = [this.profondeur(), this.parallele ? this.cible.clone() : this.oeil()];
    const [u0, v0] = [droite.dot(o), haut.dot(o)];
    const demi = (this.parallele ? this.distance : this.fuite) * DEMI_CHAMP;
    return (p) => {
      const w = devant(p) * demi;
      if (w <= 0) return null;
      return { x: l / 2 + ((droite.dot(p) - u0) / w) * (h / 2), y: h / 2 - ((haut.dot(p) - v0) / w) * (h / 2) };
    };
  }

  /** Point sous un point de l'écran, à la même profondeur qu'un repère. */
  sous(x: number, y: number, aspect: number, repere: THREE.Vector3): THREE.Vector3 {
    const r = this.rayon(x, y, aspect);
    const { vers } = this.axes();
    const t = repere.clone().sub(r.origin).dot(vers) / r.direction.dot(vers);
    return r.at(this.parallele ? t : Math.max(t, PLUS_PRES), new THREE.Vector3());
  }

  /** Millimètres par pixel, à la profondeur d'un point. */
  maille(p: THREE.Vector3, hauteurPx: number): number {
    return (2 * DEMI_CHAMP * this.echelle(p)) / hauteurPx;
  }

  /** Distance qui donnerait, à hauteur d'un point, l'échelle qu'il a. */
  private echelle(p: THREE.Vector3): number {
    return Math.max(PLUS_PRES, this.distance + this.fuite * this.cible.clone().sub(p).dot(this.axes().vers));
  }

  /**
   * Ramène la cible à la profondeur d'un point, sans rien changer à l'image. La
   * vitesse des gestes, et l'échelle si la fuite change, sont alors celles de ce
   * qu'on regarde.
   */
  jalonner(p: THREE.Vector3): void {
    const { vers } = this.axes();
    const d = this.echelle(p);
    const ecart = this.parallele ? this.cible.clone().sub(p).dot(vers) : (d - this.distance) / this.fuite;
    this.cible.addScaledVector(vers, -ecart);
    this.distance = d;
  }

  /** Tourne autour d'un point, qui reste à sa place sur l'écran. */
  tourner(pivot: THREE.Vector3, dAzimut: number, dSite: number): void {
    const a = this.axes();
    const bras = this.cible.clone().sub(pivot);
    const [x, y, z] = [bras.dot(a.droite), bras.dot(a.haut), bras.dot(a.vers)];
    this.azimut += dAzimut;
    this.site = THREE.MathUtils.clamp(this.site + dSite, -Math.PI / 2, Math.PI / 2);
    const b = this.axes();
    this.cible.copy(pivot).addScaledVector(b.droite, x).addScaledVector(b.haut, y).addScaledVector(b.vers, z);
  }

  /** Rapproche (k < 1) ou éloigne l'œil d'un point, qui reste à sa place sur l'écran. */
  zoomer(pivot: THREE.Vector3, k: number): void {
    const borne = THREE.MathUtils.clamp(this.distance * k, PLUS_PRES, PLUS_LOIN) / this.distance;
    this.cible.sub(pivot).multiplyScalar(borne).add(pivot);
    this.distance *= borne;
  }

  /** Déplace la vue dans son plan (mm) : la matière suit le pointeur. */
  glisser(droite: number, haut: number): void {
    const a = this.axes();
    this.cible.addScaledVector(a.droite, -droite).addScaledVector(a.haut, -haut);
  }

  copier(r: Regard): this {
    this.cible.copy(r.cible);
    this.azimut = r.azimut;
    this.site = r.site;
    this.distance = r.distance;
    this.fuite = r.fuite;
    return this;
  }

  /** Regard à mi-chemin entre deux autres : `t` de 0 à 1. */
  entre(a: Regard, b: Regard, t: number): void {
    // Par le plus court : de 350° à 10°, on tourne de vingt degrés.
    const tour = 2 * Math.PI;
    const da = ((((b.azimut - a.azimut) % tour) + tour + Math.PI) % tour) - Math.PI;
    this.azimut = a.azimut + da * t;
    this.site = a.site + (b.site - a.site) * t;
    // L'échelle se parcourt en rapport, non en distance : s'approcher de vingt
    // mètres à un mètre avance d'un même pas à l'œil du début à la fin.
    this.distance = a.distance * (b.distance / a.distance) ** t;
    this.fuite = a.fuite + (b.fuite - a.fuite) * t;
    this.cible.lerpVectors(a.cible, b.cible, t);
  }

  /** Profondeur du premier sol visible : au coin de la vue qui le touche le plus tôt. */
  private profondeurDuSol(z: number, aspect: number): number {
    const { droite, haut, vers } = this.axes();
    const oeil = this.oeil().z;
    const coins = [-1, 1].flatMap((x) => [-1, 1].map((y) => [x * aspect, y] as const));
    return Math.min(
      ...coins.map(([u, v]) => {
        const pente = (u * droite.z + v * haut.z) * DEMI_CHAMP * this.fuite - vers.z;
        const t = (z - oeil) / pente;
        return t > 0 ? t : Infinity;
      }),
    );
  }

  /**
   * Règle une caméra sur ce regard. Les plans de rognage serrent le bâtiment :
   * c'est ce qui donne à la profondeur assez de finesse pour séparer deux tôles
   * au contact à trente mètres. `sol` : portée du sol au-delà du bâtiment (mm).
   *
   * ⚠ Le sol commence avant le bâtiment : rogné au ras de celui-ci, il s'arrêtait
   * net en travers du bas de la vue.
   */
  regler(camera: THREE.PerspectiveCamera | THREE.OrthographicCamera, aspect: number, boite: THREE.Box3, sol = 0): void {
    const { droite, haut, vers } = this.axes();
    const oeil = this.oeil();
    const recul = oeil.distanceTo(this.cible);
    let [pres, loin] = [recul - this.distance * 0.5, recul + this.distance];
    if (!boite.isEmpty()) {
      const demi = boite.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      const milieu = oeil.clone().sub(boite.getCenter(new THREE.Vector3())).dot(vers);
      const portee = Math.abs(vers.x) * demi.x + Math.abs(vers.y) * demi.y + Math.abs(vers.z) * demi.z;
      pres = milieu - portee;
      loin = milieu + portee + sol;
    }
    // Reculer le plan lointain ne coûte presque rien à la finesse : c'est le plan
    // proche qui la fait, et lui reste contre le bâtiment.
    [pres, loin] = [pres - 500, loin + 500];
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = (Math.atan(DEMI_CHAMP * this.fuite) * 360) / Math.PI;
      camera.aspect = aspect;
      camera.far = Math.max(loin, 1000);
      camera.near = Math.max(Math.min(pres, sol > 0 ? this.profondeurDuSol(boite.min.z, aspect) * 0.98 : pres), camera.far / 4000);
    } else {
      const h = this.distance * DEMI_CHAMP;
      camera.top = h;
      camera.bottom = -h;
      camera.right = h * aspect;
      camera.left = -h * aspect;
      camera.near = pres - sol;
      camera.far = Math.max(loin, pres + 1000);
    }
    camera.position.copy(oeil);
    camera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(droite, haut, vers));
    camera.up.copy(haut);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
  }
}
