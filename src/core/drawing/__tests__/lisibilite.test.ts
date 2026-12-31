import { describe } from 'vitest';
import { TEMPLATES } from '../../model/templates';
import { dossierLisible } from './dossierLisible';

/**
 * LISIBILITÉ DU DOSSIER — toutes les planches des cinq gabarits, d'un bout à l'autre.
 *
 * ⚠ Ces défauts ne font échouer aucun calcul : un total écrit sur le numéro d'une
 * file, un repère plus large que sa bulle, « 1:0 » au cartouche. On ne les voyait
 * qu'en ouvrant la bonne planche du bon projet.
 */
describe('lisibilité du dossier', () => {
  for (const t of TEMPLATES) dossierLisible(t.id, t.build());
});
