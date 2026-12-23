import { describe, expect, it } from 'vitest';
import { buildBom } from '../../../core/bom/index';
import { buildProject } from '../../../core/build/buildProject';
import { inscription, type Annotation } from '../../../core/drawing/annotations';
import { buildSheets } from '../../../core/drawing/buildSheets';
import type { DrawEntity } from '../../../core/drawing/scene';
import type { Sheet } from '../../../core/drawing/sheet';
import { runChecks } from '../../../core/checks/index';
import { TEMPLATES } from '../../../core/model/templates';
import { essai, type Essai } from './essai';

/**
 * UNE PLANCHE À PLUSIEURS ÉCHELLES. Une platine s'y dessine au 1:10 à côté d'une
 * élévation au 1:20, une barre de douze mètres y saute ce qui n'a rien à montrer : ce que
 * la main y mesure doit rester vrai.
 */

const p = (TEMPLATES[0] as (typeof TEMPLATES)[number]).build();
const model = buildProject(p);
const dossier = buildSheets(model, p, buildBom(p, model), runChecks(p, model));
const planche = (id: string): Sheet => dossier.find((s) => s.id === id) as Sheet;

const lu = (e: Essai): string => inscription(e.dernier() as Annotation);
const cercles = (s: Sheet): Extract<DrawEntity, { kind: 'cercle' }>[] => s.scene.entities.flatMap((e) => (e.kind === 'cercle' && e.layer === 'contour' ? [e] : []));

describe('sur le détail d’un nœud', () => {
  const s = planche('detail-genou');

  it('le trou de la platine, dessinée à une autre échelle que l’élévation, garde son diamètre', () => {
    const e = essai(s);
    const trou = cercles(s)[0] as { c: { x: number; y: number }; r: number };
    e.tape('CDI');
    // À quarante-cinq degrés : ailleurs, ses axes passent sur lui.
    e.clic(trou.c.x + trou.r * Math.SQRT1_2, trou.c.y + trou.r * Math.SQRT1_2);
    e.clic(trou.c.x + 20, trou.c.y + 20);
    const platine = model.plates.find((pl) => pl.kind === 'platine-about');
    expect(lu(e)).toBe(`Ø${platine?.holes[0]?.d}`);
  });
});
