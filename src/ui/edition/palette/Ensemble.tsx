import { haunchMassKg, plateMassKg } from '../../../core/build/buildProject';
import { changerTout } from '../../../core/edition3d/ensemble';
import { memberMassKg } from '../../../core/geometry/member';
import { ChampNuance } from '../../champs';
import { kg } from '../../format';
import { combien } from '../commandes/mouvoir';
import type { Session } from '../session';
import { Ligne } from '../../dao/Champs';
import { commun } from '../../dao/valeurs';
import type { Tri } from './tri';

/** DES OBJETS DE PLUSIEURS SORTES : ce qu'ils ont tous, une nuance et un poids. Le reste se règle sorte par sorte. */
export function Ensemble({ session, ids, tri }: { session: Session; ids: readonly string[]; tri: Tri }): JSX.Element {
  const enAcier = [...tri.barres, ...tri.toles, ...tri.jarrets];
  const masse = [...tri.barres.map(memberMassKg), ...tri.toles.map(plateMassKg), ...tri.jarrets.map(haunchMassKg)].reduce((s, x) => s + x, 0);
  return (
    <>
      {enAcier.length > 0 && (
        <dl className="paires">
          <Ligne nom="Nuance">
            <ChampNuance valeur={commun(enAcier.map((x) => x.grade))} onChange={(nuance) => void session.executer(`Changer la nuance de ${combien(ids)}`, (p, m) => changerTout(p, m, ids, { nuance }))} />
          </Ligne>
          <Ligne nom="Masse">{kg(masse)} kg</Ligne>
        </dl>
      )}
      <p className="note">La liste ci-dessus sépare la sélection par sortes : chacune a ses propriétés.</p>
    </>
  );
}
