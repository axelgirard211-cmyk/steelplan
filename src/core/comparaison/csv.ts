import { ecrireCsv, nb } from '../bom/csv';
import type { Consignes } from './consignes';
import type { Changements } from './changements';

/** Tout ce qui change, une ligne par geste : le fichier se trie et se coche dans un tableur. */
export function changementsToCsv(c: Changements, k: Consignes): string {
  const lignes: string[][] = [
    ...c.parametres.map((x) => ['Réglage modifié', '', x.libelle, x.rubrique, '', '', `${x.avant} → ${x.apres}`]),
    ...k.aFabriquer.map((x) => ['À fabriquer', x.repere, x.designation, x.piece, String(x.nombre), nb(x.masse, 1), x.quoi]),
    ...k.aReprendre.map((x) => ['À reprendre', x.repere, x.designation, x.piece, String(x.nombre), nb(x.masse, 1), x.quoi]),
    ...k.aRenumeroter.map((x) => ['À renuméroter', x.vers, x.designation, '', String(x.nombre), '', `s’appelait ${x.de}`]),
    ...k.enTrop.map((x) => ['En trop', x.repere, x.designation, x.piece, String(x.nombre), nb(x.masse, 1), x.quoi]),
    ...c.pieces.boulonnerie.map((x) => ['Boulonnerie', '', x.designation, '', String(x.apres - x.avant), '', `${x.avant} → ${x.apres}`]),
    ...c.planches.planches.map((x) => ['Planche à réémettre', x.rang === null ? '' : String(x.rang), x.titre, '', '', '', STATUTS_PLANCHE[x.statut]]),
  ];
  return ecrireCsv(['Geste', 'Repère', 'Désignation', 'Pièce', 'Nombre', 'Masse (kg)', 'Ce qui change'], lignes);
}

export const STATUTS_PLANCHE = { nouvelle: 'nouvelle', modifiee: 'modifiée', supprimee: 'supprimée' } as const;
