import * as THREE from 'three';

/**
 * CARTE D'OMBRES — la profondeur du bâtiment, vue de la lumière.
 *
 * ⚠ Une carte couvrant tout le bâtiment met vingt-cinq millimètres par maille : à
 * hauteur de boulon, l'ombre n'est qu'une tache. Celle-ci ne couvre que ce que la
 * caméra VOIT. Plus on s'approche, plus elle est fine, et l'ombre d'une tête de
 * boulon se lit sur sa platine.
 *
 * Pendant l'affinage, la même texture sert à quatre directions à la fois : le
 * soleil et trois morceaux de ciel, chacun dans son quart.
 */

export const TAILLE = 2048;

/** Fenêtre éclairée, dans le plan perpendiculaire à la lumière. */
interface Fenetre {
  /** Centre, dans le repère de la lumière (mm). */
  u: number;
  v: number;
  cote: number;
}

const RECUL = 100;

export class Ombres {
  readonly cible: THREE.WebGLRenderTarget;
  /** Ce qui porte ombre. Les maillages y sont ajoutés par le moteur. */
  readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private fenetre: Fenetre | null = null;
  private direction = new THREE.Vector3();

  constructor(
    /** Uniformes à renseigner, tableaux de quatre. */
    private readonly u: {
      readonly uOmbres: THREE.IUniform<THREE.Texture | null>;
      readonly uVersOmbre: THREE.IUniform<THREE.Matrix4[]>;
      readonly uTuile: THREE.IUniform<THREE.Vector4[]>;
      readonly uVersLumiere: THREE.IUniform<THREE.Vector3[]>;
      readonly uMaille: THREE.IUniform<number[]>;
    },
  ) {
    const profondeur = new THREE.DepthTexture(TAILLE, TAILLE, THREE.UnsignedIntType);
    profondeur.compareFunction = THREE.LessEqualCompare;
    profondeur.magFilter = THREE.LinearFilter;
    profondeur.minFilter = THREE.LinearFilter;
    this.cible = new THREE.WebGLRenderTarget(TAILLE, TAILLE, {
      format: THREE.RedFormat,
      generateMipmaps: false,
      depthTexture: profondeur,
    });
    u.uOmbres.value = profondeur;
    this.camera.matrixAutoUpdate = false;
    this.scene.matrixWorldAutoUpdate = false;
  }

  /** La géométrie ou l'éclairage ont changé : la carte est à refaire. */
  perimer(): void {
    this.fenetre = null;
  }

  /**
   * Ombre du soleil pour l'image en mouvement. La carte n'est refaite que si la
   * vue en sort ou si elle devient trop grossière : tourner autour du bâtiment ne
   * la redessine pas à chaque image.
   */
  soleil(renderer: THREE.WebGLRenderer, vers: THREE.Vector3, vus: readonly THREE.Vector3[], boite: THREE.Box3): void {
    if (vus.length === 0) return;
    const besoin = fenetreDe(vers, vus);
    const f = this.fenetre;
    const convient =
      f !== null &&
      this.direction.equals(vers) &&
      f.cote <= besoin.cote * 1.8 &&
      Math.abs(f.u - besoin.u) + besoin.cote / 2 <= f.cote / 2 &&
      Math.abs(f.v - besoin.v) + besoin.cote / 2 <= f.cote / 2;
    if (convient) return;
    this.fenetre = { ...besoin, cote: besoin.cote * 1.2 };
    this.direction.copy(vers);
    this.tirer(renderer, 0, vers, this.fenetre, boite, { x: 0, y: 0, cote: TAILLE }, true);
  }

  /** Quatre directions pour une image de l'affinage : le soleil, puis trois de ciel. */
  quatre(
    renderer: THREE.WebGLRenderer,
    vers: readonly THREE.Vector3[],
    vus: readonly THREE.Vector3[],
    boite: THREE.Box3,
  ): void {
    // La carte du soleil en mouvement est écrasée : elle sera à refaire.
    this.fenetre = null;
    const cote = TAILLE / 2;
    vers.forEach((d, k) => {
      this.tirer(renderer, k, d, fenetreDe(d, vus), boite, { x: (k & 1) * cote, y: (k >> 1) * cote, cote }, k === 0);
    });
  }

