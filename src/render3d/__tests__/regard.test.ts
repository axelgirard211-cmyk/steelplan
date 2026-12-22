import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Regard } from '../regard';

/**
 * CE QU'UN GESTE NE DOIT PAS BOUGER.
 *
 * ⚠ La vue tournait autour du centre du bâtiment : le nœud qu'on examinait
 * partait hors de l'écran dès qu'on penchait la tête. On vérifie ici, dans la
 * vraie caméra, que le point saisi reste sous le pointeur, à tout degré de fuite.
 */

const BOITE = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(30_000, 20_000, 7_000));
const ASPECT = 1.7;
const FUITES = [1, 0.5, 0.05, 0];
const POINTS = [new THREE.Vector3(6_000, 0, 5_800), new THREE.Vector3(14_500, 10_000, 7_000), new THREE.Vector3(29_000, 19_000, 200)];

function regard(fuite: number): Regard {
  const r = new Regard();
  r.cible.set(12_000, 9_000, 3_000);
  r.azimut = -1.1;
  r.site = 0.42;
  r.distance = 52_000;
  r.fuite = fuite;
  return r;
}

/** Coordonnées écran (−1 à 1) d'un point, vues par la caméra que règle le regard. */
function voir(r: Regard, p: THREE.Vector3): THREE.Vector3 {
  const camera = r.parallele ? new THREE.OrthographicCamera() : new THREE.PerspectiveCamera();
  r.regler(camera, ASPECT, BOITE, 100_000);
  return p.clone().project(camera);
}

const memePlace = (a: THREE.Vector3, b: THREE.Vector3, quoi: string): void => {
  expect(Math.abs(a.x - b.x), `${quoi} : x`).toBeLessThan(1e-4);
  expect(Math.abs(a.y - b.y), `${quoi} : y`).toBeLessThan(1e-4);
};

