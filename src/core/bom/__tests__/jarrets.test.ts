import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import type { Haunch } from '../../build/types';
import { getProfile } from '../../catalog/index';
import { jarretCouche } from '../../geometry/jarret';
import { v3 } from '../../math/vec3';
import { ATELIER_PAR_DEFAUT } from '../../model/atelier';
import { DEFAULT_PROJECT } from '../../model/defaults';
import { TEMPLATES } from '../../model/templates';
import { calepiner, type Coupe } from '../calepinage';
import { jarretsHorsProfil, longueurTeteBeche } from '../jarrets';

const TRAIT = 3;
type P = readonly [x: number, z: number];

/** Un jarret sous une traverse de pente donnée, racine d'aplomb. */
const jarret = (profileId: string, longueur: number, rootDepth: number, pente: number): Haunch => {
  const n = Math.hypot(1, pente);
  return {
    id: 'J',
    profileId,
    grade: 'S235',
    root: v3(0, 0, 0),
    tip: v3(0, longueur / n, (longueur * pente) / n),
    down: v3(0, 0, -1),
    rootDepth,
    porteur: null,
    mark: 'JA1',
    position: '',
  };
};

const segment = (p: P, a: P, b: P): number => {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
};
/** Distance de deux triangles disjoints : d'un sommet de l'un à un côté de l'autre. */
const distance = (A: readonly P[], B: readonly P[]): number => {
  const vers = (X: readonly P[], Y: readonly P[]): number =>
    Math.min(...X.flatMap((p) => Y.map((q, i) => segment(p, q, Y[(i + 1) % 3] as P))));
  return Math.min(vers(A, B), vers(B, A));
};
const dedans = (p: P, T: readonly P[]): boolean => {
  const cote = T.map((a, i) => {
    const b = T[(i + 1) % 3] as P;
    return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  });
  return cote.every((c) => c > 0) || cote.every((c) => c < 0);
};

/** Les deux jarrets posés dans `longueur` de profil, l'un sur chaque semelle. */
const poses = (h: Haunch, longueur: number): [P[], P[]] => {
  const { semelle, avance, hauteur } = jarretCouche(h);
  const recul = Math.min(0, avance);
  const A: P[] = [[-recul, 0], [semelle - recul, 0], [avance - recul, hauteur]];
  const profil = getProfile(h.profileId).h;
  return [A, A.map(([x, z]): P => [longueur - x, profil - z])];
};
const ecart = (h: Haunch, longueur: number): number => {
  const [A, B] = poses(h, longueur);
  const seCouvrent = A.some((p) => dedans(p, B)) || B.some((p) => dedans(p, A));
  return seCouvrent ? 0 : distance(A, B);
};

const formes = (): Haunch[] => {
  const out: Haunch[] = [];
  for (const [profil, h] of [['IPE 240', 240], ['IPE 360', 360], ['HEA 400', 390]] as const)
    for (const longueur of [400, 900, 1500, 3000])
      for (const part of [0.35, 0.6, 0.85])
        for (const pente of [-0.6, -0.1, 0, 0.1, 0.6]) out.push(jarret(profil, longueur, part * h, pente));
  return out;
};

describe('jarrets — deux se découpent tête-bêche dans une longueur de profil', () => {
  it('laisse entre les deux le passage de la coupe, sans rien demander de plus', () => {
    let auPlusJuste = 0;
    for (const h of formes()) {
      const l = longueurTeteBeche(h, TRAIT);
      const seul = jarretCouche(h).longueur;
      const quoi = `${h.profileId} ${h.rootDepth} × ${h.tip.y.toFixed(0)}`;
      expect(l, quoi).toBeGreaterThanOrEqual(seul - 1e-9);
      // Jamais plus que deux longueurs l'une derrière l'autre.
      expect(l, quoi).toBeLessThan(2 * seul + TRAIT);
      expect(ecart(h, l), quoi).toBeGreaterThanOrEqual(TRAIT - 1e-6);
      // Un millimètre de moins ne suffirait pas, sauf à descendre sous la longueur d'un seul.
      if (l > seul + 1e-6) expect(ecart(h, l - 1), quoi).toBeLessThan(TRAIT);
      else auPlusJuste += 1;
    }
    expect(auPlusJuste).toBeGreaterThan(20);
  });

  it('tire les douze jarrets du hangar courant de six longueurs de 1 588 mm', () => {
    const c = calepiner(buildProject(DEFAULT_PROJECT), ATELIER_PAR_DEFAUT).find((x) => x.profil === 'IPE 360');
    const paires = coupesDe(c).filter((x) => x.mark === 'JA1');
    expect(paires).toHaveLength(6);
    for (const x of paires) expect(x).toMatchObject({ jarrets: 2, longueur: expect.closeTo(1588.3, 1) });
  });
});

const coupesDe = (c: ReturnType<typeof calepiner>[number] | undefined): Coupe[] =>
  c ? [...c.schemas.flatMap((s) => Array.from({ length: s.nombre }, () => s.coupes).flat()), ...c.aLongueur] : [];

describe('jarrets — leur profil se commande', () => {
  it('prélève chaque jarret de chaque exemple dans son profil, une fois et une seule', () => {
    let vus = 0;
    for (const t of TEMPLATES) {
      const model = buildProject(t.build());
      const nombre = new Map<string, number>();
      for (const c of calepiner(model, ATELIER_PAR_DEFAUT)) {
        for (const x of coupesDe(c)) {
          if (!x.jarrets) continue;
          nombre.set(`${x.mark} ${c.profil}`, (nombre.get(`${x.mark} ${c.profil}`) ?? 0) + x.jarrets);
        }
      }
      const attendu = new Map<string, number>();
      for (const h of model.haunches) attendu.set(`${h.mark} ${h.profileId}`, (attendu.get(`${h.mark} ${h.profileId}`) ?? 0) + 1);
      expect(nombre, t.nom).toEqual(attendu);
      vus += model.haunches.length;
    }
    expect(vus).toBeGreaterThan(50);
  });

  it('donne au dernier d’un nombre impair une longueur à lui', () => {
    const auvent = TEMPLATES.find((t) => t.id === 'auvent-monopente');
    const model = buildProject((auvent as (typeof TEMPLATES)[number]).build());
    const ja1 = calepiner(model, ATELIER_PAR_DEFAUT).flatMap(coupesDe).filter((x) => x.mark === 'JA1');
    expect(ja1.map((x) => x.jarrets).sort()).toEqual([1, 2, 2]);
  });

  it('ne tire pas d’un profil un jarret plus haut que son âme, et le nomme', () => {
    // Un IPE 360 offre 360 − 12,7 = 347,3 mm sous sa semelle haute ; 420 mm de racine en demandent 397.
    const p = { ...DEFAULT_PROJECT, frame: { ...DEFAULT_PROJECT.frame, haunch: { enabled: true, length: 1500, depth: 780 } } };
    const model = buildProject(p);
    expect(calepiner(model, ATELIER_PAR_DEFAUT).flatMap(coupesDe).some((x) => x.jarrets)).toBe(false);
    expect(jarretsHorsProfil(model)).toEqual([{ mark: 'JA1', nombre: 12, profil: 'IPE 360' }]);
    expect(jarretsHorsProfil(buildProject(DEFAULT_PROJECT))).toEqual([]);
  });
});
