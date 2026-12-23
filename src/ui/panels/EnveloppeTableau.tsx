import type { EnveloppeBom } from '../../core/bom/index';
import { kg, mm, num } from '../format';
import { Tableau } from './Tableau';

const LOT = { couverture: 'Couverture', bardage: 'Bardage' } as const;

/** Ce qui se commande pour couvrir et clore : éléments, façonnés, fixations, fermetures. */
export function EnveloppeTableau({ e }: { e: EnveloppeBom }): JSX.Element {
  if (e.pans.length === 0) {
    return (
      <p className="note">
        Ni couverture ni bardage dans ce projet. Les activer dans Concevoir → Paramètres, fiche « Couverture et
        bardage » : surfaces, longueurs et façonnés se déduisent de la géométrie.
      </p>
    );
  }
  const teinte = new Map(e.lots.map((l) => [l.nature, l.teinte]));
  const total = (f: (l: EnveloppeBom['lots'][number]) => number): number => e.lots.reduce((s, l) => s + f(l), 0);
  return (
    <>
      <Tableau
        entetes={['Rep.', 'Élément', 'Teinte', 'Longueur', 'Nombre', 'm² commandés', 'Masse', 'Emplacement']}
        lignes={e.elements.map((l) => [
          l.repere,
          l.systeme,
          teinte.get(l.nature) ?? '',
          mm(l.longueur),
          String(l.nombre),
          num(l.surface, 1),
          `${kg(l.masse)} kg`,
          l.emplacements,
        ])}
        total={['Total', '', '', '', String(e.poses.length), num(total((l) => l.surfaceCommandee), 1), `${kg(total((l) => l.masse))} kg`, '']}
      />
      <Tableau
        enToutesLettres
        entetes={['Façonné', 'Lot', 'Longueur', 'Pièces de 3 m']}
        lignes={e.faconnes.map((f) => [f.designation, LOT[f.nature], `${num(f.metres, 1)} m`, String(f.pieces)])}
      />
      <Tableau
        enToutesLettres
        entetes={['Fixations et accessoires', 'Lot', 'Quantité']}
        lignes={[
          ...e.fixations.map((f) => [f.designation, LOT[f.nature], num(f.nombre, 0)]),
          ...(e.gouttieres > 0
            ? [
                ['Gouttière', 'Couverture', `${num(e.gouttieres, 1)} m`],
                ['Descente d’eaux pluviales', 'Couverture', String(e.descentes)],
              ]
            : []),
          ...e.fermetures.map((f) => [`${f.designation} ${f.dimensions}`, 'Fermetures', String(f.nombre)]),
        ]}
      />
      <p className="note">
        {e.lots
          .map((l) => `${LOT[l.nature]} : ${num(l.surfacePosee, 1)} m² posés, ${num(l.surfaceCommandee, 1)} m² commandés`)
          .join('. ')}
        . L’écart vient des largeurs entières, des coupes de pignon et des recouvrements. La planche de calepinage de
        chaque pan est dans Plans, dossier « Couverture et bardage ».
      </p>
    </>
  );
}
