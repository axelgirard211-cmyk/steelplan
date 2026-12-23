import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { buildSheets } from '../../drawing/buildSheets';
import type { Sheet } from '../../drawing/sheet';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { comparerPlanches } from '../planches';

const D = DEFAULT_PROJECT;
const dossier = (p: ProjectParams): Sheet[] => {
  const model = buildProject(p);
  return buildSheets(model, p, buildBom(p, model), runChecks(p, model));
};
const DEPART = dossier(D);

describe('planches à réémettre', () => {
  it('ne réémet rien quand seuls l’indice et la date du cartouche changent', () => {
    /*
     * ⚠ Le cartouche porte l'indice, la date et le rang : ils changent sur TOUTES
     * les planches à chaque diffusion. Les compter ferait réémettre le dossier
     * entier à chaque fois, et la liste ne servirait plus à rien.
     */
    const p: ProjectParams = {
      ...D,
      meta: {
        ...D.meta,
        indice: 'B',
        date: '2027-01-15',
        revisions: [{ indice: 'B', date: '2027-01-15', objet: 'Mise à jour', auteur: 'AB' }],
      },
    };
    const c = comparerPlanches(DEPART, dossier(p));
    expect(c.planches).toEqual([]);
    expect(c.inchangees).toBe(DEPART.length);
  });

  it('ne garde que les planches dont le dessin a changé', () => {
    const p: ProjectParams = {
      ...D,
      connections: { ...D.connections, columnBase: { ...D.connections.columnBase, thickness: 30 } },
    };
    const c = comparerPlanches(DEPART, dossier(p));
    const ids = c.planches.map((x) => x.id);
    expect(ids).toContain('fabrication-PO1A');
    // Une panne ne touche pas le pied de poteau : sa planche de débit reste bonne.
    expect(ids).not.toContain('debit-PA1');
    expect(c.inchangees).toBeGreaterThan(DEPART.length / 2);
    expect(c.inchangees + c.planches.filter((x) => x.statut !== 'supprimee').length).toBe(c.total);
  });

  it('nomme les planches nouvelles et celles qui disparaissent', () => {
    const p: ProjectParams = { ...D, secondary: { ...D.secondary, rails: { ...D.secondary.rails, enabled: false } } };
    const c = comparerPlanches(DEPART, dossier(p));
    const supprimees = c.planches.filter((x) => x.statut === 'supprimee');
    expect(supprimees.map((x) => x.id)).toContain('debit-LI1');
    expect(supprimees.every((x) => x.rang === null)).toBe(true);
  });
});
