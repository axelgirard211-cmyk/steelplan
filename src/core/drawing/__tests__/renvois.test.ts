import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';
import { lignesDe, segmentCoupeBoite, type Boite, type Segment } from '../encombrement';
import type { DrawEntity, Pt } from '../scene';
import type { Sheet } from '../sheet';
import { coinsDe } from './textesSuperposes';

/**
 * RENVOIS DE DÉTAIL ET PENTE, sur les coupes et les façades.
 *
 * ⚠ Une traverse en deux tronçons ajoute un renvoi en plein versant : la pente s'écrivait
 * sur sa ligne de rappel, contre sa bulle, ou en travers d'un cercle. Sur un toit raide elle
 * touchait une panne. Rien ne manquait à la planche, et l'on ne savait plus à quoi menait
 * la bulle.
 */

const toit = (grid: Partial<ProjectParams['grid']>): ProjectParams => ({ ...DEFAULT_PROJECT, grid: { ...DEFAULT_PROJECT.grid, ...grid } });
const enDeux = (p: ProjectParams): ProjectParams => ({ ...p, connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true } } });

const PROJETS: readonly (readonly [string, ProjectParams])[] = [
  ...TEMPLATES.map((t) => [t.id, t.build()] as const),
  ['toit raide', toit({ slope: 40, slopeRight: 40 })],
  ['toit raide, traverses en deux', enDeux(toit({ slope: 30, slopeRight: 30 }))],
  ['traverses en deux', enDeux(DEFAULT_PROJECT)],
  ['pentes de 10 et 35 %', toit({ asymmetric: true, slope: 10, slopeRight: 35 })],
  ['pentes de 5 et 20 %, traverses en deux', enDeux(toit({ asymmetric: true, slope: 5, slopeRight: 20 }))],
  ['une pente de 15 %, traverse en deux', enDeux(toit({ roofType: 'monopente', slope: 15 }))],
];

const vues = (p: ProjectParams): Sheet[] => {
  const model = buildProject(p);
  return buildSheets(model, p, buildBom(p, model), runChecks(p, model)).filter((s) => s.kind === 'coupe' || s.kind === 'elevation');
};

const elargie = (l: readonly Pt[], de: number): Boite => {
  const [xs, ys] = [l.map((q) => q.x), l.map((q) => q.y)];
  return { x0: Math.min(...xs) - de, y0: Math.min(...ys) - de, x1: Math.max(...xs) + de, y1: Math.max(...ys) + de };
};
const segments = (e: DrawEntity): Segment[] => (e.layer === 'cadre' || e.layer === 'cartouche' ? [] : lignesDe(e).flatMap((l) => l.slice(1).map((q, i): Segment => [l[i] as Pt, q])));
const nomDe = (e: DrawEntity): string => (e.kind === 'texte' ? `« ${e.texte} »` : `${e.kind} ${e.layer}`);

/** Un demi-millimètre de blanc autour de chaque texte, et de chaque bulle. */
const BLANC = 0.5;

describe('renvois de détail et pente', () => {
  for (const [nom, p] of PROJETS) {
    it(`gardent leur blanc : ${nom}`, () => {
      const touches: string[] = [];
      let bulles = 0;
      let pentes = 0;
      for (const s of vues(p)) {
        const entites = s.scene.entities;
        const contre = (qui: string, b: Boite, siens: ReadonlySet<DrawEntity>): void => {
          for (const e of entites) if (!siens.has(e) && segments(e).some(([a, c]) => segmentCoupeBoite(a, c, b))) touches.push(`${s.id} : ${qui} contre ${nomDe(e)}`);
          for (const e of entites) {
            if (e.kind !== 'texte' || siens.has(e)) continue;
            const t = elargie(coinsDe(e), 0);
            if (t.x0 < b.x1 && b.x0 < t.x1 && t.y0 < b.y1 && b.y0 < t.y1) touches.push(`${s.id} : ${qui} contre ${nomDe(e)}`);
          }
        };
        for (const e of entites) {
          if (e.kind === 'texte' && (e.texte.startsWith('pente ') || e.texte === 'Détail')) {
            pentes += e.texte === 'Détail' ? 0 : 1;
            contre(nomDe(e), elargie(coinsDe(e), BLANC), new Set([e]));
          }
          if (e.kind !== 'cercle' || e.layer !== 'reperage') continue;
          // Une bulle de renvoi : sa lettre, son trait de rappel, et le mot « Détail » à côté.
          const lettre = entites.find((x) => x.kind === 'texte' && Math.hypot(x.at.x - e.c.x, x.at.y - e.c.y) < 0.1);
          const rappel = entites.find((x) => x.kind === 'ligne' && x.layer === 'reperage' && Math.abs(Math.hypot(x.b.x - e.c.x, x.b.y - e.c.y) - e.r) < 0.1);
          if (lettre?.kind !== 'texte' || !/^[A-Z]$/.test(lettre.texte) || !rappel) continue;
          bulles += 1;
          contre(`la bulle ${lettre.texte}`, elargie([{ x: e.c.x - e.r, y: e.c.y - e.r }, { x: e.c.x + e.r, y: e.c.y + e.r }], BLANC), new Set([e, lettre, rappel]));
        }
      }
      expect(touches).toEqual([]);
      expect(bulles, 'des renvois').toBeGreaterThan(1);
      expect(pentes, 'une pente par coupe').toBeGreaterThan(1);
    });
  }
});
