import { LOTS, type LigneValorisation, type Valorisation } from '../../core/bom/valorisation';
import { kg, num } from '../format';
import { Tableau } from './Tableau';

/**
 * Le prix, lot par lot, puis du déboursé sec au prix de vente.
 *
 * Les lots sont ceux d'un devis : on lit d'abord ce que coûte la charpente, la
 * couverture, le bardage, et l'on descend au détail si un montant surprend.
 */
export function ChiffrageTableau({ val }: { val: Valorisation }): JSX.Element {
  const lignes: string[][] = [];
  const groupes = new Set<number>();
  const groupe = (titre: string, montant: number): void => {
    groupes.add(lignes.length);
    lignes.push([titre, '', '', '', `${num(montant, 0)} €`]);
  };
  for (const lot of LOTS) {
    const siennes = val.lignes.filter((l) => l.lot === lot.id);
    if (siennes.length === 0) continue;
    groupe(lot.titre, val.parLot[lot.id] ?? 0);
    lignes.push(...siennes.map(cellules));
  }
  const taux = val.lignes.filter((l) => l.taux);
  // Le déboursé sec s'affiche avant le premier pourcentage, qui le prend pour base.
  if (taux.length > 0) groupe('Déboursé sec', val.deboursSec);
  lignes.push(...taux.map(cellules));

  return (
    <>
      <Tableau
        entetes={['Poste', 'Quantité', 'Unité', 'Prix unitaire', 'Montant']}
        lignes={lignes}
        groupes={groupes}
        enToutesLettres
        total={['Total HT', '', '', '', `${num(val.total, 0)} €`]}
      />
      <p className="note">
        Soit <strong>{num(val.parM2, 0)} €/m²</strong> d’emprise, dont <strong>{num(val.parKg, 2)} €/kg</strong> pour la
        charpente, sur {kg(val.masseKg)} kg d’acier.
      </p>
      {val.nonChiffres.length > 0 ? (
        <p className="note alerte">
          <strong>Ce n’est pas un devis.</strong> Non chiffrés : {val.nonChiffres.join(', ')}. Renseignez-les dans la
          grille ci-dessous pour obtenir un prix de vente ; les prix par défaut sont indicatifs et doivent être
          remplacés par ceux de l’entreprise avant tout engagement.
        </p>
      ) : (
        <p className="note">
          Prix de vente établi avec la grille du projet, tous postes compris. À contrôler avant tout engagement.
        </p>
      )}
    </>
  );
}

function cellules(l: LigneValorisation): string[] {
  return [
    l.poste,
    num(l.quantite, l.unite === 'kg' || l.taux || Number.isInteger(l.quantite) ? 0 : 1),
    l.unite,
    l.taux ? `${num(l.prixUnitaire, 1)} %` : `${num(l.prixUnitaire, 2)} €`,
    `${num(l.montant, 0)} €`,
  ];
}
