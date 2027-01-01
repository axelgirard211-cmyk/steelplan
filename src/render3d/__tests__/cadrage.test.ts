import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cadrer, changeDEchelle, horsDeVue } from '../cadrage';
import { projection } from '../calque';
import { vueDEnsemble, type Direction, type Lieu } from '../ensemble';
import { coinsDe } from '../gpu/ombres';
import { Regard } from '../regard';

/** Hangar par défaut : 30 m de long, 20 m de portée, 7 m au faîtage. */
const HANGAR = new THREE.Box3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(30_000, 20_000, 7_000));
const FILES = { x: [0, 6_000, 12_000, 18_000, 24_000, 30_000], y: [0, 20_000] };

const VUES: Record<string, Direction> = {
  iso: [0.8, -0.8, 0.6],
  'au ras du sol': [-0.6, -0.9, 0.02],
  face: [0, -1, 0],
  cote: [-1, 0, 0],
  dessus: [0, 0, 1],
};
/** Du portrait étroit au paysage large. */
const CASES = [
  { l: 400, h: 800 },
  { l: 600, h: 600 },
  { l: 1100, h: 640 },
  { l: 1500, h: 620 },
];

/** Où tombent des points dans la vue (px), vus par la vraie caméra. */
function aLEcran(r: Regard, points: readonly THREE.Vector3[], { l, h }: { l: number; h: number }): { x: number; y: number }[] {
  const camera = r.parallele ? new THREE.OrthographicCamera() : new THREE.PerspectiveCamera();
  r.regler(camera, l / h, HANGAR, 100_000);
  const vers = projection(camera, l, h);
  return points.map((p) => {
    const e = vers(p);
    if (!e) throw new Error('point derrière l’œil');
    return e;
  });
}

const bornes = (e: readonly { x: number; y: number }[]): { gauche: number; droite: number; haut: number; bas: number } => ({
  gauche: Math.min(...e.map((q) => q.x)),
  droite: Math.max(...e.map((q) => q.x)),
  haut: Math.min(...e.map((q) => q.y)),
  bas: Math.max(...e.map((q) => q.y)),
});

describe('cadrage', () => {
  const marges = { gauche: 20, droite: 120, haut: 30, bas: 50 };
  const chaqueVue = (f: (nom: string, b: ReturnType<typeof bornes>, taille: { l: number; h: number }) => void): void => {
    for (const [nom, dir] of Object.entries(VUES))
      for (const taille of CASES)
        for (const fuite of [1, 0]) {
          const r = new Regard();
          r.orienter(new THREE.Vector3(...dir));
          r.fuite = fuite;
          cadrer(r, coinsDe(HANGAR), taille, marges);
          f(`${nom}, ${taille.l} × ${taille.h}, fuite ${fuite}`, bornes(aLEcran(r, coinsDe(HANGAR), taille)), taille);
        }
  };

  /*
   * ⚠ Le cas qui a révélé un premier défaut : vue de FACE dans une case en PORTRAIT,
   * le long pan de 30 m sortait des deux côtés. Puis un second : en isométrie, le
   * coin le plus proche touchait le bord bas, avec un tiers de vue vide au-dessus.
   */
  it('tient dans les marges, les touche, et se centre entre elles', () => {
    chaqueVue((nom, b, { l, h }) => {
      const jeu = { gauche: b.gauche - marges.gauche, droite: l - marges.droite - b.droite, haut: b.haut - marges.haut, bas: h - marges.bas - b.bas };
      for (const [cote, j] of Object.entries(jeu)) expect(j, `${nom} : ${cote}`).toBeGreaterThan(-0.5);
      expect(Math.min(jeu.gauche + jeu.droite, jeu.haut + jeu.bas), `${nom} : au plus près`).toBeLessThan(1);
      expect(Math.abs(jeu.gauche - jeu.droite), `${nom} : centré en largeur`).toBeLessThan(0.5);
      expect(Math.abs(jeu.haut - jeu.bas), `${nom} : centré en hauteur`).toBeLessThan(0.5);
    });
  });
});

