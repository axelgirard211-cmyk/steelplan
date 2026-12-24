import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildProject } from '../../core/build/buildProject';
import type { StructuralModel } from '../../core/build/types';
import { blocDeplace } from '../../core/edition3d/bloc';
import { piecesDe } from '../../core/edition3d/lexique';
import { rotation, translation, type Mouvement } from '../../core/edition3d/mouvement';
import { deplacer } from '../../core/edition3d/mouvoir';
import { distance, v3 } from '../../core/math/vec3';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import { projection } from '../calque';
import { vueDEnsemble, type Direction } from '../ensemble';
import { croisements, filesDe, placerFiles, poserFiles, portiquesDe, solDesFiles, type Files } from '../files';
import { emprise, piecesDuModele } from '../pieces';
import { Regard } from '../regard';

const BOITE = new THREE.Box3(new THREE.Vector3(-200, -300, 0), new THREE.Vector3(30_200, 20_300, 7_000));
const FILES = { x: [0, 6_000, 12_000, 18_000, 24_000, 30_000], y: [0, 20_000] };
const TAILLE = { l: 1100, h: 640 };

function bulles(direction: Direction, files = FILES, regler: (r: Regard) => void = () => undefined) {
  const posees = { files, boite: BOITE };
  const r = vueDEnsemble(new Regard(), direction, false, { boite: BOITE, files: posees, taille: TAILLE, coin: undefined });
  regler(r);
  const camera = r.parallele ? new THREE.OrthographicCamera() : new THREE.PerspectiveCamera();
  r.regler(camera, TAILLE.l / TAILLE.h, BOITE, 100_000);
  const projeter = projection(camera, TAILLE.l, TAILLE.h);
  return { liste: placerFiles(posees, camera, projeter), projeter, r };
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

  it('les garde au sol quand il n’y a plus une pièce', () => {
    const sol = solDesFiles(FILES);
    expect([sol.min.toArray(), sol.max.toArray()]).toEqual([[0, 0, 0], [30_000, 20_000, 0]]);
    expect(solDesFiles(null).isEmpty()).toBe(true);
    const r = vueDEnsemble(new Regard(), [0.8, -0.8, 0.6], false, { boite: sol, files: { files: FILES, boite: sol }, taille: TAILLE, coin: undefined });
    const camera = new THREE.PerspectiveCamera();
    r.regler(camera, TAILLE.l / TAILLE.h, sol, 100_000);
    expect(placerFiles({ files: FILES, boite: sol }, camera, projection(camera, TAILLE.l, TAILLE.h)).map((b) => b.libelle).join(' ')).toBe('1 2 3 4 5 6 A B');
  });

  it('ne pose rien autour d’un bâtiment vide', () => {
    const camera = new THREE.PerspectiveCamera();
    expect(placerFiles({ files: FILES, boite: new THREE.Box3() }, camera, projection(camera, 100, 100))).toEqual([]);
  });
});

