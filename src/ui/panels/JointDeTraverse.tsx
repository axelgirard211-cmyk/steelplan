import { placeDuRaccord } from '../../core/build/raccord';
import type { StructuralModel } from '../../core/build/types';
import { cutLengths } from '../../core/geometry/member';
import { cotesDeVersant, type CoteDeVersant } from '../../core/model/versants';
import { useProjetEffectif, useStructuralModel } from '../../state/derived';
import { useProjectStore } from '../../state/store';
import { Bascule, ChampNombre } from '../champs';
import { mm } from '../format';
import { useMontre } from '../useMontre';
import { Platine } from './Platine';

/**
 * LA TRAVERSE EN DEUX TRONÇONS, et le joint de platines qui les assemble.
 *
 * ⚠ La fiche réglait des éclisses, à mi-rampant quoi qu'il s'y trouve. Le joint se demande en
 * pourcentage et se pose au plus près, là où passe la clé : elle dit donc où, et ce qu'il
 * laisse à transporter.
 */
export function JointDeTraverse(): JSX.Element | null {
  const { enabled, position } = useProjectStore((s) => s.project.connections.splice);
  const edit = useProjectStore((s) => s.edit);
  const montre = useMontre();
  if (!montre('connections.splice.enabled')) return null;

  return (
    <>
      <dt>
        <strong>Traverse en deux tronçons</strong>
      </dt>
      <dd>
        <Bascule
          valeur={enabled}
          onChange={(v) => edit('Traverse en deux tronçons', (d) => void (d.connections.splice.enabled = v))}
        />
      </dd>
      {enabled && (
        <>
          <dt>— place du joint</dt>
          <dd>
            <ChampNombre
              valeur={position}
              pas={5}
              min={10}
              unite="% du rampant"
              onChange={(v) => edit('Place du joint de traverse', (d) => void (d.connections.splice.position = v))}
            />
          </dd>
          <PlaceDuJoint />
        </>
      )}
      <Platine titre="Platines du joint" cle="splice" />
    </>
  );
}

/** Où le joint se pose sur le bâtiment dessiné, et la longueur de ses tronçons, de l'égout au sommet. */
function PlaceDuJoint(): JSX.Element {
  const p = useProjetEffectif();
  const model = useStructuralModel();
  const cotes = cotesDeVersant(p);
  const places = cotes.map((c) => placeDuRaccord(p, c));
  const egales = new Set(places.map((x) => x.position)).size === 1;
  return (
    <>
      <dt>— posé à</dt>
      <dd className={places.every((x) => x.libre) ? 'derive' : 'alerte'}>
        {parVersant(places.map((x) => `${mm(x.position)} mm`))}
        {egales ? ' de l’égout, suivant la pente' : ', de l’égout suivant la pente'}
        {places.every((x) => x.libre) ? '' : ' : aucune place pour la clé entre les pannes'}
      </dd>
      <dt>— longueurs hors tout</dt>
      <dd className="derive">{parVersant(cotes.map((c) => `${tronconsDe(model, c).map(mm).join(' + ')} mm`))}</dd>
    </>
  );
}

/** Une valeur par versant, une seule quand elles sont égales. */
const parVersant = ([g = '', d]: readonly string[]): string => (d === undefined || d === g ? g : `${g} à gauche, ${d} à droite`);

/** Longueurs des tronçons d'un portique, du plus bas au plus haut. La file 1 existe toujours. */
const tronconsDe = (model: StructuralModel, cote: CoteDeVersant): number[] =>
  model.members
    // Un seul versant : sa traverse s'appelle TR, et non TG.
    .filter((m) => m.role === 'traverse' && (cote === 'droite' ? /^1-TD/ : /^1-T[GR]/).test(m.id))
    .sort((a, b) => a.start.z + a.end.z - b.start.z - b.end.z)
    .map((m) => cutLengths(m).horsTout);
