import { ratioColor } from '../../render3d/colorMaps';
import { num } from '../format';

/**
 * Le taux de travail qui juge une pièce ou un assemblage : une pastille à la
 * couleur de la vue 3D, et le nombre dans la couleur du texte.
 *
 * ⚠ Le nombre portait lui-même la couleur : jaune sur blanc, « 0,90 » se lisait à
 * peine, et c'était le taux le plus important de la page.
 */
export function Taux({ v }: { v: number }): JSX.Element {
  return (
    <>
      <span className="pastille" style={{ background: `#${ratioColor(v).toString(16).padStart(6, '0')}` }} />
      <strong>{num(v, 2)}</strong>
    </>
  );
}