describe('vue d’ensemble', () => {
  const lieu = (o: Partial<Lieu> = {}): Lieu => ({ boite: HANGAR, files: { files: FILES, boite: HANGAR }, taille: { l: 1100, h: 640 }, coin: { l: 136, h: 166 }, ...o });
  const vue = (d: Direction, l: Lieu, sansFuite = false): Regard => vueDEnsemble(new Regard(), d, sansFuite, l);

  it('montre de face, de côté et de dessus une élévation, sans fuite', () => {
    expect(vue([0, -1, 0], lieu()).fuite).toBe(0);
    expect(vue([0, 0, 1], lieu()).fuite).toBe(0);
    expect(vue([0.8, -0.8, 0.6], lieu()).fuite).toBe(1);
    expect(vue([0.8, -0.8, 0.6], lieu(), true).fuite).toBe(0);
  });

  it('garde le bâtiment hors du coin des commandes', () => {
    for (const [nom, d] of Object.entries(VUES)) {
      const l = lieu();
      const r = vue(d, l);
      for (let u = 0; u <= 1; u += 0.25)
        for (let v = 0; v <= 1; v += 0.25)
          expect(r.tirer(l.taille.l - 136 * u, 166 * v, l.taille).intersectsBox(HANGAR), `${nom} à ${u}, ${v}`).toBe(false);
    }
  });

  it('ne s’occupe pas du coin dans une vue étroite, ni d’un bâtiment vide', () => {
    const etroite = { taille: { l: 300, h: 500 } };
    expect(vue([0.8, -0.8, 0.6], lieu(etroite)).distance).toBeCloseTo(vue([0.8, -0.8, 0.6], lieu({ ...etroite, coin: undefined })).distance, 6);
    const depuis = new Regard();
    expect(vueDEnsemble(depuis, [0, -1, 0], false, lieu({ boite: new THREE.Box3() })).distance).toBe(depuis.distance);
  });

  it('recule pour montrer aussi les files', () => {
    const d: Direction = [0, -1, 0];
    expect(vue(d, lieu()).distance).toBeGreaterThan(vue(d, lieu({ files: null, coin: undefined })).distance);
  });
});

describe('recadrage après modification', () => {
  const boite = (l: number, b: number, h: number, x0 = 0): THREE.Box3 =>
    new THREE.Box3(new THREE.Vector3(x0, 0, 0), new THREE.Vector3(x0 + l, b, h));

  it('recadre quand la portée double : le bâtiment sortirait du champ', () => {
    expect(changeDEchelle(HANGAR, boite(30_000, 40_000, 9_000))).toBe(true);
    expect(changeDEchelle(HANGAR, boite(10_000, 8_000, 5_000))).toBe(true);
  });

  it('recadre quand l’ouvrage se déplace d’un cinquième de sa taille', () => {
    expect(changeDEchelle(HANGAR, boite(30_000, 20_000, 7_000, 12_000))).toBe(true);
  });

  it('ne recadre PAS pour une retouche : on garderait le nœud qu’on examine', () => {
    // Une platine plus épaisse, un débord de 300 mm : l'emprise bouge à peine.
    expect(changeDEchelle(HANGAR, HANGAR.clone())).toBe(false);
    expect(changeDEchelle(HANGAR, boite(30_600, 20_000, 7_100, -300))).toBe(false);
  });

  it('ne décide rien sur un modèle vide', () => {
    expect(changeDEchelle(new THREE.Box3(), HANGAR)).toBe(false);
  });

  it('sait dire que l’ouvrage est sorti de la vue, de loin comme de près', () => {
    for (const fuite of [1, 0]) {
      const r = new Regard();
      r.orienter(new THREE.Vector3(...VUES.iso!));
      r.fuite = fuite;
      cadrer(r, coinsDe(HANGAR), CASES[2]!, { gauche: 20, droite: 20, haut: 20, bas: 20 });
      const sorti = (b: THREE.Box3): boolean => {
        const camera = fuite ? new THREE.PerspectiveCamera() : new THREE.OrthographicCamera();
        r.regler(camera, 1100 / 640, b, 100_000);
        return horsDeVue(b, camera);
      };
      expect([0, 3_000, 15_000, 60_000, -200_000].map((d) => sorti(boite(30_000, 20_000, 7_000, d)))).toEqual([false, false, false, true, true]);
      expect(sorti(new THREE.Box3())).toBe(false);
      // Le nez sur un nœud : dix mètres suffisent.
      r.cible.set(0, 0, 6_000);
      r.distance = 1_600;
      expect(sorti(HANGAR)).toBe(false);
      expect(sorti(boite(30_000, 20_000, 7_000, 10_000))).toBe(true);
    }
  });
});
