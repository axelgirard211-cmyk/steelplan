import { describe, expect, it } from 'vitest';
import { elementsAFabriquer, implantations } from '../../drawing/sheets/element';
import { memberFrame } from '../../geometry/member';
import type { Pt2 } from '../../geometry/section';
import { scale } from '../../math/vec3';
import { DEFAULT_PROJECT as D } from '../../model/defaults';
import type { RetoucheDeTole } from '../../model/retouches3d';
import { buildProject } from '../buildProject';
import { engageDansSonTube, fenteDuPlat } from '../connections/contreventement';
import { piece, retoucher } from '../retouches/__tests__/outils';
import type { Plate, StructuralModel } from '../types';

/** LE PLAT D'ABOUT D'UNE DIAGONALE tiré ou retaillé à la main : la fente du tube, ses cordons et sa fiche suivent. */

const M = buildProject(D);
const TUBE = 'CVT-0-0-d1';
const PLAT = `${TUBE}-PC0`;
const plat = piece(M.plates, PLAT);
const { ax } = memberFrame(piece(M.members, TUBE));

const avec = (r: RetoucheDeTole): StructuralModel => retoucher(D, { toles: { [PLAT]: r } });
const fentes = (m: StructuralModel): number[] => (piece(m.members, TUBE).fentes ?? []).map((f) => Math.round(f.longueur));
const cordons = (m: StructuralModel): string[] => m.welds.filter((w) => w.between[1] === PLAT).map((w) => `${w.id.slice(PLAT.length)} ${Math.round(w.length)}`);

describe('la fente d’un plat retouché', () => {
  it('se lit entre les parois du tube, où que l’on tire un coin du plat', () => {
    expect([fentes(M), cordons(M)]).toEqual([[100, 100], ['-SO1 100', '-SO2 100']]);
    // Le coin engagé, tiré vingt mètres à côté : sa pointe ne passe plus dans le tube.
    const [coin, ...reste] = plat.outline as [Pt2, Pt2, Pt2, Pt2];
    expect(coin.y).toBeGreaterThan(0);
    const m = avec({ contour: [{ y: 8000, z: -20000 }, ...reste] });
    expect(engageDansSonTube(piece(m.members, TUBE), piece(m.plates, PLAT))).toBe(true);
    for (const l of fentes(m)) expect(l).toBeLessThan(150);
    // Le long du tube, il ne fend jamais plus que le tube.
    const { longueur } = fenteDuPlat(piece(M.members, TUBE), { ...plat, outline: [{ y: 40000, z: -45 }, { y: 40000, z: 45 }, ...reste.slice(1)] });
    expect(longueur).toBeLessThan(11000);
  });

  it('disparaît quand le plat sort du tube, et le plat devient une tôle comme une autre', () => {
    const m = avec({ deplacement: scale(ax, -400) });
    expect(fentes(m)).toEqual([100]);
    expect(cordons(m)).toEqual(['-SO 90']);
    expect(m.constats.filter((c) => c.nature === 'volante').map((c) => c.piece)).toEqual([PLAT]);
    const pose = (x: StructuralModel): readonly (Plate | null)[] => {
      const e = elementsAFabriquer(x).find((y) => y.toles.some((t) => t.id === PLAT));
      if (!e) throw new Error('élément absent');
      return implantations(e).map((i) => (i.fente ? i.pl : null));
    };
    expect(pose(M).filter((x) => x === null)).toHaveLength(0);
    expect(pose(m).filter((x) => x === null)).toHaveLength(1);
  });
});
