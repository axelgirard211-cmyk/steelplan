import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useProjectStore } from '../../../state/store';
import { inventaire } from '../inventaire';
import { Planche } from '../planche';
import type { Session } from '../session';
import { Calques } from './Calques';
import { Proprietes } from './Proprietes';
import { Retouches } from './Retouches';

/** PALETTE D'UNE PLANCHE — les propriétés de ce qui est choisi, ses calques, et ce que la main y a changé. */
export function Palette({ session }: { session: Session }): JSX.Element {
  useSyncExternalStore(session.ecouter, session.lire);
  // Une annulation change les retouches sans que la session ait rien fait.
  useProjectStore((s) => s.project.retouches);
  const planche = session.planche();
  const [onglet, setOnglet] = useState<'proprietes' | 'calques' | 'retouches'>('proprietes');
  const { sheet, retouches } = planche;
  const generee = useMemo(() => new Planche(sheet, undefined), [sheet]);
  const entiere = useMemo(() => (retouches ? new Planche(sheet, retouches) : generee), [sheet, retouches, generee]);
  const fait = useMemo(() => inventaire(entiere, generee), [entiere, generee]);
  const nombre = fait.articles.reduce((s, a) => s + a.nombre, 0);
  const aRevoir = entiere.depassee || fait.sansObjet > 0 || fait.articles.some((a) => a.etat === 'a-revoir');
  const masques = planche.masques.size;
  // ⚠ Par la planche générée, et non par son nom : c'est la même que tout à l'heure, que le modèle vient de redessiner.
  useEffect(() => {
    if (aRevoir) setOnglet('retouches');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet]);

  return (
    <aside className="dao-palette" aria-label="Palette">
      <div className="segments" role="group" aria-label="Contenu de la palette">
        <button type="button" aria-pressed={onglet === 'proprietes'} onClick={() => setOnglet('proprietes')}>
          Propriétés
        </button>
        <button type="button" aria-pressed={onglet === 'calques'} onClick={() => setOnglet('calques')} title={masques > 0 ? 'Des calques sont masqués' : undefined}>
          Calques{masques > 0 && ` (−${masques})`}
        </button>
        <button type="button" aria-pressed={onglet === 'retouches'} onClick={() => setOnglet('retouches')}>
          Retouches{nombre > 0 && ` (${nombre})`}
          {aRevoir && (
            <span className="dao-a-revoir" role="img" aria-label="à revoir" title="Le modèle a changé sous des retouches">
              ⚠
            </span>
          )}
        </button>
      </div>
      <div className="dao-palette-corps">
        {onglet === 'proprietes' ? <Proprietes session={session} planche={planche} /> : onglet === 'calques' ? <Calques session={session} planche={planche} /> : <Retouches session={session} planche={entiere} inventaire={fait} />}
      </div>
    </aside>
  );
}
