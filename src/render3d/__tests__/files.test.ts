import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import { projection } from '../calque';
import { vueDEnsemble, type Direction } from '../ensemble';
import { filesDe, placerFiles } from '../files';
import { Regard } from '../regard';

const BOITE = new THREE.Box3(new THREE.Vector3(-200, -300, 0), new THREE.Vector3(30_200, 20_300, 7_000));
const FILES = { x: [0, 6_000, 12_000, 18_000, 24_000, 30_000], y: [0, 20_000] };
const TAILLE = { l: 1100, h: 640 };

function bulles(direction: Direction, files = FILES, regler: (r: Regard) => void = () => undefined) {
  const r = vueDEnsemble(new Regard(), direction, false, { boite: BOITE, files, taille: TAILLE, coin: undefined });
  regler(r);
  const camera = r.parallele ? new THREE.OrthographicCamera() : new THREE.PerspectiveCamera();
  r.regler(camera, TAILLE.l / TAILLE.h, BOITE, 100_000);
  const projeter = projection(camera, TAILLE.l, TAILLE.h);
  return { liste: placerFiles(files, BOITE, camera, projeter), projeter, r };
}

const noms = (d: Direction): string => bulles(d).liste.map((b) => b.libelle).join(' ');

describe('files du bâtiment', () => {
  it('prend les files de la trame du projet', () => {
    const f = filesDe(DEFAULT_PROJECT.grid);
    expect(f.x).toHaveLength(DEFAULT_PROJECT.grid.nBays + 1);
    expect(f.y).toEqual([0, DEFAULT_PROJECT.grid.span]);
  });

  it('nomme les portiques 1, 2, 3… et les longs pans A, B', () => {
    expect(noms([0.8, -0.8, 0.6])).toBe('1 2 3 4 5 6 A B');
    expect(noms([0, 0, 1])).toBe('1 2 3 4 5 6 A B');
    // De face, on voit les portiques ; A et B se superposent, et n'y diraient rien.
    expect(noms([0, -1, 0])).toBe('1 2 3 4 5 6');
    expect(noms([-1, 0, 0])).toBe('A B');
    // De dessous, le sol est devant : rien à y poser.
    expect(noms([0, 0, -1])).toBe('');
  });

  it('range les portiques dans le sens où on les voit', () => {
    const x = (d: Direction): number[] => bulles(d).liste.filter((b) => /\d/.test(b.libelle)).map((b) => b.centre.x);
    expect(x([0, -1, 0])).toEqual([...x([0, -1, 0])].sort((a, b) => a - b));
    // Vue de l'arrière, la file 1 est à droite.
    expect(x([0, 1, 0])).toEqual([...x([0, 1, 0])].sort((a, b) => b - a));
  });

  it('les tient hors du bâtiment et dans la vue, d’où qu’on regarde', () => {
    for (let a = 0; a < 360; a += 15)
      for (const site of [0.05, 0.4, 0.9, 1.4]) {
        const d: Direction = [Math.cos((a * Math.PI) / 180) * Math.cos(site), Math.sin((a * Math.PI) / 180) * Math.cos(site), Math.sin(site)];
        const { liste, r } = bulles(d);
        expect(liste.length, `azimut ${a}, site ${site}`).toBeGreaterThan(0);
        for (const { libelle, centre } of liste) {
          const ici = `${libelle}, azimut ${a}, site ${site}`;
          expect(r.tirer(centre.x, centre.y, TAILLE).intersectsBox(BOITE), `${ici} : devant le bâtiment`).toBe(false);
          expect(centre.x > 11 && centre.x < TAILLE.l - 11 && centre.y > 11 && centre.y < TAILLE.h - 11, `${ici} : hors de la vue`).toBe(true);
        }
      }
  });

  it('en saute à pas régulier quand elles se chevaucheraient', () => {
    const x = Array.from({ length: 81 }, (_, k) => k * 375);
    const { liste } = bulles([0, -1, 0], { x, y: [0, 20_000] });
    const n = liste.map((b) => Number(b.libelle));
    const pas = (n[1] as number) - (n[0] as number);
    expect(n[0]).toBe(1);
    expect(pas).toBeGreaterThan(1);
    n.slice(1).forEach((v, k) => expect(v - (n[k] as number)).toBe(pas));
    for (const [k, b] of liste.slice(1).entries()) {
      const a = liste[k] as (typeof liste)[number];
      expect(Math.hypot(a.centre.x - b.centre.x, a.centre.y - b.centre.y)).toBeGreaterThan(22);
    }
  });

  it('n’en montre pas depuis l’intérieur', () => {
    const { liste } = bulles([0.8, -0.8, 0.6], FILES, (r) => {
      r.cible.set(15_000, 10_000, 1_800);
      r.distance = 3_000;
      r.site = 0;
    });
    expect(liste).toEqual([]);
  });

  it('ne pose rien autour d’un bâtiment vide', () => {
    const camera = new THREE.PerspectiveCamera();
    expect(placerFiles(FILES, new THREE.Box3(), camera, projection(camera, 100, 100))).toEqual([]);
  });
});
