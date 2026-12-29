import { describe } from 'vitest';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { dossierLisible } from './dossierLisible';

/**
 * LISIBILITÉ DU DOSSIER — des bâtiments que les gabarits ne montrent pas.
 *
 * ⚠ Les cinq gabarits se lisaient, et eux seuls : sous des poteaux HEA, les coupes du plan
 * d'assemblage tombaient au 1:100, leurs titres l'un sur l'autre ; au poteau haut d'un toit
 * à une pente, la cote du jarret sortait de la feuille.
 */
const P = DEFAULT_PROJECT;
const toit = (grid: Partial<ProjectParams['grid']>, p: ProjectParams = P): ProjectParams => ({ ...p, grid: { ...p.grid, ...grid } });
const enDeux = (p: ProjectParams): ProjectParams => ({ ...p, connections: { ...p.connections, splice: { ...p.connections.splice, enabled: true } } });

describe('lisibilité du dossier, bâtiments peu courants', () => {
  dossierLisible('poteaux HEA 300', { ...P, frame: { ...P.frame, columnProfile: 'HEA 300' } });
  dossierLisible('toit à une pente', toit({ roofType: 'monopente' }));
  dossierLisible('une pente de 15 %, traverse en deux', enDeux(toit({ roofType: 'monopente', slope: 15 })));
  dossierLisible('pentes de 5 et 20 %, traverses en deux', enDeux(toit({ asymmetric: true, slope: 5, slopeRight: 20 })));
  dossierLisible('toit raide, traverse en deux', enDeux(toit({ slope: 30, slopeRight: 30 })));
});
