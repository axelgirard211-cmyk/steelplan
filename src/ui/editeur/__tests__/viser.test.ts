import { describe, expect, it } from 'vitest';
import { HORIZONTALE, VERTICALE } from '../../../core/drawing/viseur2d';
import { pt, type DrawEntity } from '../../../core/drawing/scene';
import { ebaucheDe } from '../commandes/demandes';
import type { Demande } from '../commandes/index';
import { Planche } from '../planche';
import { viseeDe, type Main } from '../viser';
import { feuille, ligne, mot } from './essai';

const point = (d: Partial<Demande> = {}): Demande => ({ invite: 'Point', attend: 'point', ...d });
const main = (x: number, y: number, m: Partial<Main> = {}): Main => ({ p: pt(x, y), k: 0.1, doigt: false, maj: false, verrou: null, ...m });
const REGLAGES = { ortho: false, accrochage: true };
const sur = (entites: readonly DrawEntity[]): Planche => new Planche(feuille(entites), undefined, new Set());

describe('ce que désigne la main sur une planche', () => {
  const p = sur([ligne(10, 10, 50, 10), mot(80, 80, 'P12')]);

  it('ne se prend à rien au repos : elle dit seulement ce qu’il y a dessous', () => {
    const v = viseeDe(p, null, main(10.3, 10.2), REGLAGES);
    expect(v.p).toEqual(pt(10.3, 10.2));
    expect(v.nature).toBe('libre');
    expect(v.sous).toBe(p.objets[0]);
    expect(viseeDe(p, null, main(30, 20), REGLAGES).sous).toBeNull();
  });

  it('se prend au bout d’un trait quand la commande attend un point', () => {
    const v = viseeDe(p, point(), main(10.6, 10.5), REGLAGES);
    expect(v.p).toEqual(pt(10, 10));
    expect(v.brut).toEqual(pt(10.6, 10.5));
    expect(v.nature).toBe('extremite');
  });

  it('au-delà de dix pixels, elle laisse le point là où il est', () => {
    expect(viseeDe(p, point(), main(9, 9), REGLAGES).nature).toBe('libre');
    expect(viseeDe(p, point(), main(9, 9, { k: 0.2 }), REGLAGES).nature).toBe('extremite');
  });

  it('au doigt, elle se prend de plus loin', () => {
    expect(viseeDe(p, point(), main(9, 9, { doigt: true }), REGLAGES).nature).toBe('extremite');
    expect(viseeDe(p, null, main(30, 11), REGLAGES).sous).toBeNull();
    expect(viseeDe(p, null, main(30, 11, { doigt: true }), REGLAGES).sous).not.toBeNull();
  });

  it('accrochage éteint, ou refusé par la commande, elle ne se prend à rien', () => {
    expect(viseeDe(p, point(), main(10.6, 10.5), { ortho: false, accrochage: false }).nature).toBe('libre');
    expect(viseeDe(p, point({ accroche: 'rien' }), main(10.6, 10.5), REGLAGES).nature).toBe('libre');
  });

  it('ne se prend qu’aux cotes quand la commande en continue une', () => {
    const q = sur([ligne(10, 10, 50, 10), ligne(10, 12, 50, 12, 'cotation')]);
    const entre = main(10.1, 10.9, { k: 0.15 });
    expect(viseeDe(q, point({ accroche: 'cotes' }), entre, REGLAGES).p).toEqual(pt(10, 12));
    expect(viseeDe(q, point(), entre, REGLAGES).p).toEqual(pt(10, 10));
  });

  it('se prend aussi à ce que l’on est en train de tracer', () => {
    const d = point(ebaucheDe([pt(100, 100), pt(120, 100), pt(120, 130)]));
    const v = viseeDe(p, d, main(100.4, 99.7), REGLAGES);
    expect(v.p).toEqual(pt(100, 100));
    expect(v.nature).toBe('extremite');
  });
});

describe('les directions que suit la main', () => {
  const vide = sur([]);
  const d = point({ base: pt(100, 100) });

  it('en Ortho, elle ne va qu’à l’horizontale ou à la verticale', () => {
    const o = { ortho: true, accrochage: true };
    expect(viseeDe(vide, d, main(140, 117), o)).toMatchObject({ p: pt(140, 100), suivi: HORIZONTALE });
    expect(viseeDe(vide, d, main(109, 60), o)).toMatchObject({ p: pt(100, 60), suivi: VERTICALE });
  });

  it('Majuscule vaut Ortho, le temps qu’elle est tenue', () => {
    expect(viseeDe(vide, d, main(140, 117), REGLAGES).p).toEqual(pt(140, 117));
    expect(viseeDe(vide, d, main(140, 117, { maj: true }), REGLAGES).p).toEqual(pt(140, 100));
  });

  it('une direction tenue l’emporte, même sur ce que montre la main', () => {
    const v = viseeDe(vide, d, main(140, 117, { maj: true, verrou: VERTICALE }), REGLAGES);
    expect(v).toMatchObject({ p: pt(100, 117), suivi: VERTICALE });
  });

  it('sur une direction tenue, un point accroché donne la hauteur', () => {
    const q = sur([ligne(150, 130, 170, 130)]);
    const v = viseeDe(q, d, main(150.4, 130.3, { verrou: HORIZONTALE }), REGLAGES);
    expect(v).toMatchObject({ p: pt(150, 100), nature: 'extremite', suivi: HORIZONTALE });
  });

  it('suit les directions que propose la commande', () => {
    const biais = { dir: pt(Math.SQRT1_2, Math.SQRT1_2), nom: 'parallèle' };
    const v = viseeDe(vide, point({ base: pt(0, 0), axes: [biais] }), main(50.2, 49.9), REGLAGES);
    expect(v.suivi).toBe(biais);
    expect(v.p.x).toBeCloseTo(v.p.y, 9);
  });
});
