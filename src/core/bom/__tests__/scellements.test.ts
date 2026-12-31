import { describe, expect, it } from 'vitest';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { Ouverture } from '../../model/ouvertures';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { boltList } from '../boulonnerie';
import { piedsDuBatiment, scellements } from '../scellements';

/**
 * CE QUE LE MAÇON SCELLE — par pied, puis par type de scellement.
 *
 * ⚠ Le dossier disait où percer la platine et combien de tiges commander, jamais
 * où les sceller ni de combien les laisser dépasser.
 */

const P = DEFAULT_PROJECT;
const ouvert = (...items: Ouverture[]): ProjectParams => ({ ...P, ouvertures: { enabled: true, profile: 'UPE 160', grade: 'S235', items } });
const PORTAIL: Ouverture = { id: 'P1', face: 'long-pan-gauche', type: 'portail', position: 7000, largeur: 4000, hauteur: 4500, allege: 0 };
const EN_PIGNON: Ouverture = { id: 'P2', face: 'pignon-est', type: 'porte', position: 6500, largeur: 1000, hauteur: 2200, allege: 0 };
const CAS: [string, ProjectParams][] = [
  ...TEMPLATES.map((t): [string, ProjectParams] => [t.id, t.build()]),
  ['percé', ouvert(PORTAIL, EN_PIGNON)],
];

describe('pieds du bâtiment', () => {
  it.each(CAS)('%s : les poteaux portent les mêmes repères que la descente de charges, aux mêmes endroits', (_nom, p) => {
    const M = buildProject(p);
    const poteaux = piedsDuBatiment(M, p).filter((x) => x.porteur.role === 'poteau');
    const appuis = runChecks(p, M).reactions;
    const ou = (repere: string, x: number, y: number): string => `${repere} ${Math.round(x)} ${Math.round(y)}`;
    expect(poteaux.map((x) => ou(x.repere, x.platine.origin.x, x.platine.origin.y)).sort()).toEqual(appuis.map((a) => ou(a.repere, a.x, a.y)).sort());
  });

  it.each(CAS)('%s : aucune platine de pied n’est oubliée', (_nom, p) => {
    const M = buildProject(p);
    expect(piedsDuBatiment(M, p)).toHaveLength(M.plates.filter((pl) => pl.kind === 'platine-pied').length);
  });

  it('suit les files, A puis B, avant les potelets', () => {
    const reperes = piedsDuBatiment(buildProject(P), P).map((x) => x.repere);
    expect(reperes.slice(0, 13)).toEqual(['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'PT1']);
  });
});

describe('types de scellement', () => {
  it.each(CAS)('%s : les tiges à sceller sont celles de la liste de boulonnerie, une à une', (_nom, p) => {
    const M = buildProject(p);
    const parDesignation = new Map<string, number>();
    for (const t of scellements(M, p)) {
      const d = `Tige d’ancrage M${t.tige.d}×${t.tige.longueur} ${t.tige.classe}`;
      parDesignation.set(d, (parDesignation.get(d) ?? 0) + t.tiges.length * t.pieds.length);
    }
    const commandees = boltList(p, M).filter((l) => l.piece === 'ancrage');
    expect([...parDesignation].sort()).toEqual(commandees.map((l) => [l.designation, l.count]).sort());
  });

  it('donne l’arase du béton et ce qui dépasse, platine par platine', () => {
    const [poteaux, potelets] = scellements(buildProject(P), P);
    // Platine de 25 et 30 de calage : la tige sort de 25 + 30 + 2 × 24 mm.
    expect(poteaux).toMatchObject({ mark: 'PP1', arase: -55, scellement: 500, depassement: 103, deport: 0 });
    // Platine de potelet de 15 mm : le béton monte de 10 mm au pignon.
    expect(potelets).toMatchObject({ mark: 'PP2', arase: -45, scellement: 500, depassement: 93, deport: 0 });
    expect(poteaux!.pieds).toHaveLength(12);
    expect(potelets!.pieds).toHaveLength(6);
  });

  it('place les tiges depuis les axes de files', () => {
    const [poteaux, potelets] = scellements(buildProject(P), P);
    expect(poteaux!.tiges.map((t) => [Math.round(t.x), Math.round(t.y)])).toEqual([[-130, -230], [130, -230], [-130, 230], [130, 230]]);
    // Pied de potelet : deux tiges sur l'axe du pignon, de part et d'autre de l'âme.
    expect(potelets!.tiges.map((t) => [Math.round(t.x), Math.round(Math.abs(t.y))])).toEqual([[0, 45], [0, 45]]);
  });

  it('donne le déport des montants d’ouverture, en dehors de l’axe de façade', () => {
    const p = ouvert(PORTAIL, EN_PIGNON);
    const M = buildProject(p);
    const montants = scellements(M, p).filter((t) => t.pieds[0]!.porteur.role === 'chevetre');
    expect(montants.length).toBeGreaterThanOrEqual(2);
    for (const t of montants) {
      expect(t.deport).toBeGreaterThan(50);
      for (const x of t.pieds) {
        const { x: X, y: Y } = x.platine.origin;
        const dehors = x.porteur.id.includes('P1') || Y < 0 ? -Y : X - 30_000;
        expect(dehors, x.repere).toBeCloseTo(t.deport, 6);
      }
    }
  });

  it('réunit en un type les pieds qui se scellent pareil, quel que soit le côté du bâtiment', () => {
    // Deux portails face à face : même platine, même déport, l'un vers −Y, l'autre vers +Y.
    const p = ouvert(PORTAIL, { ...PORTAIL, id: 'P3', face: 'long-pan-droit' });
    const montants = scellements(buildProject(p), p).filter((t) => t.pieds[0]!.porteur.role === 'chevetre');
    expect(montants).toHaveLength(1);
    expect(montants[0]!.pieds).toHaveLength(4);
  });
});
