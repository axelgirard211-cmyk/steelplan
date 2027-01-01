import { contourDe, direLeTrace, facadePres, ouvertureEntre, percerLaFacade, type Facade } from '../../../core/edition3d/percerFacade';
import { dansPlan, projeterSurPlan } from '../../../core/edition3d/plan';
import { aPeuPres, auCentimetre } from '../../../core/edition3d/visee';
import { add, dot, sub, type Vec3 } from '../../../core/math/vec3';
import { LIBELLE_FACE } from '../../../core/model/ouvertures';
import { point, type Point } from './demandes';
import type { Commande, Poste } from './conversation';

/**
 * OUVRIR UNE FAÇADE — une porte, un portail ou un châssis, d'un coin à l'autre.
 */

/** Ce point ramené sur la façade ; au centimètre, s'il est visé à peu près. */
function surLaFacade({ plan }: Facade, x: Pick<Point, 'p' | 'visee'>): Vec3 {
  if (!aPeuPres(x.visee)) return projeterSurPlan(plan, x.p);
  const d = sub(x.p, plan.o);
  return add(plan.o, dansPlan(plan, auCentimetre(dot(d, plan.u)), auCentimetre(dot(d, plan.v))));
}

export function* ouverture(poste: Poste): Commande {
  // Vue de face, on trace sur la façade que l'on regarde ; sinon, sur celle que l'on montre.
  const vue = poste.plan();
  const regardee = vue.sorte === 'horizontal' ? null : facadePres(poste.projet(), poste.modele(), vue.o, vue);
  for (;;) {
    const a = yield* point(poste, {
      invite: regardee ? `Ouverture, ${LIBELLE_FACE[regardee.face].toLowerCase()} — premier coin` : 'Ouverture — premier coin, sur une façade ou au sol devant elle',
      plan: regardee?.plan ?? 'face',
    });
    if (a.type !== 'point') return;
    const f = regardee ?? facadePres(poste.projet(), poste.modele(), a.p);
    if (f) return yield* coinOppose(poste, f, surLaFacade(f, a));
    poste.dire('Ouverture : montrez une façade, sur une lisse, sur un poteau de rive ou au sol à son pied.');
  }
}

function* coinOppose(poste: Poste, f: Facade, de: Vec3): Commande {
  for (;;) {
    const b = yield* point(poste, {
      invite: `Ouverture, ${LIBELLE_FACE[f.face].toLowerCase()} — coin opposé, ou largeur et hauteur (900,2100)`,
      base: de,
      plan: f.plan,
      apercu: (v) => {
        const o = ouvertureEntre(poste.projet(), f, de, surLaFacade(f, { p: v.p, visee: v }));
        return { contours: [contourDe(f, o)], texte: direLeTrace(poste.projet(), o) };
      },
    });
    if (b.type !== 'point') return;
    const r = poste.executer('Poser une ouverture', (p, m) => percerLaFacade(p, m, ouvertureEntre(p, f, de, surLaFacade(f, b))));
    // Refusée, on sait pourquoi : le premier coin est gardé, on montre l'autre ailleurs.
    if (r) return poste.choisir(r.crees);
  }
}
