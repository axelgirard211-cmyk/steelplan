import { reglerLOuverture } from '../../../core/edition3d/ouvertures';
import { FACES_OUVERTURE, LIBELLE_FACE, LIBELLE_TYPE, type FaceOuverture, type Ouverture, type TypeOuverture } from '../../../core/model/ouvertures';
import { ChampChoix, ChampNombre } from '../../champs';
import { Ligne, Rubrique } from '../../dao/Champs';
import type { Session } from '../session';

const TYPES: readonly TypeOuverture[] = ['portail', 'porte', 'chassis'];

/**
 * L'OUVERTURE dont on tient le cadre : ses cotes sont celles du vide, et la façade se refait autour.
 */
export function FicheDOuverture({ session, o }: { session: Session; o: Ouverture }): JSX.Element {
  const changer = (quoi: string, x: Partial<Omit<Ouverture, 'id'>>): void =>
    void session.executer(`Changer ${quoi} de l’ouverture ${o.id}`, (p, m) => reglerLOuverture(p, m, o.id, x));
  const cote = (champ: 'position' | 'largeur' | 'hauteur' | 'allege', quoi: string): JSX.Element => (
    <ChampNombre valeur={o[champ]} pas={100} unite="mm" onChange={(v) => changer(quoi, { [champ]: v })} />
  );
  return (
    <Rubrique titre={`Ouverture ${o.id}`}>
      <dl className="paires">
        <Ligne nom="Nature">
          <ChampChoix<TypeOuverture> valeur={o.type} options={TYPES.map((t) => [t, LIBELLE_TYPE[t]] as const)} onChange={(type) => changer('la nature', { type })} />
        </Ligne>
        <Ligne nom="Largeur du passage">{cote('largeur', 'la largeur')}</Ligne>
        <Ligne nom="Hauteur du passage">{cote('hauteur', 'la hauteur')}</Ligne>
        <Ligne nom="Allège">{cote('allege', 'l’allège')}</Ligne>
        <Ligne nom="Façade">
          <ChampChoix<FaceOuverture> valeur={o.face} options={FACES_OUVERTURE.map((f) => [f, LIBELLE_FACE[f]] as const)} onChange={(face) => changer('la façade', { face })} />
        </Ligne>
        <Ligne nom={o.face.startsWith('long-pan') ? 'Depuis la file 1' : 'Depuis la file A'}>{cote('position', 'la position')}</Ligne>
      </dl>
    </Rubrique>
  );
}
