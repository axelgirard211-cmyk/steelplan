import { useState } from 'react';
import type { Plate, StructuralModel } from '../../../core/build/types';
import { trousEnFace } from '../../../core/edition3d/ensemble';
import { implantation, originesDe } from '../../../core/edition3d/implantation';
import { reprendreTrous, trousDe, type Reprise, type TrouSitue } from '../../../core/edition3d/percer';
import type { Member } from '../../../core/geometry/member';
import { scale, type Vec3 } from '../../../core/math/vec3';
import { vueDuProjet } from '../seance';
import type { Session } from '../session';
import { Cote, Rubrique } from '../../dao/Champs';

/** Au-delà, la liste se replie : une traverse porte cinquante trous, et l'on en cherche un. */
const VISIBLES = 8;

/**
 * LES TROUS D'UNE PIÈCE, cotés comme sur son plan de débit : on les déplace, on les
 * agrandit ou on les rebouche en les écrivant.
 */
export function Trous({ session, m, x }: { session: Session; m: StructuralModel; x: Member | Plate }): JSX.Element | null {
  const [ouvert, setOuvert] = useState(false);
  const [enFace, setEnFace] = useState(true);
  const trous = trousDe(session.projet(), m, x.id);
  if (trous.length === 0) return null;

  const [titreA, titreB] = originesDe(x).map((o) => `depuis ${o}`) as [string, string];
  const l = trous.map((h, k) => ({ h, ...implantation(x, k) })).sort((p, q) => p.a - q.a || p.b - q.b);
  const reprendre = (libelle: string, h: TrouSitue, quoi: Reprise): void =>
    void session.executer(libelle, (p, n) => reprendreTrous(p, n, enFace ? trousEnFace(p, n, h) : [h], quoi));
  const deplacer = (h: TrouSitue, vers: Vec3, pas: number): void => reprendre('Déplacer un trou', h, { pas: scale(vers, pas) });

  return (
    <Rubrique titre={trous.length === 1 ? 'Un trou' : `${trous.length} trous`}>
      <table className="cotes3d trous3d">
        <thead>
          <tr>
            <th scope="col">{titreA}</th>
            <th scope="col">{titreB}</th>
            <th scope="col">Ø</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {/* ⚠ Par le rang : un trou déplacé change de place, et le champ que l'on règle pas à pas perdrait le clavier. */}
          {(ouvert ? l : l.slice(0, VISIBLES)).map(({ h, a, b, versA, versB }, rang) => (
            <tr key={rang} onPointerEnter={() => vueDuProjet.signaler([h.centre])} onPointerLeave={() => vueDuProjet.signaler([])} onFocus={() => vueDuProjet.signaler([h.centre])} onBlur={() => vueDuProjet.signaler([])}>
              <td>
                <Cote nom={`Trou, ${titreA}`} valeur={a} onChange={(v) => deplacer(h, versA, v - a)} />
              </td>
              <td>
                <Cote nom={`Trou, ${titreB}`} valeur={b} onChange={(v) => deplacer(h, versB, v - b)} />
              </td>
              <td>
                <Cote nom="Diamètre du trou" valeur={h.d} min={4} max={200} onChange={(d) => reprendre('Changer le diamètre d’un trou', h, { d })} />
              </td>
              <td>
                <button type="button" className="dao-mot" onClick={() => reprendre('Reboucher un trou', h, 'reboucher')}>
                  Reboucher
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {l.length > VISIBLES && (
        <button type="button" className="dao-mot" onClick={() => setOuvert(!ouvert)}>
          {ouvert ? 'Replier la liste' : `Voir les ${l.length - VISIBLES} autres`}
        </button>
      )}
      <label className="dao-case">
        <input type="checkbox" checked={enFace} onChange={(e) => setEnFace(e.target.checked)} /> Reprendre aussi le trou d’en face, pour garder le boulon
      </label>
    </Rubrique>
  );
}
