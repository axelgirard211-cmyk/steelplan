import type { Consigne, Consignes } from '../../comparaison/consignes';
import { resumer } from '../../comparaison/consignes';
import { STATUTS_PLANCHE } from '../../comparaison/csv';
import type { Changements } from '../../comparaison/changements';
import { milliers } from '../../math/nombre';
import { fenetreDe, PAGE_A_NUMEROTER, type CartoucheData } from '../layout';
import { couperEnLignes } from '../metriques';
import { pt } from '../scene';
import type { Sheet } from '../sheet';
import { Curseur, planchesDe, tableauAuFil } from './curseur';
import type { Colonne } from './nomenclature';

/**
 * FICHE DE MODIFICATION — la page de garde d'un nouvel indice.
 *
 * ⚠ Un dossier réémis sans elle oblige l'atelier à comparer deux tirages feuille
 * à feuille, et c'est là que se perd le trou déplacé de vingt millimètres. Elle
 * dit d'abord les pièces à lancer et à reprendre, puis les étiquettes à changer,
 * les boulons, et les planches à remplacer.
 */
const PIECES: Colonne[] = [
  { titre: 'Repère', poids: 1 },
  { titre: 'Désignation', poids: 2.6 },
  { titre: 'Pièce', poids: 3 },
  { titre: 'Nb', poids: 0.6, aDroite: true },
  { titre: 'kg', poids: 0.9, aDroite: true },
  { titre: 'Ce qui change', poids: 6 },
  { titre: 'Fait', poids: 0.8 },
];
const ETIQUETTES: Colonne[] = [
  { titre: 'Portait', poids: 1 },
  { titre: 'Devient', poids: 1 },
  { titre: 'Désignation', poids: 4 },
  { titre: 'Nb', poids: 0.7, aDroite: true },
  { titre: 'Fait', poids: 0.8 },
];
const REGLAGES: Colonne[] = [
  { titre: 'Réglage', poids: 4 },
  { titre: 'Avant', poids: 3 },
  { titre: 'Après', poids: 3 },
];
const BOULONS: Colonne[] = [
  { titre: 'Désignation', poids: 5 },
  { titre: 'Avant', poids: 1, aDroite: true },
  { titre: 'Après', poids: 1, aDroite: true },
  { titre: 'Écart', poids: 1, aDroite: true },
];
/** Trois planches par ligne : un nouvel indice en remplace souvent plus de cent. */
const PAR_LIGNE = 3;
const PLANCHES: Colonne[] = Array.from({ length: PAR_LIGNE }, () => [
  { titre: 'N°', poids: 0.6 },
  { titre: 'Planche', poids: 4.4 },
  { titre: 'Statut', poids: 1.2 },
]).flat();

/** @param depuis,jusqua les états comparés, tels qu'ils se disent : « l’indice A », « l’état en cours ». */
export function sheetsModification(c: Changements, k: Consignes, depuis: string, jusqua: string, meta: CartoucheData['meta']): Sheet[] {
  const fenetre = fenetreDe('A3');
  const cur = new Curseur(fenetre);
  cur.s.texte(pt(fenetre.min.x, cur.y), `CE QUI CHANGE DEPUIS ${depuis.toUpperCase()}`, { hauteur: 4, gras: true });
  cur.y -= 6.5;
  for (const l of couperEnLignes(`Jusqu’à ${jusqua} : ${minuscule(resumer(c, k))}`, fenetre.max.x - fenetre.min.x, 2.6)) {
    cur.s.texte(pt(fenetre.min.x, cur.y), l, { hauteur: 2.6 });
    cur.y -= 4.4;
  }
  cur.y -= 4;

  const piece = (x: Consigne): string[] => [x.repere, x.designation, x.piece, String(x.nombre), milliers(x.masse, 1), x.quoi, ''];
  tableauAuFil(cur, 'À FABRIQUER', PIECES, k.aFabriquer.map(piece));
  tableauAuFil(cur, 'À REPRENDRE SUR LES PIÈCES DÉJÀ FAITES', PIECES, k.aReprendre.map(piece));
  tableauAuFil(cur, 'ÉTIQUETTES À CHANGER : MÊME PIÈCE, AUTRE REPÈRE', ETIQUETTES, k.aRenumeroter.map((x) => [x.de, x.vers, x.designation, String(x.nombre), '']));
  tableauAuFil(cur, 'EN TROP, SI ELLES SONT DÉJÀ FAITES', PIECES, k.enTrop.map(piece));
  tableauAuFil(
    cur,
    'BOULONNERIE',
    BOULONS,
    c.pieces.boulonnerie.map((x) => [x.designation, String(x.avant), String(x.apres), `${x.apres > x.avant ? '+' : '−'}${Math.abs(x.apres - x.avant)}`]),
  );
  tableauAuFil(cur, 'RÉGLAGES MODIFIÉS', REGLAGES, c.parametres.map((x) => [`${x.rubrique} : ${x.libelle}`, x.avant, x.apres]));
  // Lues en colonnes, de haut en bas, comme le classeur qu'on met à jour.
  const cases = c.planches.planches.map((x) => [x.rang === null ? '—' : String(x.rang), x.titre, STATUTS_PLANCHE[x.statut]]);
  const rangs = Math.ceil(cases.length / PAR_LIGNE);
  tableauAuFil(
    cur,
    'PLANCHES À REMPLACER',
    PLANCHES,
    Array.from({ length: rangs }, (_, i) => Array.from({ length: PAR_LIGNE }, (_v, j) => cases[i + j * rangs] ?? ['', '', '']).flat()),
  );

  // Comme les bordereaux, elle accompagne le dossier sans y prendre de numéro.
  const planches = planchesDe(cur, 'modification', 'Fiche de modification', meta, 'bordereau');
  for (const s of planches) s.scene.remplacerTexte(PAGE_A_NUMEROTER, '—');
  return planches;
}

const minuscule = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);
