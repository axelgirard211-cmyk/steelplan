import { describe, expect, it } from 'vitest';
import { holeDiameter, tigeDAncrage, type BoltSpec } from '../../model/connections';
import type { ProjectParams } from '../../model/project';
import { TEMPLATES } from '../../model/templates';
import { listerBoulons } from '../bolts';
import { buildProject } from '../buildProject';

/**
 * CHAQUE BOULON SAIT QUI L'A PERCÉ.
 *
 * Un diamètre différent par réglage : le perçage trahit alors l'assemblage dont
 * il vient, et une provenance mal lue se voit sur le premier boulon.
 */
const boulon = (d: BoltSpec['d']): BoltSpec => ({ d, cls: '8.8' });

const reperer = (p: ProjectParams): ProjectParams => ({
  ...p,
  connections: {
    ...p.connections,
    rafterToColumn: { ...p.connections.rafterToColumn, bolt: boulon(24) },
    ridge: { ...p.connections.ridge, bolt: boulon(22) },
    splice: { ...p.connections.splice, enabled: true, bolt: boulon(20) },
    gusset: { ...p.connections.gusset, bolt: boulon(16) },
    secondaryBolt: boulon(12),
  },
  ouvertures: {
    ...p.ouvertures,
    enabled: true,
    items: [{ id: 'P1', face: 'long-pan-droit', type: 'portail', position: 7000, largeur: 3000, hauteur: 3000, allege: 0 }],
  },
});

describe.each(TEMPLATES.map((t) => [t.id, t] as const))('Provenance des boulons, gabarit « %s »', (_id, gabarit) => {
  const p = reperer(gabarit.build());
  const c = p.connections;
  const model = buildProject(p);
  const boulons = listerBoulons(model.members, model.plates);

  it('le perçage de chaque boulon est celui du réglage annoncé', () => {
    const faux = boulons.filter((b) => {
      const attendu =
        b.reglage === 'columnBase'
          ? tigeDAncrage(c.columnBase).dTrou
          : holeDiameter(b.reglage === 'secondaryBolt' ? c.secondaryBolt : c[b.reglage].bolt);
      return b.d !== attendu;
    });
    expect([...new Set(faux.map((b) => `${b.usage} : ${b.reglage}, percé à ${b.d}`))]).toEqual([]);
  });

  it('une tige d’ancrage, et elle seule, vient du pied de poteau', () => {
    expect(boulons.length).toBeGreaterThan(100);
    for (const b of boulons) expect(b.reglage === 'columnBase').toBe(b.kind === 'ancrage');
  });
});
