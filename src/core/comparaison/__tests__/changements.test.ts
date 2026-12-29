import { describe, expect, it } from 'vitest';
import { nouvellePlanche } from '../../drawing/planchesAjoutees';
import { reecrire, retouchesVides } from '../../drawing/retouches';
import { pt } from '../../drawing/scene';
import { DEFAULT_PROJECT } from '../../model/defaults';
import type { ProjectParams } from '../../model/project';
import { changements } from '../changements';

const D = DEFAULT_PROJECT;

describe('changements entre deux états', () => {
  it('réunit réglages, pièces, boulons et planches', () => {
    const apres: ProjectParams = {
      ...D,
      connections: { ...D.connections, columnBase: { ...D.connections.columnBase, thickness: 30 } },
    };
    const c = changements(D, apres);
    expect(c.parametres.map((x) => x.chemin)).toEqual(['connections.columnBase.thickness']);
    expect(c.pieces.pieces.filter((x) => x.aFabriquer > 0).length).toBeGreaterThan(0);
    expect(c.planches.planches.length).toBeGreaterThan(0);
    expect(c.planches.inchangees + c.planches.planches.filter((x) => x.rang !== null).length).toBe(c.planches.total);
  });

  it('ne fait rien réémettre pour un cartouche corrigé', () => {
    const c = changements(D, { ...D, meta: { ...D.meta, client: 'Autre client', indice: 'B' } });
    expect(c.planches.planches).toEqual([]);
    expect(c.pieces.aFabriquer).toBe(0);
    expect(c.parametres).toEqual([]);
  });

  it('réémet la planche que le dessinateur a retouchée, et elle seule', () => {
    const note = { kind: 'ligne', a: pt(20, 20), b: pt(60, 20), layer: 'contour' } as const;
    const c = changements(D, { ...D, retouches: [reecrire(retouchesVides('plan'), [], [note]).retouches] });
    expect(c.planches.planches.map((x) => x.id)).toEqual(['plan']);
    expect(c.planches.planches.map((x) => x.statut)).toEqual(['modifiee']);
  });

  it('nomme les planches où le modèle a changé sous une retouche', () => {
    const trait = { kind: 'ligne', a: pt(20, 20), b: pt(60, 20), layer: 'contour' } as const;
    const deplace = (planche: string) => ({ planche, ajouts: [{ id: 'x', entite: trait, origine: 'ce que le modèle ne dessine plus' }], masques: [] });
    // ⚠ De l'état d'arrivée seulement : l'autre est déjà parti.
    expect(changements({ ...D, retouches: [deplace('elevation')] }, { ...D, retouches: [deplace('plan')] }).aRevoir).toEqual(['plan']);
  });

  it('tire la planche ajoutée à la main, sans réémettre les autres, qui changent pourtant de total', () => {
    const ajoutee = nouvellePlanche([], { format: 'A3', echelle: 20, postes: ['montage'] });
    const c = changements(D, { ...D, retouches: [ajoutee] });
    expect(c.planches.planches).toEqual([{ id: ajoutee.planche, titre: ajoutee.titre, rang: c.planches.total, statut: 'nouvelle' }]);
    expect(c.aRevoir).toEqual([]);
    // Dessinée sur un autre modèle, elle est à revoir avant de partir.
    const feuille = { format: 'A3', echelle: 20, postes: ['montage'], modele: 'un autre' } as const;
    const trait = { kind: 'ligne', a: pt(20, 20), b: pt(60, 20), layer: 'contour' } as const;
    expect(changements(D, { ...D, retouches: [{ ...ajoutee, feuille, ajouts: [{ id: 'x', entite: trait, origine: '' }] }] }).aRevoir).toEqual([ajoutee.planche]);
  }, 30_000);

  it('dit lequel des deux états ne se construit pas', () => {
    const vide = { ...D, grid: { ...D.grid, span: 0 } };
    expect(() => changements(vide, D)).toThrow(/^L’état de départ ne se construit pas/);
    expect(() => changements(D, vide)).toThrow(/^L’état d’arrivée ne se construit pas/);
  });
});
