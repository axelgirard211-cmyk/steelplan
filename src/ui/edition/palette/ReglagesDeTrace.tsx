import { ChampChoix, ChampNombre, ChampNuance, ChampProfil } from '../../champs';
import type { MemberRole } from '../../../core/geometry/member';
import { NOM_DU_ROLE, ROLES_TRACES } from '../commandes/tracer';
import type { Session } from '../session';
import { auClavier } from '../../dao/useClavier';
import { Ligne, Rubrique } from '../../dao/Champs';

/**
 * RIEN DE CHOISI : ce que l'on peut faire, et ce que prendront les prochaines pièces.
 * Comme en DAO, la palette vide règle ce que l'on va dessiner.
 */
export function ReglagesDeTrace({ session }: { session: Session }): JSX.Element {
  const r = session.reglages();
  return (
    <>
      {auClavier() ? (
        <>
          <p className="note">Cliquez une pièce, un boulon ou une soudure pour lire et changer ses propriétés. Chaque clic en ajoute ; Maj et clic en retire.</p>
          <p className="note">Tirez une fenêtre vers la droite pour prendre les pièces entières, vers la gauche pour prendre tout ce qu’elle touche.</p>
        </>
      ) : (
        <p className="note">Touchez une pièce, un boulon ou une soudure pour lire et changer ses propriétés. La toucher encore la retire.</p>
      )}
      <Rubrique titre="Prochaines pièces dessinées">
        <dl className="paires">
          <Ligne nom="Profil des barres">
            <ChampProfil valeur={r.profil} onChange={(profil) => session.regler({ profil })} />
          </Ligne>
          <Ligne nom="Rôle des barres">
            <ChampChoix<MemberRole> valeur={r.role} options={ROLES_TRACES.map((x) => [x, NOM_DU_ROLE[x]] as const)} onChange={(role) => session.regler({ role })} />
          </Ligne>
          <Ligne nom="Nuance">
            <ChampNuance valeur={r.nuance} onChange={(nuance) => session.regler({ nuance })} />
          </Ligne>
          <Ligne nom="Épaisseur des tôles">
            <ChampNombre valeur={r.epaisseur} min={1} max={300} unite="mm" largeur={70} onChange={(epaisseur) => session.regler({ epaisseur })} />
          </Ligne>
          <Ligne nom="Diamètre des trous">
            <ChampNombre valeur={r.percage} min={4} max={200} unite="mm" largeur={70} onChange={(percage) => session.regler({ percage })} />
          </Ligne>
        </dl>
      </Rubrique>
    </>
  );
}
