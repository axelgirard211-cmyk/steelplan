import type { Layer } from '../../../core/drawing/scene';
import { ChampChoix, ChampNombre } from '../../champs';
import { Ligne, Rubrique } from '../../dao/Champs';
import { auClavier } from '../../dao/useClavier';
import { CALQUES_DE_TRACE, NOM_DU_CALQUE } from '../nommer';
import type { Session } from '../session';
import { CettePlanche } from './CettePlanche';

/** RIEN DE CHOISI : comment choisir, et ce que prendront les prochains tracés. */
export function ReglagesDeTrace({ session }: { session: Session }): JSX.Element {
  const r = session.reglages();
  return (
    <>
      <CettePlanche session={session} />
      {auClavier() ? (
        <>
          <p className="note">Cliquez un objet pour lire et changer ses propriétés. Chaque clic en ajoute ; Maj et clic en retire. Un double-clic corrige un texte.</p>
          <p className="note">Tirez une fenêtre vers la droite pour prendre les objets entiers, vers la gauche pour prendre tout ce qu’elle touche.</p>
        </>
      ) : (
        <p className="note">Touchez un objet pour lire et changer ses propriétés. Le toucher encore le retire.</p>
      )}
      <Rubrique titre="Prochains tracés">
        <dl className="paires">
          <Ligne nom="Calque">
            <ChampChoix<Layer> valeur={r.calque} options={CALQUES_DE_TRACE.map((l) => [l, NOM_DU_CALQUE[l]] as const)} onChange={(calque) => session.regler({ calque })} />
          </Ligne>
          <Ligne nom="Hauteur des textes">
            <ChampNombre valeur={r.hauteurTexte} min={0.5} max={100} pas={0.5} unite="mm papier" largeur={64} onChange={(hauteurTexte) => session.regler({ hauteurTexte })} />
          </Ligne>
          <Ligne nom="Écart des hachures">
            <ChampNombre valeur={r.hachure.pas} min={0.3} max={50} pas={0.5} unite="mm papier" largeur={64} onChange={(pas) => session.regler({ hachure: { ...r.hachure, pas } })} />
          </Ligne>
          <Ligne nom="Leur inclinaison">
            <ChampNombre valeur={r.hachure.angle} unite="°" largeur={64} onChange={(angle) => session.regler({ hachure: { ...r.hachure, angle } })} />
          </Ligne>
        </dl>
      </Rubrique>
    </>
  );
}
