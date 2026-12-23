import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { TEMPLATES } from '../../model/templates';
import { buildSheets } from '../buildSheets';

/**
 * LES NOMBRES DU DOSSIER.
 *
 * ⚠ Une planche isolée se corrige d'un mot ; le dossier en compte cent, écrites
 * par vingt fichiers. La synthèse et la visserie disaient encore « 128.9 kg » à
 * côté de plans passés à la virgule. Le contrôle lit donc TOUT le dossier.
 */

/** Ce qui porte un point ou un trait sans être un nombre décimal ou négatif. */
const DESIGNATIONS: readonly RegExp[] = [
  /\b(?:4\.6|5\.6|6\.8|8\.8|10\.9|12\.9)\b/g, // classes de boulons
  /\b(?:CHS|SHS|RHS|L|Z|C) ?\d[\d.×x]*/g, // profils : « CHS 60.3×4 »
  /\bEN (?:ISO )?\d[\d-]*/g, // normes : « EN 1993-1-8 »
  /\bDTU \d+\.\d+/g,
  /(?:§|figure|tableau|équations|et) ?[A-Z]?\d+(?:\.\d+)*/g, // renvois : « § 6.3.3 », « équations 6.61 et 6.62 »
];

const nu = (texte: string): string => DESIGNATIONS.reduce((t, motif) => t.replace(motif, ''), texte);

describe.each(TEMPLATES.map((t) => [t.id, t] as const))('Nombres du dossier « %s »', (_id, gabarit) => {
  const p = gabarit.build();
  const model = buildProject(p);
  const textes = buildSheets(model, p, buildBom(p, model), runChecks(p, model)).flatMap((s) =>
    s.scene.entities.flatMap((e) => (e.kind === 'texte' ? [`${s.id} : ${e.texte}`] : [])),
  );

  it('portent la virgule, jamais le point', () => {
    expect(textes.filter((t) => /\d\.\d/.test(nu(t)))).toEqual([]);
  });

  it('portent le vrai signe moins, et jamais « −0 »', () => {
    expect(textes.filter((t) => /(?:^|[\s(=])-\d/.test(nu(t)))).toEqual([]);
    expect(textes.filter((t) => /−0(?:,0+)?(?![\d,])/.test(t))).toEqual([]);
  });

  it('séparent les milliers d’une masse, d’une surface, d’un effort et de toute une liste', () => {
    // « 30548 kg » se lit chiffre à chiffre. Une cote de plan, elle, reste d'un seul tenant.
    expect(textes.filter((t) => /\d{4,}(?:,\d+)? ?(?:kg|m²|kN|N·mm|L )/.test(t))).toEqual([]);
    expect(textes.filter((t) => / : \d{4,},\d+$/.test(t))).toEqual([]);
    expect(textes.filter((t) => /^(?:nomenclature|peinture|colisage|montage-ordre).* : \d{4,}$/.test(t))).toEqual([]);
  });
});