  private tirer(
    renderer: THREE.WebGLRenderer,
    k: number,
    vers: THREE.Vector3,
    f: Fenetre,
    boite: THREE.Box3,
    tuile: { x: number; y: number; cote: number },
    effacer: boolean,
  ): void {
    const { droite, haut } = repereDe(vers);
    // Tout ce qui est entre la lumière et la vue porte ombre, même hors du cadre.
    let [proche, loin] = [-Infinity, Infinity];
    for (const p of coinsDe(boite)) {
      const w = p.dot(vers);
      proche = Math.max(proche, w);
      loin = Math.min(loin, w);
    }
    const cam = this.camera;
    cam.left = -f.cote / 2;
    cam.right = f.cote / 2;
    cam.bottom = -f.cote / 2;
    cam.top = f.cote / 2;
    cam.near = 0;
    cam.far = proche - loin + 2 * RECUL;
    cam.updateProjectionMatrix();
    cam.matrix.makeBasis(droite, haut, vers);
    cam.matrix.setPosition(
      new THREE.Vector3().addScaledVector(droite, f.u).addScaledVector(haut, f.v).addScaledVector(vers, proche + RECUL),
    );
    cam.matrixWorld.copy(cam.matrix);
    cam.matrixWorldInverse.copy(cam.matrix).invert();

    const cible = this.cible;
    cible.viewport.set(tuile.x, tuile.y, tuile.cote, tuile.cote);
    cible.scissor.copy(cible.viewport);
    cible.scissorTest = true;
    renderer.setRenderTarget(cible);
    if (effacer) {
      cible.scissorTest = false;
      renderer.setRenderTarget(cible);
      renderer.clear(false, true, false);
      cible.scissorTest = true;
      renderer.setRenderTarget(cible);
    }
    renderer.render(this.scene, cam);

    const e = tuile.cote / TAILLE;
    const [ox, oy] = [tuile.x / TAILLE, tuile.y / TAILLE];
    // De l'espace au quart de carte : les trois coordonnées ramenées sur 0…1.
    (this.u.uVersOmbre.value[k] as THREE.Matrix4)
      .set(e / 2, 0, 0, e / 2 + ox, 0, e / 2, 0, e / 2 + oy, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix)
      .multiply(cam.matrixWorldInverse);
    // Marge des lectures voisines : elles ne débordent pas sur le quart d'à côté.
    const bord = 1 / TAILLE;
    (this.u.uTuile.value[k] as THREE.Vector4).set(ox + bord, oy + bord, ox + e - bord, oy + e - bord);
    (this.u.uVersLumiere.value[k] as THREE.Vector3).copy(vers);
    this.u.uMaille.value[k] = f.cote / tuile.cote;
  }

  dispose(): void {
    this.cible.depthTexture?.dispose();
    this.cible.dispose();
  }
}

/** Deux directions d'équerre à la lumière, stables quand elle passe au zénith. */
function repereDe(vers: THREE.Vector3): { droite: THREE.Vector3; haut: THREE.Vector3 } {
  const ref = Math.abs(vers.z) > 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
  const droite = new THREE.Vector3().crossVectors(ref, vers).normalize();
  return { droite, haut: new THREE.Vector3().crossVectors(vers, droite) };
}

/** Plus petit carré qui couvre les points vus, dans le plan de la lumière. */
function fenetreDe(vers: THREE.Vector3, vus: readonly THREE.Vector3[]): Fenetre {
  const { droite, haut } = repereDe(vers);
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of vus) {
    const u = p.dot(droite);
    const v = p.dot(haut);
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  return { u: (u0 + u1) / 2, v: (v0 + v1) / 2, cote: Math.max(u1 - u0, v1 - v0, 100) * 1.02 };
}

export const coinsDe = (b: THREE.Box3): THREE.Vector3[] =>
  [b.min.x, b.max.x].flatMap((x) => [b.min.y, b.max.y].flatMap((y) => [b.min.z, b.max.z].map((z) => new THREE.Vector3(x, y, z))));

/** Faces d'un hexaèdre, coins rangés comme `coinsDe` (x, puis y, puis z). */
const FACES = [
  [0, 1, 3, 2],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 3, 7, 6],
  [0, 2, 6, 4],
  [1, 3, 7, 5],
] as const;

/**
 * Sommets de ce que la caméra voit d'une boîte : l'intersection de la boîte et du
 * tronc de vision.
 *
 * ⚠ Rogner les faces de la boîte par le tronc ne suffit pas : à l'intérieur du
 * bâtiment, les coins du tronc sont DANS la boîte et n'appartiennent à aucune de
 * ses faces. On rogne donc aussi celles du tronc par la boîte.
 */
export function pointsVus(boite: THREE.Box3, camera: THREE.Camera): THREE.Vector3[] {
  const versEcran = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const inverse = versEcran.clone().invert();
  const tronc = [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((y) => [-1, 1].map((z) => new THREE.Vector3(x, y, z).applyMatrix4(inverse))),
  );
  const plansDuTronc = new THREE.Frustum().setFromProjectionMatrix(versEcran).planes;
  const plansDeBoite = [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -boite.min.x),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), boite.max.x),
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -boite.min.y),
    new THREE.Plane(new THREE.Vector3(0, -1, 0), boite.max.y),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -boite.min.z),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), boite.max.z),
  ];
  const faces = (coins: readonly THREE.Vector3[]): THREE.Vector3[][] =>
    FACES.map((f) => f.map((k) => coins[k] as THREE.Vector3));
  return [
    ...faces(coinsDe(boite)).flatMap((f) => plansDuTronc.reduce(rogner, f)),
    ...faces(tronc).flatMap((f) => plansDeBoite.reduce(rogner, f)),
  ];
}

/** Part d'un polygone du côté positif d'un plan. */
function rogner(poly: THREE.Vector3[], plan: THREE.Plane): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length] as THREE.Vector3;
    const da = plan.distanceToPoint(a);
    const db = plan.distanceToPoint(b);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) out.push(a.clone().lerp(b, da / (da - db)));
  });
  return out;
}
