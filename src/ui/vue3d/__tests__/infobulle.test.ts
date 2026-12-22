import { describe, expect, it } from 'vitest';
import { buildProject } from '../../../core/build/buildProject';
import { runChecks } from '../../../core/checks/index';
import { DEFAULT_PROJECT } from '../../../core/model/defaults';
import { resumer } from '../Infobulle';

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
});
