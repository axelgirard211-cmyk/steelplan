import { describe, expect, it } from 'vitest';
import { buildBom } from '../../bom/index';
import { valoriser } from '../../bom/valorisation';
import { buildProject } from '../../build/buildProject';
import { runChecks } from '../../checks/index';
import { bilan } from '../../comparaison/bilan';
import type { CoupDoeil } from '../../comparaison/coupDoeil';
import { TEMPLATES } from '../../model/templates';
import { executer } from '../calculs';

const rien = (): void => undefined;

describe('calculs servis au fil de fond', () => {
  it('donne à l’en-tête les taux, la masse et le prix que montrent les onglets', () => {
    for (const t of TEMPLATES) {
      const p = t.build();
      const model = buildProject(p);
      const bom = buildBom(p, model);
      const rapport = runChecks(p, model);
      const e = executer({ tache: 'coupDoeil', projet: p }, rien) as CoupDoeil;
      expect(e.masseKg, t.id).toBeCloseTo(bom.totals.massTotal, 6);
      expect(e.prixHT, t.id).toBeCloseTo(valoriser(bom, p.finition, p.prix).total, 6);
      expect(e.tauxMax, t.id).toBeCloseTo(Math.max(rapport.maxRatio, ...rapport.assemblages.map((a) => a.ratio)), 9);
      // Et la vue Variantes annonce le même prix, sur le même ouvrage.
      expect(bilan(p).prix, t.id).toBeCloseTo(e.prixHT, 6);
    }
  });

  it('rend des résultats qui passent d’un fil à l’autre', () => {
    const p = TEMPLATES[0]!.build();
    for (const demande of [
      { tache: 'coupDoeil', projet: p },
      { tache: 'bilan', projet: p },
      { tache: 'taux', projet: p },
      { tache: 'planches', projet: p },
      { tache: 'dimensionnement', projet: p, options: { assemblages: false } },
    ] as const) {
      const r = executer(demande, rien);
      expect(structuredClone(r), demande.tache).toEqual(r);
    }
  });
});
