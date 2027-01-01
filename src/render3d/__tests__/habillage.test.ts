import { describe, expect, it } from 'vitest';
import { enveloppeBom, type EnveloppeBom } from '../../core/bom/enveloppe';
import { buildProject } from '../../core/build/buildProject';
import type { IdPan } from '../../core/build/enveloppe';
import { piecesDe } from '../../core/edition3d/lexique';
import { rotation, translation, type Mouvement } from '../../core/edition3d/mouvement';
import { deplacer } from '../../core/edition3d/mouvoir';
import { distance, v3 } from '../../core/math/vec3';
import { couleurDeTeinte } from '../../core/model/enveloppe';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import type { Ouverture } from '../../core/model/ouvertures';
import type { ProjectParams } from '../../core/model/project';
import { TEMPLATES } from '../../core/model/templates';
import { idDePan } from '../affichage';
import { aretesOuvertes } from '../geometrie/__tests__/fermeture';
import { volume } from '../geometrie/solide';
import { piecesDHabillage } from '../habillage';
import type { PieceVue } from '../pieces';

const percer = (nBays: number, items: Ouverture[]): ProjectParams => ({
  ...DEFAULT_PROJECT,
  grid: { ...DEFAULT_PROJECT.grid, nBays },
  ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items },
});
/** Neuf travées : la descente du milieu tomberait en plein devant le portail. */
const PERCE = percer(9, [
  { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 25000, largeur: 4000, hauteur: 4500, allege: 0 },
  { id: 'P2', face: 'long-pan-droit', type: 'porte', position: 1500, largeur: 1000, hauteur: 2100, allege: 0 },
  { id: 'F1', face: 'pignon-ouest', type: 'chassis', position: 6000, largeur: 2000, hauteur: 1500, allege: 2000 },
]);
const CAS: [string, ProjectParams][] = [...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]), ['percé', PERCE]];

/** Boîte d'une pièce dans le bâtiment (mm) : ses bornes suivant X, Y et Z. */
function boite({ solide, pose: { o, x, y, z } }: PieceVue): readonly (readonly [number, number])[] {
  const p = solide.positions;
  return (['x', 'y', 'z'] as const).map((a) => {
    let [bas, haut] = [Infinity, -Infinity];
    for (let i = 0; i < p.length; i += 3) {
      const v = o[a] + (p[i] as number) * x[a] + (p[i + 1] as number) * y[a] + (p[i + 2] as number) * z[a];
      [bas, haut] = [Math.min(bas, v), Math.max(haut, v)];
    }
    return [bas, haut] as const;
  });
}
const etendue = ([a, b]: readonly [number, number]): number => b - a;
const somme = (l: readonly number[]): number => l.reduce((s, x) => s + x, 0);
const metres = (bom: EnveloppeBom, designation: string): number => bom.faconnes.find((f) => f.designation === designation)?.metres ?? 0;

