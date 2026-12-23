import { beforeAll, describe, expect, it } from 'vitest';
import { libelleRole } from '../../bom/debit';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import type { StructuralModel } from '../../build/types';
import { runChecks } from '../../checks/index';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';
import { distanceAuSegment, emprise } from '../geometrie2d';
import { fenetreDe } from '../layout';
import { chevauche, segmentCoupeBoite, textesDeLaScene } from '../encombrement';
import type { DrawEntity } from '../scene';
import type { Sheet } from '../sheet';

/**
 * DÉTAILS D'ASSEMBLAGE — ce que l'atelier regarde pour préfabriquer un nœud.
 *
 * ⚠ Aucun de ces défauts ne faisait échouer quoi que ce soit : les cotes étaient
 * justes, et l'on ne pouvait pas les lire.
 */

interface Cas {
  readonly id: string;
  readonly p: ProjectParams;
  readonly M: StructuralModel;
  readonly details: readonly Sheet[];
  readonly dossier: readonly Sheet[];
}

const CAS: Cas[] = [];

beforeAll(() => {
  for (const t of TEMPLATES) {
    const p = t.build();
    const M = buildProject(p);
    const dossier = buildSheets(M, p, buildBom(p, M), runChecks(p, M));
    CAS.push({ id: t.id, p, M, dossier, details: dossier.filter((s) => s.kind === 'detail') });
  }
});

const cas = (id: string): Cas => CAS.find((c) => c.id === id) as Cas;
const planche = (c: Cas, id: string): Sheet => c.details.find((s) => s.id === id) as Sheet;
const textes = (s: Sheet): string[] => s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [e.texte] : []));

/** Les textes d'un symbole de soudure : sa gorge et sa longueur. */
const deSoudure = (e: DrawEntity): boolean => e.kind === 'texte' && e.hauteur === 2.2 && /^(a\d+|2 × \d+|\d+)$/.test(e.texte);

describe('détails d’assemblage', () => {
  it('nomme chaque pièce du nœud comme la liste de débit', () => {
    // « AT1 » s'appelait échantignolle ici et cornière d'attache là : l'atelier cherchait la seconde pièce.
    for (const c of CAS) {
      const parRepere = new Map(c.M.members.map((m) => [m.mark, m]));
      const nommees = new Set<string>();
      for (const s of c.details) {
        const table = s.scene.entities.flatMap((e) => (e.kind === 'texte' && e.at.x > fenetreDe(s.format).max.x - 144 ? [e] : []));
        for (const e of table) {
          const m = parRepere.get(e.texte);
          if (!m) continue;
          const [designation] = table.filter((x) => Math.abs(x.at.y - e.at.y) < 0.01 && x.at.x > e.at.x).sort((a, b) => a.at.x - b.at.x);
          expect(designation?.texte, `${c.id}, ${s.id}, ${e.texte}`).toBe(`${libelleRole(m)} ${m.profileId}`);
          nommees.add(m.role);
        }
      }
      expect(nommees.size, c.id).toBeGreaterThan(1);
    }
  });

  it('ne pose aucun symbole de soudure sur un trait fort ni sur un autre texte', () => {
    for (const c of CAS) {
      for (const s of c.details) {
        const forts = s.scene.entities.flatMap((e) =>
          e.kind === 'ligne' && e.layer === 'contour'
            ? [[e.a, e.b] as const]
            : e.kind === 'polyligne' && e.layer === 'contour'
              ? e.points.map((q, i) => [q, e.points[(i + 1) % e.points.length] ?? q] as const).slice(0, e.fermee ? undefined : -1)
              : [],
        );
        const gauche = fenetreDe(s.format).max.x - 144;
        const boites = textesDeLaScene(s.scene);
        const entites = s.scene.entities.filter((e) => e.kind === 'texte' && e.layer !== 'cartouche' && e.layer !== 'cadre');
        entites.forEach((e, i) => {
          if (!deSoudure(e) || e.kind !== 'texte' || e.at.x > gauche) return;
          const b = boites[i];
          if (!b) throw new Error('texte sans boîte');
          expect(
            forts.filter(([p, q]) => segmentCoupeBoite(p, q, b)),
            `${c.id} ${s.id} : « ${e.texte} » sur un trait fort`,
          ).toEqual([]);
          const dessous = entites.filter((_, j) => j !== i && chevauche(b, boites[j] as (typeof boites)[number], 0));
          expect(dessous.map((x) => (x.kind === 'texte' ? x.texte : '')), `${c.id} ${s.id} : « ${e.texte} » sur un texte`).toEqual([]);
        });
      }
    }
  });

  it('garde la nomenclature du nœud au-dessus du cartouche', () => {
    // ⚠ Seize lignes descendaient sur le cartouche au nœud d'un auvent.
    for (const c of CAS) {
      for (const s of c.details) {
        const bas = fenetreDe(s.format).min.y;
        const lignes = s.scene.entities.filter((e) => e.kind === 'texte' && e.layer === 'texte' && /angle|bout à bout|Soudure/.test(e.texte));
        expect(lignes.length, `${c.id} ${s.id}`).toBeGreaterThan(0);
        for (const e of lignes) if (e.kind === 'texte') expect(e.at.y, `${c.id} ${s.id} : ${e.texte}`).toBeGreaterThanOrEqual(bas);
      }
    }
  });

  it('n’interrompt chaque barre du genou qu’une fois', () => {
    // La traverse d'un grand jarret monte plus haut que le poteau : le cadre la coupait aussi par le dessus.
    for (const c of CAS) {
      const s = planche(c, 'detail-genou');
      if (!s) continue;
      const ruptures = s.scene.entities.filter((e) => e.kind === 'polyligne' && e.layer === 'contour-fin' && !e.fermee && e.points.length === 6);
      expect(ruptures, c.id).toHaveLength(2);
    }
  });

  it('ne pose aucune bulle sur une cote, ni une cote sur une autre', () => {
    /*
     * ⚠ Au faîtage d'un grand portique, les bulles du bas couvraient la longueur
     * des jarrets, et leur hauteur s'écrivait en travers de cette ligne-là.
     */
    for (const c of CAS) {
      for (const s of c.details) {
        const traits = s.scene.entities.flatMap((e) => (e.kind === 'ligne' && e.layer === 'cotation' ? [[e.a, e.b] as const] : []));
        const nombres = s.scene.entities.flatMap((e) => (e.kind === 'texte' && e.layer === 'cotation' ? [e] : []));
        const bulles = s.scene.entities.flatMap((e) => (e.kind === 'cercle' && e.layer === 'reperage' ? [e] : []));
        for (const b of bulles) {
          expect(traits.filter(([p, q]) => distanceAuSegment(b.c, p, q) < b.r), `${c.id} ${s.id} : bulle sur un trait`).toEqual([]);
        }
        for (const n of nombres) {
          const b = emprise([n]);
          // Rentrée d'un cheveu : la ligne d'une cote passe au ras de son propre nombre.
          const dedans = { x0: b.min.x + 0.3, y0: b.min.y + 0.3, x1: b.max.x - 0.3, y1: b.max.y - 0.3 };
          expect(traits.filter(([p, q]) => segmentCoupeBoite(p, q, dedans)), `${c.id} ${s.id} : « ${n.texte} » barré`).toEqual([]);
        }
      }
    }
  });

  it('nomme et compte le jarret du genou', () => {
    // ⚠ Il était dessiné, coté, et absent du tableau comme des bulles.
    const c = cas('vierge');
    const t = textes(planche(c, 'detail-genou'));
    expect(t.filter((x) => x === 'JA1')).toHaveLength(2);
    expect(t).toContain('Jarret IPE 360');
  });

  it('appelle le sommet d’une toiture à une pente un poteau haut, et y montre sa platine', () => {
    const c = cas('auvent-monopente');
    const s = planche(c, 'detail-faitage');
    expect(s.titre).toMatch(/^Détail [A-Z] — traverse \/ poteau haut$/);
    expect(textes(s).some((x) => /^PLATINE D’ABOUT PL\d+ — 1:\d+$/.test(x))).toBe(true);
    expect(planche(cas('vierge'), 'detail-faitage').titre).toMatch(/faîtage/);
  });

  it('donne deux repères aux deux jarrets d’un auvent, un seul à ceux d’un portique symétrique', () => {
    /*
     * ⚠ Racine d'aplomb, dos parallèle à la traverse : même longueur, même
     * hauteur, et deux triangles différents. Un seul plan de découpe en aurait
     * donné un faux sur deux.
     */
    const reperes = (id: string): string[] => [...new Set(cas(id).M.haunches.map((h) => h.mark))];
    expect(reperes('auvent-monopente')).toEqual(['JA1', 'JA2']);
    expect(reperes('vierge')).toEqual(['JA1']);
  });
});

