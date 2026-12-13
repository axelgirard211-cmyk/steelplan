import { Modale } from './Modale';
import { libelleTouche, parGroupe } from './raccourcis';
import { useT, type Cle } from '../i18n';

/**
 * AIDE DES RACCOURCIS.
 *
 * Construite depuis la liste `RACCOURCIS` elle-même : ce qui est affiché est
 * exactement ce qui est capté. Une aide recopiée à la main annonce, tôt ou tard,
 * un raccourci qui n'existe plus.
 */
export function AideRaccourcis({
  ouvert,
  onFermer,
}: {
  ouvert: boolean;
  onFermer: () => void;
}): JSX.Element | null {
  const t = useT();
  if (!ouvert) return null;

  return (
    <Modale titre={t('aide.titre')} onFermer={onFermer} etroit>
      {parGroupe().map(([groupe, liste]) => (
        <section key={groupe}>
          <h3>{t(`aide.groupe.${groupe}` as Cle)}</h3>
          {/* Liste propre à l'aide : `dl.paires` aligne ses valeurs à droite
              et sur deux colonnes, ce qui mêlerait les touches aux libellés. */}
          <dl className="liste-raccourcis">
            {liste.map((r) => (
              <div key={r.id}>
                <dt>
                  <kbd>{libelleTouche(r)}</kbd>
                </dt>
                <dd>{t(`raccourci.${r.id}` as Cle)}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}

      <p className="note">
        {t('aide.note')}
      </p>
    </Modale>
  );
}
