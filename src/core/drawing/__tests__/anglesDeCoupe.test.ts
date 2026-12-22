import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';
import type { DrawEntity } from '../scene';
import type { Sheet } from '../sheet';
import { textesBarres } from './textesSuperposes';

/**
 * ANGLE DE COUPE — le réglage de la scie, écrit à chaque about des plans de pièce
 * et d'assemblage.
 */

type Arc = Extract<DrawEntity, { kind: 'arc' }>;
type Texte = Extract<DrawEntity, { kind: 'texte' }>;

const angles = (s: Sheet): Texte[] => s.scene.entities.filter((e): e is Texte => e.kind === 'texte' && /^\d+(,\d)?°$/.test(e.texte));
const arcsDeCote = (s: Sheet): Arc[] => s.scene.entities.filter((e): e is Arc => e.kind === 'arc' && e.layer === 'cotation');
const degres = (t: Texte): number => parseFloat(t.texte.replace(',', '.'));

describe('angles de coupe', () => {
  for (const g of TEMPLATES) {
    describe(g.id, () => {
      const p = g.build();
      const model = buildProject(p);
      const planches = buildSheets(model, p, buildBom(p, model), runChecks(p, model)).filter((s) => s.kind === 'debit' || s.kind === 'fabrication');

      it('ouvre l’arc de l’angle écrit', () => {
        let vus = 0;
        const faux: string[] = [];
        for (const s of planches) {
          for (const arc of arcsDeCote(s)) {
            const nombre = [...angles(s)].sort((a, b) => Math.hypot(a.at.x - arc.c.x, a.at.y - arc.c.y) - Math.hypot(b.at.x - arc.c.x, b.at.y - arc.c.y))[0] as Texte;
            const ouvert = (Math.abs(arc.a1 - arc.a0) * 180) / Math.PI;
            vus++;
            if (Math.abs(ouvert - degres(nombre)) > 0.1) faux.push(`${s.id} : ${nombre.texte} sur un arc de ${ouvert.toFixed(1)}°`);
          }
        }
        expect(vus, 'des coupes biaises').toBeGreaterThan(0);
        expect(faux).toEqual([]);
      });

      it('écrit l’angle dans un blanc', () => {
        const barres = planches.flatMap((s) => textesBarres(s.scene.entities).filter((t) => t.endsWith('°')).map((t) => `${s.id} : ${t}`));
        expect(barres).toEqual([]);
      });
    });
  }
});