describe('raidisseurs sur le plan du poteau', () => {
  it('dessine les deux tôles de la paire, de part et d’autre de l’âme', () => {
    const s = cas('vierge').dossier.find((x) => x.id === 'fabrication-PO1A') as Sheet;
    expect(textes(s).some((t) => /^VUE [A-Z] — RD1 — 1:\d+$/.test(t))).toBe(true);
    // Dans la case de la coupe, sous les vues : deux hexagones côte à côte.
    const titre = s.scene.entities.find((e) => e.kind === 'texte' && /^VUE [A-Z] — RD1/.test(e.texte));
    const sous = titre?.kind === 'texte' ? titre.at : { x: 0, y: 0 };
    const hexagones = s.scene.entities.flatMap((e) =>
      e.kind === 'polyligne' && e.fermee && e.layer === 'contour' && e.points.length === 6 && e.points.every((q) => q.y < sous.y && Math.abs(q.x - sous.x) < 40)
        ? [e.points]
        : [],
    );
    expect(hexagones).toHaveLength(2);
    const [a, b] = hexagones.map((pts) => pts.map((q) => q.x)).sort((u, v) => Math.min(...u) - Math.min(...v)) as [number[], number[]];
    expect(Math.max(...a)).toBeLessThan(Math.min(...b));
  });

  it('pointe chaque symbole sur son propre cordon : semelle, puis âme', () => {
    const { M, p } = cas('vierge');
    const po = M.members.find((m) => m.role === 'poteau' && m.start.y === 0 && m.start.x > 1) as (typeof M.members)[number];
    const ss = M.welds.find((w) => w.id === `${po.id}-RDBa-SS`);
    const sa = M.welds.find((w) => w.id === `${po.id}-RDBa-SA`);
    // La semelle visée est celle que pousse le jarret : côté travée.
    expect(ss?.at.y).toBeGreaterThan(100);
    expect(Math.abs(sa?.at.y ?? 99)).toBeLessThan(1);
    expect(p.frame.columnProfile).toBe('IPE 400');
  });
});
