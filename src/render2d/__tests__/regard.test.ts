import { describe, expect, it } from 'vitest';
import { pt, type Bbox } from '../../core/drawing/scene';
import { RegardSurLaFeuille } from '../regard';

const A3 = { largeur: 420, hauteur: 297 };
const boite = (x0: number, y0: number, x1: number, y1: number): Bbox => ({ min: pt(x0, y0), max: pt(x1, y1) });

function regard(l = 1000, h = 700): RegardSurLaFeuille {
  const r = new RegardSurLaFeuille();
  r.poser(A3);
  r.mesurer(l, h);
  return r;
}

const contient = (r: RegardSurLaFeuille, b: Bbox): boolean => {
  const { min, max } = r.champ;
  return min.x <= b.min.x && min.y <= b.min.y && max.x >= b.max.x && max.y >= b.max.y;
};

describe('regard sur une feuille', () => {
  it('la montre d’abord entière, et passe de l’écran au papier et retour', () => {
    const r = regard();
    expect(contient(r, boite(0, 0, 420, 297))).toBe(true);
    const q = r.aLEcran(pt(120, 80));
    expect(r.auPapier(q.x, q.y).x).toBeCloseTo(120, 9);
    expect(r.auPapier(q.x, q.y).y).toBeCloseTo(80, 9);
    // Y monte sur le papier, et descend à l'écran.
    expect(r.aLEcran(pt(120, 90)).y).toBeLessThan(q.y);
  });

  it('cadre une fenêtre au plus juste, et un repère avec ce qui l’entoure', () => {
    const r = regard();
    const petite = boite(100, 100, 110, 106);
    r.cadrer(petite);
    expect(contient(r, petite)).toBe(true);
    expect(r.champ.max.x - r.champ.min.x).toBeLessThan(12);
    r.cadrer(petite, 'large');
    expect(r.champ.max.x - r.champ.min.x).toBeCloseTo(140, 9);
  });

  it('retient ce qu’on lui demande tant qu’il n’a pas de taille', () => {
    const r = new RegardSurLaFeuille();
    r.poser(A3);
    r.cadrer(boite(100, 100, 110, 106), 'large');
    r.mesurer(1000, 700);
    expect(r.champ.max.x - r.champ.min.x).toBeCloseTo(140, 9);
  });

  it('se rapproche autour du pointeur, et suit la main qui glisse', () => {
    const r = regard();
    const sous = r.auPapier(300, 200);
    r.zoomer(0.5, 300, 200);
    expect(r.auPapier(300, 200).x).toBeCloseTo(sous.x, 9);
    expect(r.auPapier(300, 200).y).toBeCloseTo(sous.y, 9);
    r.glisser(40, -25);
    expect(r.auPapier(340, 175).x).toBeCloseTo(sous.x, 9);
    expect(r.auPapier(340, 175).y).toBeCloseTo(sous.y, 9);
  });

  it('un cadre qui change de taille ne déforme rien', () => {
    const r = regard();
    r.cadrer(boite(100, 100, 200, 170));
    r.mesurer(500, 700);
    const [a, b, c] = [r.aLEcran(pt(150, 130)), r.aLEcran(pt(160, 130)), r.aLEcran(pt(150, 140))];
    expect(b.x - a.x).toBeCloseTo(a.y - c.y, 9);
  });
});