describe('regard', () => {
  it.each(FUITES)('garde le pivot en place quand on tourne et qu’on zoome (fuite %s)', (fuite) => {
    for (const pivot of POINTS) {
      const r = regard(fuite);
      const avant = voir(r, pivot);
      r.jalonner(pivot);
      r.tourner(pivot, 0.7, -0.3);
      memePlace(voir(r, pivot), avant, 'tourner');
      r.zoomer(pivot, 0.35);
      memePlace(voir(r, pivot), avant, 'zoomer');
    }
  });

  it.each(FUITES)('projette comme la caméra, et comme l’inverse du rayon (fuite %s)', (fuite) => {
    const r = regard(fuite);
    const taille = { l: 1_700, h: 1_000 };
    const vers = r.projection(taille);
    for (const p of POINTS) {
      const [e, c] = [vers(p), voir(r, p)];
      if (!e) throw new Error('hors de la vue');
      expect(e.x).toBeCloseTo(((c.x + 1) / 2) * taille.l, 1);
      expect(e.y).toBeCloseTo(((1 - c.y) / 2) * taille.h, 1);
      expect(r.tirer(e.x, e.y, taille).distanceToPoint(p)).toBeLessThan(0.01);
    }
    // Derrière l'œil, rien ne se voit — sauf sans fuite, où l'œil est à l'infini.
    const derriere = r.oeil().addScaledVector(r.axes().vers, 1_000);
    expect(vers(derriere) === null).toBe(!r.parallele);
  });

  it.each(FUITES)('change de cible sans changer l’image (fuite %s)', (fuite) => {
    const r = regard(fuite);
    const avant = POINTS.map((p) => voir(r, p));
    r.jalonner(POINTS[0] as THREE.Vector3);
    POINTS.forEach((p, k) => memePlace(voir(r, p), avant[k] as THREE.Vector3, `point ${k}`));
    // La cible est maintenant à la profondeur du point visé.
    expect(r.cible.clone().sub(POINTS[0] as THREE.Vector3).dot(r.axes().vers)).toBeCloseTo(0, 3);
  });

  it.each(FUITES)('tire ses rayons là où la caméra projette (fuite %s)', (fuite) => {
    const r = regard(fuite);
    for (const p of POINTS) {
      const e = voir(r, p);
      expect(r.rayon(e.x, e.y, ASPECT).distanceToPoint(p)).toBeLessThan(1);
      expect(r.sous(e.x, e.y, ASPECT, p).distanceTo(p)).toBeLessThan(1);
      const taille = { l: 1000 * ASPECT, h: 1000 };
      expect(r.tirer(((e.x + 1) / 2) * taille.l, ((1 - e.y) / 2) * taille.h, taille).distanceToPoint(p)).toBeLessThan(1);
    }
  });

  it.each(FUITES)('déplace la matière à la vitesse du pointeur (fuite %s)', (fuite) => {
    const r = regard(fuite);
    const p = POINTS[1] as THREE.Vector3;
    const avant = voir(r, p);
    const m = r.maille(p, 800);
    r.glisser(100 * m, 40 * m);
    const apres = voir(r, p);
    expect(((apres.x - avant.x) / 2) * 800 * ASPECT).toBeCloseTo(100, 1);
    expect(((apres.y - avant.y) / 2) * 800).toBeCloseTo(40, 1);
  });

  it('passe de la perspective à l’élévation sans bouger ce qui est à hauteur de la cible', () => {
    const r = regard(1);
    const { droite, haut } = r.axes();
    const p = r.cible.clone().addScaledVector(droite, 4_000).addScaledVector(haut, -2_500);
    const avant = voir(r, p);
    for (const f of [0.6, 0.2, 0.02, 0]) {
      r.fuite = f;
      memePlace(voir(r, p), avant, `fuite ${f}`);
    }
  });

  it('montre le plan X vers la droite et Y vers le haut, vu de dessus', () => {
    const r = regard(0);
    r.orienter(new THREE.Vector3(0, 0, 1));
    const { droite, haut, vers } = r.axes();
    expect(droite.distanceTo(new THREE.Vector3(1, 0, 0))).toBeLessThan(1e-9);
    expect(haut.distanceTo(new THREE.Vector3(0, 1, 0))).toBeLessThan(1e-9);
    expect(vers.distanceTo(new THREE.Vector3(0, 0, 1))).toBeLessThan(1e-9);
  });

  it('ne rogne pas le sol devant le bâtiment', () => {
    const camera = new THREE.PerspectiveCamera();
    const sol = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    for (const [site, distance] of [[0.5, 52_000], [0.2, 40_000], [1.2, 60_000], [0.6, 6_000]] as const) {
      const r = regard(1);
      r.site = site;
      r.distance = distance;
      r.regler(camera, ASPECT, BOITE, 100_000);
      for (const x of [-1, 0, 1]) {
        const p = r.rayon(x, -1, ASPECT).intersectPlane(sol, new THREE.Vector3());
        expect(p && p.project(camera).z, `site ${site}, x ${x}`).toBeGreaterThan(-1);
      }
    }
  });

  it('sait quand il montre une élévation', () => {
    const r = regard(0);
    expect(r.axeDeFace()).toBeNull();
    r.orienter(new THREE.Vector3(0, -1, 0));
    expect(r.axeDeFace()?.toArray().map((c) => c + 0)).toEqual([0, -1, 0]);
    r.fuite = 1;
    expect(r.axeDeFace()).toBeNull();
  });

  it('ne bascule pas au-delà de la verticale', () => {
    const r = regard(1);
    r.tourner(r.cible.clone(), 0, 5);
    expect(r.site).toBeCloseTo(Math.PI / 2, 9);
    r.tourner(r.cible.clone(), 0, -20);
    expect(r.site).toBeCloseTo(-Math.PI / 2, 9);
  });

  it('va d’un regard à l’autre par le plus court', () => {
    const [a, b, r] = [regard(1), regard(0), new Regard()];
    a.azimut = (170 * Math.PI) / 180;
    b.azimut = (-170 * Math.PI) / 180;
    r.entre(a, b, 0.5);
    expect(Math.cos(r.azimut)).toBeCloseTo(-1, 6);
    r.entre(a, b, 1);
    expect(Math.sin(r.azimut)).toBeCloseTo(Math.sin(b.azimut), 9);
    expect(r.fuite).toBe(0);
  });
});