describe('les files d’un bâtiment déplacé d’un bloc', () => {
  const D = DEFAULT_PROJECT;
  const enPlace = buildProject(D);
  const mener = (t: Mouvement): { readonly m: StructuralModel; readonly files: Files } => {
    const p = { ...D, ...deplacer(D, enPlace, piecesDe(enPlace), t) };
    const m = buildProject(p);
    return { m, files: filesDe(D.grid, blocDeplace(p, m)) };
  };
  const autour = (m: StructuralModel): THREE.Box3 =>
    piecesDuModele(m).reduce((b, p) => (p.famille === 'cordon' ? b : b.union(emprise(p))), new THREE.Box3());
  const quart = (n: number, centre = v3(1000, 2000, 0)): Mouvement => rotation(centre, v3(0, 0, 1), 90 * n);
  const GESTES: readonly (readonly [string, Mouvement])[] = [
    ['avancé de trois mètres, et relevé', translation(v3(3000, -500, 1200))],
    ['tourné d’un quart', quart(1)],
    ['tourné de trente degrés', quart(1 / 3)],
  ];

  it.each(GESTES)('le suivent, au pied de ses poteaux : %s', (_, t) => {
    const { files } = mener(t);
    croisements(files).forEach((q, i) => expect(distance(q, t.point(croisements(filesDe(D.grid))[i]!)), `croisement ${i}`).toBeLessThan(0.01));
  });

  it.each(GESTES)('s’y tiennent comme elles se tenaient, pour qui le suit : %s', (_, t) => {
    const { m, files } = mener(t);
    const [ici, la] = [poserFiles(filesDe(D.grid), piecesDuModele(enPlace), autour(enPlace)), poserFiles(files, piecesDuModele(m), autour(m))];
    // ⚠ Mesuré dans les axes de la vue, un bâtiment tourné de trente degrés écartait ses bulles de dix mètres.
    for (const coin of ['min', 'max'] as const) expect(la.boite[coin].distanceTo(ici.boite[coin])).toBeLessThan(0.01);

    const [x, y, z, o] = [t.direction(v3(1, 0, 0)), t.direction(v3(0, 1, 0)), t.direction(v3(0, 0, 1)), t.point(v3(0, 0, 0))];
    const suivre = new THREE.Matrix4().set(x.x, y.x, z.x, o.x, x.y, y.y, z.y, o.y, x.z, y.z, z.z, o.z, 0, 0, 0, 1);
    for (const direction of [[0.8, -0.8, 0.6], [0, -1, 0], [0, 0, 1], [-0.3, 0.9, 0.2]] satisfies Direction[]) {
      const r = vueDEnsemble(new Regard(), direction, false, { boite: ici.boite, files: ici, taille: TAILLE, coin: undefined });
      const camera = r.parallele ? new THREE.OrthographicCamera() : new THREE.PerspectiveCamera();
      r.regler(camera, TAILLE.l / TAILLE.h, ici.boite, 100_000);
      const avant = placerFiles(ici, camera, projection(camera, TAILLE.l, TAILLE.h));
      camera.matrixWorld.premultiply(suivre);
      camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
      const apres = placerFiles(la, camera, projection(camera, TAILLE.l, TAILLE.h));
      expect(apres.map((b) => b.libelle)).toEqual(avant.map((b) => b.libelle));
      for (const [i, b] of apres.entries()) expect(Math.hypot(b.centre.x - avant[i]!.centre.x, b.centre.y - avant[i]!.centre.y), `${b.libelle}, vue de ${direction}`).toBeLessThan(0.05);
    }
  });

  it('se cadrent avec lui dans la vue d’ensemble', () => {
    const { m, files } = mener(quart(1 / 3));
    const boite = autour(m);
    const posees = poserFiles(files, piecesDuModele(m), boite);
    const r = vueDEnsemble(new Regard(), [0.8, -0.8, 0.6], false, { boite, files: posees, taille: TAILLE, coin: undefined });
    const camera = new THREE.PerspectiveCamera();
    r.regler(camera, TAILLE.l / TAILLE.h, boite, 100_000);
    const l = placerFiles(posees, camera, projection(camera, TAILLE.l, TAILLE.h));
    expect(l.map((b) => b.libelle).join(' ')).toBe('1 2 3 4 5 6 A B');
    for (const { libelle, centre } of l) expect(centre.x > 11 && centre.x < TAILLE.l - 11 && centre.y > 11 && centre.y < TAILLE.h - 11, `${libelle} : hors de la vue`).toBe(true);
  });

  it('se coupent d’équerre là où elles sont ; aucune ne se prend de face dans un bâtiment en biais', () => {
    const stations = filesDe(D.grid).x;
    const coupes = (t: Mouvement): [string, number[]] => {
      const { axe, places } = portiquesDe(mener(t).files);
      expect(places.map((p) => p.nom)).toEqual(places.map((_, i) => `${i + 1}`));
      return [axe, places.map((p) => Math.round(p.q) + 0)];
    };
    expect(portiquesDe(filesDe(D.grid))).toEqual({ axe: 'x', places: stations.map((q, i) => ({ nom: `${i + 1}`, q })) });
    expect(coupes(translation(v3(3000, 700, 0)))).toEqual(['x', stations.map((x) => x + 3000)]);
    expect(coupes(quart(1, v3(0, 0, 0)))).toEqual(['y', stations]);
    // D'un demi-tour, la file 1 est au bout : les noms restent aux portiques.
    expect(coupes(quart(2, v3(0, 0, 0)))).toEqual(['x', stations.map((x) => 0 - x)]);
    expect(coupes(quart(1 / 3))).toEqual(['x', []]);
    expect(coupes(quart(2 / 3))).toEqual(['y', []]);
  });
});