describe('habillage', () => {
  it.each(CAS)('%s : pans et façonnés fermés, faces dehors', (_nom, p) => {
    for (const x of piecesDHabillage(p)) {
      expect(aretesOuvertes(x.solide), x.id || x.suit.join()).toBe(0);
      expect(volume(x.solide), x.id || x.suit.join()).toBeGreaterThan(0);
    }
  });

  it.each(CAS)('%s : les pans de la nomenclature, à leur teinte dans tous les modes', (_nom, p) => {
    const pieces = piecesDHabillage(p);
    const { pans } = enveloppeBom(p);
    expect(pieces.filter((x) => x.id !== '').map((x) => x.id)).toEqual(pans.map((x) => idDePan(x.id)));
    const connus = new Set(pans.map((x) => idDePan(x.id)));
    for (const x of pieces) {
      // Un façonné suit des pans qui existent : il se cacherait pour toujours sinon.
      if (x.id === '') expect(x.suit.length, 'façonné sans pan').toBeGreaterThan(0);
      for (const id of x.suit) expect(connus.has(id), id).toBe(true);
      const pan = pans.find((q) => idDePan(q.id) === (x.id || x.suit[0]));
      const teinte = parseInt(couleurDeTeinte(p.enveloppe[pan?.nature ?? 'couverture'].teinte).slice(1), 16);
      for (const mode of ['realiste', 'role', 'taux'] as const) expect(x.aspect(mode, null).couleur).toBe(teinte);
    }
  });

  it.each(CAS)('%s : gouttières et descentes de la nomenclature', (_nom, p) => {
    const bom = enveloppeBom(p);
    const gouttieres: number[] = [];
    let descentes = 0;
    for (const x of piecesDHabillage(p)) {
      const pan = x.suit.length === 1 ? bom.pans.find((q) => q.nature === 'couverture' && idDePan(q.id) === x.suit[0]) : undefined;
      if (!pan) continue;
      const [ex, , ez] = boite(x) as [readonly [number, number], readonly [number, number], readonly [number, number]];
      // Tout ce qui est plus bas que l'égout recueille l'eau : la gouttière y file, la descente touche au sol.
      if (ez[1] > pan.origine.z) continue;
      if (ez[0] < 200) descentes += 1;
      else gouttieres.push(etendue(ex));
    }
    expect(descentes).toBe(bom.descentes);
    expect(somme(gouttieres) / 1000).toBeCloseTo(bom.gouttieres, 3);
  });

  it('écarte les descentes des portes', () => {
    const egout = enveloppeBom(PERCE).pans.find((x) => x.id === 'versant-gauche')?.origine.z ?? 0;
    const tuyaux = piecesDHabillage(PERCE)
      .filter((x) => x.suit.join() === idDePan('versant-gauche'))
      .map(boite)
      .filter(([, , z]) => z && z[0] < 200 && z[1] < egout);
    expect(tuyaux).toHaveLength(3);
    for (const [x] of tuyaux) expect(x && (x[1] < 25_000 || x[0] > 29_000)).toBe(true);
  });

  it.each(CAS)('%s : bavettes, angles et encadrements au métré de la nomenclature', (_nom, p) => {
    const bom = enveloppeBom(p);
    const pieds = new Map(bom.pans.filter((x) => x.nature === 'bardage').map((x) => [idDePan(x.id), x]));
    const l = { bavettes: 0, angles: 0, cadres: 0 };
    for (const x of piecesDHabillage(p)) {
      const pan = pieds.get(x.suit[0] ?? '');
      if (!pan) continue;
      const [ex, ey, ez] = boite(x).map(etendue) as [number, number, number];
      if (x.suit.length === 2) l.angles += ez;
      else if ((boite(x)[2]?.[1] ?? 0) < pan.origine.z + 60) l.bavettes += Math.max(ex, ey);
      else l.cadres += 1;
    }
    expect(l.bavettes / 1000).toBeCloseTo(metres(bom, 'Bavette de soubassement'), 3);
    // L'angle suit la pente du toit : à une main près, sur les quatre.
    expect(Math.abs(l.angles / 1000 - metres(bom, 'Angle sortant'))).toBeLessThan(0.1);
    const percements = [...pieds.values()].flatMap((f) => f.percements);
    expect(l.cadres).toBe(somme(percements.map((t) => (t.v0 > 1 ? 4 : 3))));
  });

  it('suit la charpente déplacée d’un bloc, et reste sur ses files sinon', () => {
    const habiller = (t: Mouvement, garder: (id: string) => boolean = () => true): PieceVue[] => {
      const m = buildProject(PERCE);
      const p = { ...PERCE, ...deplacer(PERCE, m, piecesDe(m).filter(garder), t) };
      return piecesDHabillage(p, buildProject(p));
    };
    const ici = piecesDHabillage(PERCE, buildProject(PERCE));
    expect(ici.map((x) => x.pose)).toEqual(piecesDHabillage(PERCE).map((x) => x.pose));
    for (const t of [translation(v3(0, 40_000, 250)), rotation(v3(1000, 2000, 0), v3(0, 0, 1), 30)]) {
      const la = habiller(t);
      expect(la).toHaveLength(ici.length);
      for (const [i, { pose }] of la.entries()) {
        const avant = (ici[i] as PieceVue).pose;
        expect(distance(pose.o, t.point(avant.o))).toBeLessThan(0.01);
        for (const a of ['x', 'y', 'z'] as const) expect(distance(pose[a], t.direction(avant[a]))).toBeLessThan(1e-6);
      }
    }
    // Des pannes levées seules ne sont pas une charpente déplacée : la toiture se pose où elle doit être.
    expect(habiller(translation(v3(0, 0, 900)), (id) => id.startsWith('PA-')).map((x) => x.pose.o)).toEqual(ici.map((x) => x.pose.o));
  });

  it('ne pose que ce que le projet demande', () => {
    const e = DEFAULT_PROJECT.enveloppe;
    const habiller = (couverture: Partial<typeof e.couverture>, bardage: Partial<typeof e.bardage>): PieceVue[] =>
      piecesDHabillage({ ...DEFAULT_PROJECT, enveloppe: { couverture: { ...e.couverture, ...couverture }, bardage: { ...e.bardage, ...bardage } } });
    const pansDe = (l: readonly PieceVue[]): string[] => l.map((x) => x.id).filter((id) => id !== '');
    const faces: IdPan[] = ['long-pan-gauche', 'long-pan-droit', 'pignon-ouest', 'pignon-est'];

    expect(habiller({ enabled: false }, { enabled: false })).toEqual([]);
    expect(pansDe(habiller({ enabled: false }, {}))).toEqual(faces.map(idDePan));
    // Faîtière et rives restent ; gouttières et descentes s'en vont.
    expect(habiller({ gouttieres: false }, { enabled: false })).toHaveLength(2 + 1 + 4);
    // Un seul pignon bardé : deux angles au lieu de quatre.
    expect(habiller({ enabled: false }, { pignonOuest: false }).filter((x) => x.suit.length === 2)).toHaveLength(2);
  });
});
