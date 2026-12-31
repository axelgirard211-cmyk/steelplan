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
            // Le nombre qu'on lit sur un arc est celui qui le touche.
            const points = Array.from({ length: 13 }, (_, i) => arc.a0 + ((arc.a1 - arc.a0) * i) / 12).map((a) => ({ x: arc.c.x + arc.r * Math.cos(a), y: arc.c.y + arc.r * Math.sin(a) }));
            const distance = (t: Texte): number => Math.min(...points.map((q) => Math.hypot(t.at.x - q.x, t.at.y - q.y)));
            const nombre = [...angles(s)].sort((a, b) => distance(a) - distance(b))[0] as Texte;
            if (distance(nombre) > 6) faux.push(`${s.id} : ${nombre.texte} loin de son arc`);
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
