import { describe, expect, it } from 'vitest';
import { buildProject } from '../../core/build/buildProject';
import { runChecks } from '../../core/checks/index';
import { DEFAULT_PROJECT } from '../../core/model/defaults';
import type { ProjectParams } from '../../core/model/project';
import { resumerVerifications } from '../../core/checks/types';
import { deplacerTout, effacerTout } from '../../core/edition3d/ensemble';
import { translation } from '../../core/edition3d/mouvement';

/**
 * ⚠ La pastille de l'onglet Vérifications et le Parcours ne comptaient que les
 * taux au-delà de 1,00 : une ossature sous αcr = 3, dont aucun taux n'est une
 * vérification, y passait au vert dès que ses taux au premier ordre restaient
 * sous 1,00.
 */
describe('résumé des vérifications porté par les onglets', () => {
  const resume = (p: ProjectParams): ReturnType<typeof resumerVerifications> =>
    resumerVerifications(runChecks(p, buildProject(p)));

  it('signale une ossature hors domaine', () => {
    const ferme: ProjectParams = { ...DEFAULT_PROJECT, truss: { ...DEFAULT_PROJECT.truss, enabled: true } };
    expect(resume(ferme).horsDomaine).toBe(true);
  });

  it('ne signale rien sur une ossature dans le domaine', () => {
    const r = resume(DEFAULT_PROJECT);
    expect(r.horsDomaine).toBe(false);
    expect(r.enDefaut).toBe(0);
    expect(r.tauxMax).toBeGreaterThan(0);
    expect(r).toMatchObject({ tombent: 0, horsCalcul: 0 });
  });

  it('⚠ un poteau effacé à la main : le portique ne tient plus, même si les autres passent', () => {
    const r = effacerTout(DEFAULT_PROJECT, buildProject(DEFAULT_PROJECT), ['2-PG']);
    const x = resume({ ...DEFAULT_PROJECT, freeMembers: r.freeMembers, retouches3d: r.retouches3d });
    expect(x.enDefaut).toBe(0);
    expect(x.tombent).toBe(1);
  });

  it('un portique sorti de son plan n’est pas vérifié : ce n’est pas dire qu’il tombe', () => {
    const r = deplacerTout(DEFAULT_PROJECT, buildProject(DEFAULT_PROJECT), ['2-TG'], translation({ x: 400, y: 0, z: 0 }));
    const x = resume({ ...DEFAULT_PROJECT, freeMembers: r.freeMembers, retouches3d: r.retouches3d });
    expect(x.tombent + x.horsCalcul).toBeGreaterThan(0);
  });
});
