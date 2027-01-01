import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Tailleur, type Solide } from '../../geometrie/solide';
import { Lot } from '../lot';
import { ETAT, MOTIF, Table } from '../table';

/** Tétraèdre d'arête `c`, avec `extra` triangles plats de plus : de quoi changer de taille. */
function solide(c: number, extra = 0): Solide {
  const t = new Tailleur();
  const p = [
    [0, 0, 0],
    [c, 0, 0],
    [0, c, 0],
    [0, 0, c],
  ].map(([x, y, z]) => t.sommet(x as number, y as number, z as number, 0, 0, 1)) as [number, number, number, number];
  t.triangle(p[0], p[2], p[1]);
  t.triangle(p[0], p[1], p[3]);
  t.triangle(p[0], p[3], p[2]);
  t.triangle(p[1], p[2], p[3]);
  for (let k = 0; k < extra; k++) t.triangle(p[0], p[0], p[0]);
  t.arete(0, 0, 0, c, 0, 0);
  return t.solide();
}

/** Ce que la carte lira : chaque triangle, son rang de pièce et ses trois points. */
function lire(l: Lot): { rang: number; points: number[][] }[] {
  const pos = l.surfaces.getAttribute('position');
  const idx = l.surfaces.getIndex();
  const n = l.surfaces.drawRange.count;
  const out: { rang: number; points: number[][] }[] = [];
  for (let k = 0; k < n; k += 3) {
    const i = [0, 1, 2].map((j) => idx?.getX(k + j) as number);
    const rangs = new Set(i.map((x) => pos.getW(x)));
    expect(rangs.size).toBe(1);
    out.push({ rang: [...rangs][0] as number, points: i.map((x) => [pos.getX(x), pos.getY(x), pos.getZ(x)]) });
  }
  return out;
}

/** Rangs des pièces que dessine une géométrie tirée du lot, triangle par triangle. */
const rangsDe = (g: THREE.BufferGeometry): number[] =>
  Array.from({ length: g.drawRange.count / 3 }, (_, k) => g.getAttribute('position').getW(g.getIndex()?.getX(g.drawRange.start + k * 3) as number));

describe('lot', () => {
  it('range les solides bout à bout, chacun sous son rang', () => {
    const l = new Lot();
    expect(l.composer([solide(10), solide(20, 2), solide(30)])).toBe(3);
    const t = lire(l);
    expect(t.map((x) => x.rang)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2]);
    expect(Math.max(...t.filter((x) => x.rang === 1).flatMap((x) => x.points.flat()))).toBe(20);
    expect(l.aretes.drawRange.count).toBe(6);
  });

  it('ne recopie que les pièces changées quand les tailles sont les mêmes', () => {
    const l = new Lot();
    const [a, b, c] = [solide(10), solide(20), solide(30)];
    l.composer([a, b, c]);
    const tampon = l.surfaces.getAttribute('position');
    expect(l.composer([a, solide(25), c])).toBe(1);
    expect(l.surfaces.getAttribute('position')).toBe(tampon);
    const t = lire(l);
    expect(Math.max(...t.filter((x) => x.rang === 1).flatMap((x) => x.points.flat()))).toBe(25);
    expect(Math.max(...t.filter((x) => x.rang === 0).flatMap((x) => x.points.flat()))).toBe(10);
    expect(l.composer([a, l.plages[1]?.solide as Solide, c])).toBe(0);
  });

  it('se recompose quand une pièce arrive, part ou change de taille', () => {
    const l = new Lot();
    l.composer([solide(10), solide(20)]);
    l.composer([solide(10), solide(20, 3), solide(40), solide(50)]);
    expect(lire(l).map((x) => x.rang)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3]);
    l.composer([solide(50)]);
    expect(lire(l)).toHaveLength(4);
    expect(l.aretes.drawRange.count).toBe(2);
    l.composer([]);
    expect(lire(l)).toHaveLength(0);
  });
});

describe('table des pièces', () => {
  const pose = { x: { x: 1, y: 2, z: 3 }, y: { x: 4, y: 5, z: 6 }, z: { x: 7, y: 8, z: 9 }, o: { x: 10, y: 11, z: 12 } };
  const lue = (t: Table, rang: number): number[] => {
    // Même adressage que le nuanceur : 128 pièces par ligne, huit cases chacune.
    const k = ((rang >> 7) * 1024 + (rang & 127) * 8) * 4;
    return [...(t.texture.image.data as unknown as Float32Array).slice(k, k + 32)];
  };

  it('range la pose en trois lignes de matrice', () => {
    const t = new Table();
    t.reserver(300);
    t.poser(200, pose);
    expect(lue(t, 200).slice(0, 12)).toEqual([1, 4, 7, 10, 2, 5, 8, 11, 3, 6, 9, 12]);
    expect(lue(t, 199).every((v) => v === 0)).toBe(true);
  });

  it('garde l’état et la lueur quand on reteint, et tout quand elle grandit', () => {
    const t = new Table();
    t.reserver(10);
    t.montrer(3, ETAT.fantome);
    t.allumer(3, 1);
    t.teinter(3, { couleur: 0xffffff, metal: 0.5, rugosite: 0.25, motif: MOTIF.zinc });
    expect(lue(t, 3).slice(12, 20)).toEqual([1, 1, 1, ETAT.fantome, 0.5, 0.25, MOTIF.zinc, 1]);
    expect(t.reserver(5000)).toBe(true);
    expect(lue(t, 3).slice(12, 20)).toEqual([1, 1, 1, ETAT.fantome, 0.5, 0.25, MOTIF.zinc, 1]);
  });

  it('extrait une pièce sur l’index du lot, plusieurs sur le leur, sans recopier un sommet', () => {
    const l = new Lot();
    l.composer([solide(10), solide(20, 2), solide(30)]);
    const [une, trois] = [new THREE.BufferGeometry(), new THREE.BufferGeometry()];
    l.extraire(une, 1);
    expect(rangsDe(une)).toEqual([1, 1, 1, 1, 1, 1]);
    expect(une.getIndex()).toBe(l.surfaces.getIndex());
    l.extraireTout(trois, [2, 0]);
    expect(rangsDe(trois)).toEqual([2, 2, 2, 2, 0, 0, 0, 0]);
    expect(trois.getAttribute('position')).toBe(l.surfaces.getAttribute('position'));
    // Une sélection qui se réduit garde sa place : rien n'est réalloué.
    const index = trois.getIndex();
    l.extraireTout(trois, [0, 1]);
    expect(trois.getIndex()).toBe(index);
    expect(rangsDe(trois)).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 1, 1]);
    l.extraireTout(trois, [0, 1, 2]);
    expect(rangsDe(trois)).toHaveLength(14);
  });
});
