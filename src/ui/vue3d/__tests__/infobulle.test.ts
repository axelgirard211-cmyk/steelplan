import { describe, expect, it } from 'vitest';
import { buildEnveloppe } from '../../../core/build/enveloppe';
import { buildProject } from '../../../core/build/buildProject';
import { runChecks } from '../../../core/checks/index';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { resumer, resumerPan } from '../Infobulle';

describe('infobulle', () => {
  const model = buildProject(DEFAULT_PROJECT);
  const rapport = runChecks(DEFAULT_PROJECT, model);

  it('résume chaque pièce du modèle, jamais une autre', () => {
    for (const m of [...model.members, ...model.plates, ...model.haunches]) {
      const r = resumer(model, rapport, m.id);
      expect(r, m.id).not.toBeNull();
      expect([m.mark, 'assemblage' in m ? m.assemblage : m.mark]).toContain(r?.repere);
      expect(r?.mesures).toMatch(/\d.* mm · \d.* kg$/);
    }
    expect(resumer(model, rapport, 'inconnue')).toBeNull();
  });

  it('donne le taux du rapport, et rien quand la pièce n’est pas vérifiée', () => {
    let verifiees = 0;
    for (const m of model.members) {
      const taux = resumer(model, rapport, m.id)?.taux;
      expect(taux?.valeur).toBe(rapport.byMark.get(m.mark));
      if (taux) verifiees += 1;
    }
    expect(verifiees).toBeGreaterThan(0);
  });

  it('dit d’un pan son système, sa teinte et sa surface nette', () => {
    const { enveloppe } = DEFAULT_PROJECT;
    const l = buildEnveloppe(DEFAULT_PROJECT).map((x) => resumerPan(x, enveloppe));
    expect(l.map((r) => r.repere)).toEqual(['Versant gauche', 'Versant droit', 'Long pan gauche', 'Long pan droit', 'Pignon ouest', 'Pignon est']);
    expect(l[0]?.position).toBe(`Bac 63/100, ${enveloppe.couverture.teinte}`);
    expect(l[2]?.position).toBe(`Bac 63/100, ${enveloppe.bardage.teinte}`);
    for (const r of l) expect(r.mesures).toMatch(/^\d.* m² · \d.* kg$/);
  });
});
