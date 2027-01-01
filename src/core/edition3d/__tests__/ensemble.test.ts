import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { piece } from '../../build/retouches/__tests__/outils';
import type { StructuralModel } from '../../build/types';
import { add, distance, normalize, scale, v3 } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import type { Retouche } from '../carnet';
import { boulonsDe, changerTout, copierTout, deplacerTout, effacerTout, estUnBoulon, idDuBoulon, retrouver, trousEnFace } from '../ensemble';
import { repeter, translation } from '../mouvement';
import { trousDe } from '../percer';

const M = buildProject(D);
const avec = (p: ProjectParams, r: Retouche): ProjectParams => ({ ...p, freeMembers: r.freeMembers, retouches3d: r.retouches3d });

/** Un boulon du genou de la file 3, et son nom. */
function boulonDuGenou(m: StructuralModel): string {
  const x = [...boulonsDe(m)].find(([, b]) => b.pieces.includes('2-PG') && b.pieces.includes('2-PG-PLA'));
  if (!x) throw new Error('genou sans boulon');
  return x[0];
}

describe('un boulon se désigne comme une pièce', () => {
  it('par l’endroit où porte sa tête, un nom chacun', () => {
    const l = boulonsDe(M);
    expect(l.size).toBe(M.stats.boltCount);
    for (const [id, b] of l) {
      expect(estUnBoulon(id)).toBe(true);
      expect(idDuBoulon(b)).toBe(id);
    }
  });

  it('se retrouve par n’importe lequel des trous qu’il traverse', () => {
    const id = boulonDuGenou(M);
    const b = boulonsDe(M).get(id);
    const trous = trousDe(D, M, '2-PG-PLA').map((h) => trousEnFace(D, M, h));
    const mien = trous.find((l) => b?.pieces.every((x) => l.some((h) => h.piece === x)));
    expect(mien).toHaveLength(b?.pieces.length ?? 0);
    // Par le trou d'en face, on retombe sur les mêmes.
    for (const h of mien ?? []) expect(new Set(trousEnFace(D, M, h).map((x) => x.piece))).toEqual(new Set(b?.pieces));
  });

  it('se déplace : ce sont ses trous qui bougent, dans toutes les pièces qu’il serre', () => {
    const id = boulonDuGenou(M);
    const t = translation(v3(0, 0, 8));
    const r = deplacerTout(D, M, [id], t);
    const n = buildProject(avec(D, r));
    expect(n.stats.boltCount).toBe(M.stats.boltCount);
    expect(n.constats).toEqual([]);
    const avant = boulonsDe(M).get(id);
    const [ou] = retrouver([id], { p: D, m: M }, { p: r, m: n }, t);
    const apres = boulonsDe(n).get(ou ?? '');
    expect(apres && avant && distance(apres.at, add(avant.at, v3(0, 0, 8)))).toBeLessThan(0.1);
    // Les pièces, elles, sont restées.
    expect(piece(n.members, '2-PG').start).toEqual(piece(M.members, '2-PG').start);
  });

  it('pris avec une des pièces qu’il serre, il ne bouge pas deux fois', () => {
    const id = boulonDuGenou(M);
    const t = translation(v3(500, 0, 0));
    const seul = deplacerTout(D, M, ['2-PG'], t);
    expect(deplacerTout(D, M, ['2-PG', id], t).retouches3d).toEqual(seul.retouches3d);
  });

  it('s’efface : ses trous se rebouchent', () => {
    const id = boulonDuGenou(M);
    const n = buildProject(avec(D, effacerTout(D, M, [id])));
    expect(n.stats.boltCount).toBe(M.stats.boltCount - 1);
    expect(piece(n.plates, '2-PG-PLA').holes).toHaveLength(piece(M.plates, '2-PG-PLA').holes.length - 1);
    expect(piece(n.members, '2-PG').holes).toHaveLength(piece(M.members, '2-PG').holes.length - 1);
    expect(n.constats).toEqual([]);
  });

  it('se copie là où il y a de quoi percer, et dit combien tombent à côté', () => {
    const id = boulonDuGenou(M);
    const at = boulonsDe(M).get(id)?.at;
    if (!at) throw new Error('boulon perdu');
    const bas = copierTout(D, M, [id], [translation(v3(0, 0, -1500))]);
    expect(bas.manques).toBe(0);
    // En pleine semelle du poteau, il ne traverse qu'elle : un trou, pas un boulon.
    const n = buildProject(avec(D, bas));
    expect(piece(n.members, '2-PG').holes).toHaveLength(piece(M.members, '2-PG').holes.length + 1);
    expect(copierTout(D, M, [id], [translation(v3(3000, 0, 0))]).manques).toBe(1);
    const reseau = copierTout(D, M, [id], [1, 2].map((k) => repeter(translation(v3(3000, 0, 0)), k)));
    expect(reseau.manques).toBe(1); // À six mètres, il retombe dans le genou voisin.
  });

  it('change de diamètre avec ses trous', () => {
    const id = boulonDuGenou(M);
    const n = buildProject(avec(D, changerTout(D, M, [id], { percage: 26 })));
    const b = [...boulonsDe(n).values()].find((x) => x.d === 26);
    expect(b?.pieces.slice().sort()).toEqual(['2-PG', '2-PG-PLA']);
    expect(n.stats.boltCount).toBe(M.stats.boltCount);
  });
});

describe('retrouver la sélection après la retouche', () => {
  it('suit une barre, son jarret renommé, et les boulons emmenés', () => {
    const b = [...boulonsDe(M)].find(([, x]) => x.pieces.includes('2-PG-PLA'))?.[0] as string;
    const t = translation(v3(750, 0, 0));
    const ids = ['2-PG', '2-TG', '2-JG', b];
    const r = deplacerTout(D, M, ids, t);
    const n = buildProject(avec(D, r));
    const l = retrouver(ids, { p: D, m: M }, { p: r, m: n }, t);
    expect(l).toContain('2-PG');
    expect(l).toContain('2-TG');
    const jarrets = l.filter((id) => n.haunches.some((h) => h.id === id));
    expect(jarrets).toHaveLength(1);
    const boulons = l.filter(estUnBoulon);
    expect(boulons).toHaveLength(1);
    const [avant, apres] = [boulonsDe(M).get(b), boulonsDe(n).get(boulons[0] as string)];
    expect(avant && apres && distance(add(avant.at, v3(750, 0, 0)), apres.at)).toBeLessThan(0.5);
  });

  it('oublie ce qui n’est plus là', () => {
    const r = effacerTout(D, M, ['PA-g3-1']);
    const n = buildProject(avec(D, r));
    expect(retrouver(['PA-g3-1', '2-PG'], { p: D, m: M }, { p: r, m: n })).toEqual(['2-PG']);
  });
});

describe('le sens de la tige', () => {
  it('ne dépend pas de la pièce par laquelle on l’a trouvé', () => {
    for (const b of boulonsDe(M).values()) {
      const bout = add(b.at, scale(normalize(b.axis), b.grip));
      expect(b.axis.z < -0.5 || bout.y < b.at.y + 1e-6 || Math.abs(b.axis.x) > 0.5).toBe(true);
    }
  });
});
