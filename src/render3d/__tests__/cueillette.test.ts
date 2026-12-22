import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildProject } from '../../core/build/buildProject';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import { Cueillette } from '../cueillette';
import type { Plan } from '../geometrie/tranche';
import { emprise } from '../gpu/moteur';
import { piecesDuModele, type PieceVue } from '../pieces';

/**
 * Le rayon doit trouver ce que trouve une recherche bête : tous les triangles de
 * toutes les pièces, dans l'espace, l'un après l'autre.
 */

// Deux travées suffisent, et la recherche bête reste rapide.
const PIECES = piecesDuModele(buildProject({ ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, nBays: 2 } }));
const BOITE = PIECES.reduce((b, p) => b.union(emprise(p)), new THREE.Box3());

function traversees(p: PieceVue, r: THREE.Ray): number[] {
  const { x, y, z, o } = p.pose;
  if (!r.intersectsBox(emprise(p).expandByScalar(1))) return [];
  const { positions: q, indices } = p.solide;
  const sommet = (i: number): THREE.Vector3 =>
    new THREE.Vector3(o.x, o.y, o.z)
      .addScaledVector(x as THREE.Vector3, q[i * 3] as number)
      .addScaledVector(y as THREE.Vector3, q[i * 3 + 1] as number)
      .addScaledVector(z as THREE.Vector3, q[i * 3 + 2] as number);
  const out: number[] = [];
  for (let k = 0; k < indices.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map((j) => sommet(indices[k + j] as number)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const t = r.intersectTriangle(a, b, c, false, new THREE.Vector3());
    if (t) out.push(t.distanceTo(r.origin));
  }
  return out.sort((a, b) => a - b);
}

/** Première matière sur le rayon, coupe comprise : les traversées vont par paires, entrée puis sortie. */
function betement(r: THREE.Ray, plan: Plan | null): { rang: number; t: number } | null {
  let [de, a] = [0, Infinity];
  if (plan) {
    const n = new THREE.Vector3(plan.n.x, plan.n.y, plan.n.z);
    const [cote, pente] = [n.dot(r.origin) - plan.d, n.dot(r.direction)];
    if (pente < 0) de = Math.max(0, -cote / pente);
    else a = -cote / pente;
  }
  let mieux: { rang: number; t: number } | null = null;
  PIECES.forEach((p, rang) => {
    const ts = traversees(p, r);
    for (let k = 0; k + 1 < ts.length; k += 2) {
      const t = Math.max(ts[k] as number, de);
      if ((ts[k + 1] as number) <= de || t >= a) continue;
      if (!mieux || t < mieux.t) mieux = { rang, t };
      break;
    }
  });
  return mieux;
}

/** Des rayons tirés de partout vers le bâtiment, toujours les mêmes. */
const RAYONS = Array.from({ length: 240 }, (_, k) => {
  const h = (n: number): number => (Math.sin((k + 1) * n) * 43_758.5453) % 1;
  const sur = (n: number): number => Math.abs(h(n));
  const centre = BOITE.getCenter(new THREE.Vector3());
  const taille = BOITE.getSize(new THREE.Vector3());
  const vise = centre.clone().add(new THREE.Vector3(h(12.9) * taille.x, h(78.2) * taille.y, h(37.7) * taille.z).multiplyScalar(0.48));
  const d = new THREE.Vector3(h(5.1), h(9.3), -0.15 - sur(3.7)).normalize();
  return new THREE.Ray(vise.clone().addScaledVector(d, -40_000), d);
});

describe('cueillette', () => {
  const c = new Cueillette();
  c.poser(PIECES);

  const comparer = (plan: Plan | null): number => {
    c.couper(plan);
    let touches = 0;
    RAYONS.forEach((r, k) => {
      const [vu, attendu] = [c.toucher(r), betement(r, plan)];
      if (attendu === null) return expect(vu, `rayon ${k}`).toBeNull();
      touches += 1;
      expect(vu?.t, `rayon ${k}`).toBeCloseTo(attendu.t, 1);
      // Deux pièces au contact se touchent au même point : l'une ou l'autre convient.
      if (vu?.rang !== attendu.rang) expect(Math.abs((vu?.t ?? 0) - attendu.t)).toBeLessThan(0.05);
    });
    return touches;
  };

  it('trouve la première pièce sur le rayon', () => {
    expect(comparer(null)).toBeGreaterThan(50);
  });

  it('traverse ce que la coupe a retiré, et s’arrête sur la section tranchée', () => {
    const milieu = BOITE.getCenter(new THREE.Vector3());
    expect(comparer({ n: { x: 0, y: 0, z: 1 }, d: milieu.z })).toBeGreaterThan(15);
    expect(comparer({ n: { x: -1, y: 0, z: 0 }, d: -milieu.x })).toBeGreaterThan(15);
  });

  it('rend la normale de la face touchée, sortant du métal', () => {
    c.couper(null);
    let vues = 0;
    for (const r of RAYONS) {
      const t = c.toucher(r);
      if (!t) continue;
      vues += 1;
      const n = c.normale(t);
      expect(n.length()).toBeCloseTo(1, 6);
      // On touche une face par devant, jamais par derrière.
      expect(n.dot(r.direction)).toBeLessThan(0);
      // Un pas en arrière de la face, on est hors du métal ; un pas en avant, dedans.
      const dehors = new THREE.Ray(t.point.clone().addScaledVector(n, 0.5), n.clone().negate());
      expect(c.toucher(dehors)?.t ?? Infinity).toBeLessThan(0.6);
    }
    expect(vues).toBeGreaterThan(50);

    // La section tranchée regarde du côté de ce qu'on a retiré.
    const milieu = BOITE.getCenter(new THREE.Vector3());
    c.couper({ n: { x: 0, y: 0, z: 1 }, d: 3_000 });
    const poteau = PIECES.findIndex((p) => p.id === '1-PG');
    const o = (PIECES[poteau] as PieceVue).pose.o;
    const t = c.toucher(new THREE.Ray(new THREE.Vector3(o.x + 1.3, o.y + 0.7, milieu.z + 20_000), new THREE.Vector3(0, 0, -1)));
    expect(t?.rang).toBe(poteau);
    expect(t?.facette).toBe(-1);
    expect(t && c.normale(t).z).toBe(1);
    c.couper(null);
  });

  it('ignore les pièces masquées, et rattrape une pièce fine à quelques pixels', () => {
    c.couper(null);
    const r = RAYONS.find((x) => c.toucher(x)) as THREE.Ray;
    const premiere = c.toucher(r)?.rang;
    c.filtrer((rang) => rang !== premiere);
    expect(c.toucher(r)?.rang).not.toBe(premiere);
    c.filtrer((rang) => rang === premiere);
    const p = emprise(PIECES[premiere as number] as PieceVue).getCenter(new THREE.Vector3());
    const large = emprise(PIECES[premiere as number] as PieceVue).getSize(new THREE.Vector3()).length() / 2 + 4;
    // À côté de la pièce, un pixel valant un millimètre : on la saisit quand même.
    const tirer = (dx: number, dy: number): THREE.Ray => new THREE.Ray(p.clone().add(new THREE.Vector3(large + dx, dy, 5_000)), new THREE.Vector3(0, 0, -1));
    expect(c.viser(tirer, 0)).toBeNull();
    expect(c.viser(tirer, large + 4)).not.toBeNull();
    c.filtrer(() => true);
  });
});
