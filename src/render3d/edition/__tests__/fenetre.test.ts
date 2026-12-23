import { describe, expect, it } from 'vitest';
import { lexique } from '../../../core/edition3d/lexique';
import type { BoltPlacement } from '../../../core/build/bolts';
import { boulonsDe } from '../../../core/edition3d/ensemble';
import type { Member } from '../../../core/geometry/member';
import { add, scale, v3, type Vec3 } from '../../../core/math/vec3';
import { DIRECTIONS } from '../../ensemble';
import { ETAT } from '../../gpu/table';
import { enVecteur } from '../accrochage';
import { boulonSous, boulonsVisibles } from '../boulons';
import { fenetreEntre, traverse, type Fenetre } from '../../../render2d/cadre';
import { aboutsDansLaFenetre, dansLaFenetre, piecesDansLaFenetre } from '../fenetre';
import { approcher, vueDEssai, type Vue } from './essai';

/** FENÊTRE, CAPTURE ET BOULONS : ce que prend la main, d'un seul geste. */

const barre = (v: Vue, id: string): Member => lexique(v.m).barres.get(id) as Member;
const autour = (v: Vue, pts: readonly Vec3[], marge: number, capture: boolean): Fenetre => {
  const l = pts.map(v.ou);
  const [a, b] = [
    { x: Math.min(...l.map((p) => p.x)) - marge, y: Math.min(...l.map((p) => p.y)) - marge },
    { x: Math.max(...l.map((p) => p.x)) + marge, y: Math.max(...l.map((p) => p.y)) + marge },
  ];
  return capture ? fenetreEntre(b, a) : fenetreEntre(a, b);
};

describe('fenêtre tirée à la main', () => {
  it('de gauche à droite contient, de droite à gauche capture', () => {
    expect(fenetreEntre({ x: 10, y: 10 }, { x: 50, y: 80 }).capture).toBe(false);
    expect(fenetreEntre({ x: 50, y: 80 }, { x: 10, y: 10 })).toMatchObject({ capture: true });
  });

  it('un trait traverse un cadre sans y avoir de bout', () => {
    const c = { x0: 0, y0: 0, x1: 10, y1: 10 };
    expect(traverse(c, -5, 5, 15, 5)).toBe(true);
    expect(traverse(c, -5, 8, 3, 15)).toBe(false);
    expect(traverse(c, 2, 2, 3, 3)).toBe(true);
    expect(traverse(c, 20, 0, 20, 10)).toBe(false);
  });

  it('la fenêtre ne prend que le poteau entier, la capture tout ce qu’elle touche', () => {
    const v = vueDEssai(DIRECTIONS.face);
    const p = barre(v, '2-PG');
    const contenu = piecesDansLaFenetre(v.champ, autour(v, [p.start, p.end], 25, false));
    expect(contenu).toContain('2-PG');
    // Une lisse passe devant, plus longue que la fenêtre : elle n'en est pas.
    const lisse = v.m.members.find((b) => b.mark.startsWith('L') && b.start.y < 0) ?? barre(v, 'PA-g1-3');
    expect(contenu).not.toContain(lisse.id);
    const milieu = scale(add(p.start, p.end), 0.5);
    const touche = piecesDansLaFenetre(v.champ, autour(v, [milieu, add(milieu, v3(0, 0, 300))], 6, true));
    expect(touche).toContain('2-PG');
    // Sans la capture, ce petit cadre ne contient rien d'aussi grand.
    expect(piecesDansLaFenetre(v.champ, autour(v, [milieu, add(milieu, v3(0, 0, 300))], 6, false))).not.toContain('2-PG');
  });

  it('un cadre tout entier à l’intérieur d’une grande tôle la prend en capture', () => {
    const v = vueDEssai(DIRECTIONS.face);
    const p = barre(v, '2-PG');
    approcher(v, scale(add(p.start, p.end), 0.5), 1_200);
    const c = v.ou(scale(add(p.start, p.end), 0.5));
    expect(piecesDansLaFenetre(v.champ, fenetreEntre({ x: c.x + 5, y: c.y + 5 }, { x: c.x - 5, y: c.y - 5 }))).toContain('2-PG');
  });

  it('étirer : les bouts pris dans la fenêtre, et les barres prises entières', () => {
    const v = vueDEssai(DIRECTIONS.face);
    const [p, q] = [barre(v, '2-PG'), barre(v, '3-PG')];
    const tete = aboutsDansLaFenetre(v.champ, [p, q], autour(v, [p.end], 12, true));
    expect(tete.bouts).toEqual([{ piece: '2-PG', bout: 'end' }]);
    expect(tete.entieres).toEqual([]);
    const tout = aboutsDansLaFenetre(v.champ, [p, q], autour(v, [p.start, p.end], 12, true));
    expect(tout.entieres).toEqual(['2-PG']);
  });
});

describe('boulons à l’écran', () => {
  it('se prennent d’un clic, de près, et se rangent dans une fenêtre', () => {
    const v = vueDEssai();
    const l = [...boulonsDe(v.m).values()];
    const b = l.find((x) => x.pieces.some((q) => q.startsWith('2-JG')) || x.pieces.includes('2-PG'));
    if (!b) throw new Error('pas de boulon au genou');
    approcher(v, b.at, 1_500);
    const e = v.ou(b.at);
    const pris = boulonSous(v.champ, v.m, e.x, e.y);
    expect(pris).not.toBeNull();
    expect(pris?.sous.id.startsWith('BOULON@')).toBe(true);
    const visibles = boulonsVisibles(v.champ, v.m);
    expect(visibles.length).toBe(l.length);
    const dans = dansLaFenetre(v.champ, visibles, ([, x]) => enVecteur(x.at), autour(v, [b.at], 8, false));
    expect(dans.map(([id]) => id)).toContain(pris?.sous.id);
    expect(dans.length).toBeLessThan(40);
  });

  it('de loin, un boulon que l’on ne voit pas laisse prendre la pièce qui le porte', () => {
    const v = vueDEssai();
    // Tout le bâtiment à l'écran : une tête de boulon y fait moins d'un pixel.
    for (const b of [...boulonsDe(v.m).values()].slice(0, 60)) {
      const e = v.ou(b.at);
      expect(boulonSous(v.champ, v.m, e.x, e.y)).toBeNull();
    }
  });

  it('un boulon dont toutes les pièces sont cachées ne se prend plus', () => {
    const v = vueDEssai();
    const [id, b] = [...boulonsDe(v.m)][0] as [string, BoltPlacement];
    v.champ.montrer(v.champ.pieces.map((p) => (b.pieces.includes(p.id) ? ETAT.cache : ETAT.opaque)));
    expect(boulonsVisibles(v.champ, v.m).map(([x]) => x)).not.toContain(id);
  });
});
